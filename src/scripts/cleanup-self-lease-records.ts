/* eslint-disable no-console */
import * as dns from 'dns'
import * as fs from 'fs'
import * as path from 'path'

// Cùng cơ chế với backfill-move-in-settlements.ts / main.ts: phân giải SRV của MongoDB Atlas.
const dnsServers = (process.env['NODE_DNS_SERVERS'] ?? '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean)
if (dnsServers.length > 0) {
  dns.setServers(dnsServers)
  dns.promises.setServers(dnsServers)
}

import { ConfigService } from '@nestjs/config'
import { NestFactory } from '@nestjs/core'
import { type MongoClient, ObjectId } from 'mongodb'
import { DataSource } from 'typeorm'
import { AppModule } from '../app.module'
import { ActivityLog } from '../modules/activity-log/schemas/activity-log.schema'
import { Contract } from '../modules/contracts/schemas/contract.schema'
import { DepositAgreement } from '../modules/contracts/schemas/deposit-agreement.schema'
import { Payment } from '../modules/payments/schemas/payment.schema'
import { Apartment } from '../modules/properties/schemas/apartment.schema'
import { ApartmentsService } from '../modules/properties/services/apartments.service'
import { MoveInSettlement } from '../modules/rental/schemas/move-in-settlement.schema'
import { RentalApplication } from '../modules/rental/schemas/rental-application.schema'
import {
  SELF_LEASE_CLEANUP_REASON_CODE,
  assertConfirmDbMatches,
  buildRollbackSnapshot,
  parseCliArgs,
  selectSelfLeaseApplications,
  selectSelfLeaseContracts,
  selectUnpaidDepositAgreementsForContracts,
  shouldReleaseApartmentReservation,
  type ApartmentRecord,
  type ApplicationRecord,
  type CleanupRollbackSnapshot,
  type ContractRecord,
  type DepositAgreementRecord,
} from './cleanup-self-lease-records.util'

/**
 * Dọn dữ liệu tự thuê cũ (landlordId === tenantId) tạo trước khi có guard.
 *
 *   mặc định             : dry-run — in danh sách và ghi file rollback snapshot JSON
 *   --apply --confirm-db=<dbName> : đóng hợp đồng mở, hủy thỏa thuận cọc chưa trả,
 *                                   nhả giữ chỗ căn hộ, từ chối hồ sơ pending
 *   --rollback --from=<file>      : khôi phục trạng thái từ file snapshot JSON
 *
 * Chạy: pnpm cleanup:self-lease [-- --apply --confirm-db=<dbName> | --rollback --from=<file>]
 */

function resolveConnectionMeta(
  dataSource: DataSource,
  configService: ConfigService
): { dbName: string; hostLabel: string; client: MongoClient | null } {
  const driver = dataSource.driver as unknown as {
    queryRunner?: { databaseConnection?: MongoClient }
  }
  const client = driver.queryRunner?.databaseConnection ?? null
  if (client) {
    const dbName = client.db().databaseName
    const hosts = client.options?.hosts
      ?.map(h => (h.port ? `${h.host}:${h.port}` : h.host))
      .join(',')
    return { dbName, hostLabel: hosts || 'unknown-host', client }
  }

  const rawUrl = configService.get<string>('database.url') ?? ''
  try {
    const parsed = new URL(rawUrl)
    return {
      dbName: parsed.pathname.replace(/^\//, '') || 'unknown-db',
      hostLabel: parsed.host || 'unknown-host',
      client: null,
    }
  } catch {
    return { dbName: 'unknown-db', hostLabel: 'unknown-host', client: null }
  }
}

function toContractRecord(contract: Contract): ContractRecord {
  const raw = contract as Contract & { cancelledAt?: Date | string | null }
  return {
    _id: contract._id.toHexString(),
    contractCode: contract.contractCode,
    propertyId: contract.propertyId,
    landlordId: contract.landlordId,
    tenantId: contract.tenantId,
    status: contract.status ?? null,
    rentalApplicationId: contract.rentalApplicationId ?? null,
    depositAgreementId: contract.depositAgreementId ?? null,
    cancelledAt: raw.cancelledAt ?? null,
    terminationReasonCode: contract.terminationReasonCode ?? null,
  }
}

function toApplicationRecord(app: RentalApplication): ApplicationRecord {
  return {
    _id: app._id.toHexString(),
    apartmentId: app.apartmentId,
    landlordId: app.landlordId,
    tenantId: app.tenantId,
    status: app.status,
    reasonCode: app.reasonCode ?? null,
    contractId: app.contractId ?? null,
  }
}

function toApartmentRecord(apartment: Apartment): ApartmentRecord {
  return {
    _id: apartment._id.toHexString(),
    title: apartment.title,
    landlordId: apartment.landlordId,
    rentalReservation: apartment.rentalReservation
      ? {
          applicationId: apartment.rentalReservation.applicationId,
          contractId: apartment.rentalReservation.contractId ?? null,
          mode: apartment.rentalReservation.mode,
        }
      : null,
  }
}

function toDepositAgreementRecord(
  agreement: DepositAgreement
): DepositAgreementRecord {
  return {
    _id: agreement._id.toHexString(),
    agreementCode: agreement.agreementCode,
    applicationId: agreement.applicationId,
    status: agreement.status,
  }
}

async function countBlockchainLogs(
  activityLogsRepo: ReturnType<DataSource['getMongoRepository']>,
  client: MongoClient | null,
  contractId: string
): Promise<number> {
  const activityCount = await activityLogsRepo.count({
    where: { kind: 'blockchain', contractId },
  })
  if (!client) return activityCount
  const legacyCount = await client
    .db()
    .collection('blockchain_logs')
    .countDocuments({ contractId })
  return activityCount + legacyCount
}

async function runRollback(
  dataSource: DataSource,
  fromFile: string,
  connectedDbName: string
): Promise<void> {
  const resolvedPath = path.resolve(process.cwd(), fromFile)
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Rollback snapshot file not found: ${resolvedPath}`)
  }
  const snapshot = JSON.parse(
    fs.readFileSync(resolvedPath, 'utf8')
  ) as CleanupRollbackSnapshot

  if (snapshot.version !== 1 || !Array.isArray(snapshot.contracts)) {
    throw new Error(`Invalid rollback snapshot format: ${resolvedPath}`)
  }
  if (snapshot.dbName && snapshot.dbName !== connectedDbName) {
    console.warn(
      `[WARN] Snapshot dbName="${snapshot.dbName}" differs from connected dbName="${connectedDbName}".`
    )
  }

  const contractsRepo = dataSource.getMongoRepository(Contract)
  const depositAgreementsRepo = dataSource.getMongoRepository(DepositAgreement)
  const applicationsRepo = dataSource.getMongoRepository(RentalApplication)
  const apartmentsRepo = dataSource.getMongoRepository(Apartment)

  const now = new Date()

  for (const item of snapshot.contracts) {
    await contractsRepo.updateOne(
      { _id: new ObjectId(item._id) },
      {
        $set: {
          status: item.previousStatus,
          cancelledAt: item.previousCancelledAt
            ? new Date(item.previousCancelledAt)
            : null,
          terminationReasonCode: item.previousTerminationReasonCode,
          updatedAt: now,
        },
      }
    )
  }

  for (const item of snapshot.depositAgreements) {
    await depositAgreementsRepo.updateOne(
      { _id: new ObjectId(item._id) },
      {
        $set: {
          status: item.previousStatus,
          updatedAt: now,
        },
      }
    )
  }

  for (const item of snapshot.applications) {
    await applicationsRepo.updateOne(
      { _id: new ObjectId(item._id) },
      {
        $set: {
          status: item.previousStatus,
          reasonCode: item.previousReasonCode,
          updatedAt: now,
        },
      }
    )
  }

  let restoredReservations = 0
  for (const reservation of snapshot.apartmentReservations) {
    const apartment = await apartmentsRepo.findOne({
      where: { _id: new ObjectId(reservation.apartmentId) },
    })
    if (!apartment) {
      console.warn(
        `[WARN] Cannot restore reservation for apartment ${reservation.apartmentId}: apartment not found.`
      )
      continue
    }
    if (
      apartment.rentalReservation &&
      apartment.rentalReservation.applicationId !== reservation.applicationId
    ) {
      console.warn(
        `[WARN] Cannot restore reservation for apartment ${reservation.apartmentId}: currently reserved by application ${apartment.rentalReservation.applicationId}.`
      )
      continue
    }
    if (!apartment.rentalReservation) {
      await apartmentsRepo.updateOne(
        { _id: apartment._id },
        {
          $set: {
            rentalReservation: {
              applicationId: reservation.applicationId,
              contractId: reservation.contractId,
              reservedAt: now,
              mode: 'application-accepted',
            },
            updatedAt: now,
          },
        }
      )
      restoredReservations += 1
    }
  }

  console.log(
    `Rollback complete: restored ${snapshot.contracts.length} contracts, ${snapshot.depositAgreements.length} deposit agreements, ${snapshot.applications.length} applications, ${restoredReservations} apartment reservations.`
  )
}

async function main(): Promise<void> {
  const cli = parseCliArgs(process.argv.slice(2))

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error'],
  })

  try {
    const dataSource = app.get(DataSource)
    const configService = app.get(ConfigService)
    const { dbName, hostLabel, client } = resolveConnectionMeta(
      dataSource,
      configService
    )
    console.log(`Connected MongoDB: host=${hostLabel} db=${dbName}`)

    if (cli.mode === 'rollback') {
      await runRollback(dataSource, cli.fromFile!, dbName)
      return
    }

    if (cli.mode === 'apply') {
      assertConfirmDbMatches(cli.confirmDb, dbName)
    }

    const contractsRepo = dataSource.getMongoRepository(Contract)
    const applicationsRepo = dataSource.getMongoRepository(RentalApplication)
    const apartmentsRepo = dataSource.getMongoRepository(Apartment)
    const depositAgreementsRepo =
      dataSource.getMongoRepository(DepositAgreement)
    const paymentsRepo = dataSource.getMongoRepository(Payment)
    const settlementsRepo = dataSource.getMongoRepository(MoveInSettlement)
    const activityLogsRepo = dataSource.getMongoRepository(ActivityLog)
    const apartmentsService = app.get(ApartmentsService)

    const [allContracts, allApplications, allApartments, allAgreements] =
      await Promise.all([
        contractsRepo.find(),
        applicationsRepo.find(),
        apartmentsRepo.find(),
        depositAgreementsRepo.find(),
      ])

    const apartmentRecords = allApartments.map(toApartmentRecord)
    const apartmentById = new Map(apartmentRecords.map(a => [a._id, a]))
    const apartmentLandlordById = new Map(
      apartmentRecords.map(a => [a._id, a.landlordId])
    )

    const selectedContracts = selectSelfLeaseContracts(
      allContracts.map(toContractRecord)
    )
    const selectedApplications = selectSelfLeaseApplications(
      allApplications.map(toApplicationRecord),
      apartmentLandlordById
    )
    const selectedAgreements = selectUnpaidDepositAgreementsForContracts(
      selectedContracts,
      allAgreements.map(toDepositAgreementRecord)
    )

    console.log(
      `Self-lease open contracts: ${selectedContracts.length} | Self-lease applications (pending/accepted): ${selectedApplications.length} | Unpaid deposit agreements: ${selectedAgreements.length}`
    )

    for (const contract of selectedContracts) {
      const apartment = apartmentById.get(contract.propertyId)
      const apartmentLabel = apartment?.title ?? contract.propertyId
      const [paymentCount, settlementCount, blockchainLogCount] =
        await Promise.all([
          paymentsRepo.count({ where: { contractId: contract._id } }),
          settlementsRepo.count({ where: { contractId: contract._id } }),
          countBlockchainLogs(activityLogsRepo, client, contract._id),
        ])
      const depositAgreementCount = selectedAgreements.filter(
        d =>
          d._id === contract.depositAgreementId ||
          d.applicationId === contract.rentalApplicationId
      ).length

      console.log(
        `- Contract ${contract._id} "${contract.contractCode}" status=${contract.status ?? 'draft'} apartment="${apartmentLabel}" | payments=${paymentCount} depositAgreements=${depositAgreementCount} settlements=${settlementCount} blockchain_logs=${blockchainLogCount}`
      )
    }

    const pendingApps = selectedApplications.filter(a => a.status === 'pending')
    const acceptedApps = selectedApplications.filter(
      a => a.status === 'accepted'
    )
    console.log(
      `Applications: pending=${pendingApps.length} (will reject), accepted=${acceptedApps.length} (status kept)`
    )

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
    const snapshotFilename = `cleanup-self-lease-${timestamp}.json`
    const snapshotPath = path.resolve(process.cwd(), snapshotFilename)
    const snapshot = buildRollbackSnapshot({
      dbName,
      generatedAt: new Date().toISOString(),
      contracts: selectedContracts,
      depositAgreements: selectedAgreements,
      applications: selectedApplications,
      apartments: apartmentRecords,
    })

    fs.writeFileSync(snapshotPath, JSON.stringify(snapshot, null, 2), 'utf8')
    console.log(`Rollback snapshot written: ${snapshotPath}`)

    if (cli.mode === 'dry-run') {
      console.log(
        `Dry-run complete: no database writes performed. To apply: pnpm cleanup:self-lease -- --apply --confirm-db=${dbName}`
      )
      return
    }

    const now = new Date()
    let cancelledContracts = 0
    let releasedApartments = 0
    let cancelledAgreements = 0
    let rejectedApplications = 0

    for (const contract of selectedContracts) {
      const res = await contractsRepo.updateOne(
        {
          _id: new ObjectId(contract._id),
          status: { $nin: ['cancelled', 'completed', 'terminated'] },
        },
        {
          $set: {
            status: 'cancelled',
            cancelledAt: now,
            terminationReasonCode: SELF_LEASE_CLEANUP_REASON_CODE,
            updatedAt: now,
          },
        }
      )
      if (res.modifiedCount > 0) cancelledContracts += 1

      const apartment = apartmentById.get(contract.propertyId)
      if (
        apartment &&
        shouldReleaseApartmentReservation(apartment, contract) &&
        contract.rentalApplicationId
      ) {
        const released = await apartmentsService.releaseRentalReservation(
          contract.propertyId,
          contract.rentalApplicationId
        )
        if (released) {
          releasedApartments += 1
        } else {
          console.warn(
            `[WARN] Could not release reservation for apartment ${contract.propertyId} (contract ${contract._id}, application ${contract.rentalApplicationId}).`
          )
        }
      }
    }

    for (const agreement of selectedAgreements) {
      const res = await depositAgreementsRepo.updateOne(
        {
          _id: new ObjectId(agreement._id),
          status: { $in: ['draft', 'accepted', 'payment-pending'] },
        },
        {
          $set: {
            status: 'cancelled',
            updatedAt: now,
          },
        }
      )
      if (res.modifiedCount > 0) cancelledAgreements += 1
    }

    for (const application of pendingApps) {
      const res = await applicationsRepo.updateOne(
        {
          _id: new ObjectId(application._id),
          status: 'pending',
        },
        {
          $set: {
            status: 'rejected',
            reasonCode: SELF_LEASE_CLEANUP_REASON_CODE,
            decidedAt: now,
            updatedAt: now,
          },
        }
      )
      if (res.modifiedCount > 0) rejectedApplications += 1
    }

    console.log(
      `Apply complete: cancelledContracts=${cancelledContracts}, releasedApartments=${releasedApartments}, cancelledAgreements=${cancelledAgreements}, rejectedApplications=${rejectedApplications}.`
    )
  } finally {
    await app.close()
  }
}

main().catch((error: unknown) => {
  console.error(error)
  process.exit(1)
})
