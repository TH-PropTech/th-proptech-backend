export const SELF_LEASE_CLEANUP_REASON_CODE = 'SELF_LEASE_DATA_CLEANUP'

export const CLOSED_CONTRACT_STATUSES = new Set([
  'cancelled',
  'completed',
  'terminated',
])

export const UNPAID_DEPOSIT_STATUSES = new Set([
  'draft',
  'accepted',
  'payment-pending',
])

export interface ContractRecord {
  _id: string
  contractCode: string
  propertyId: string
  landlordId: string
  tenantId: string
  status?: string | null
  rentalApplicationId?: string | null
  depositAgreementId?: string | null
  cancelledAt?: Date | string | null
  terminationReasonCode?: string | null
}

export interface ApplicationRecord {
  _id: string
  apartmentId: string
  landlordId?: string | null
  tenantId: string
  status: string
  reasonCode?: string | null
  contractId?: string | null
}

export interface ApartmentRecord {
  _id: string
  title?: string | null
  landlordId: string
  rentalReservation?: {
    applicationId: string
    contractId?: string | null
    mode?: string | null
  } | null
}

export interface DepositAgreementRecord {
  _id: string
  agreementCode: string
  applicationId: string
  status: string
}

export interface CleanupRollbackSnapshot {
  version: 1
  generatedAt: string
  dbName: string
  reasonCode: string
  contracts: Array<{
    _id: string
    contractCode: string
    propertyId: string
    rentalApplicationId: string | null
    previousStatus: string | null
    previousCancelledAt: string | null
    previousTerminationReasonCode: string | null
  }>
  depositAgreements: Array<{
    _id: string
    agreementCode: string
    applicationId: string
    previousStatus: string
  }>
  applications: Array<{
    _id: string
    apartmentId: string
    previousStatus: string
    previousReasonCode: string | null
  }>
  apartmentReservations: Array<{
    apartmentId: string
    applicationId: string
    contractId: string | null
  }>
}

export type CleanupCliMode = 'dry-run' | 'apply' | 'rollback'

export interface CleanupCliArgs {
  mode: CleanupCliMode
  confirmDb: string | undefined
  fromFile: string | undefined
}

/**
 * Selects open contracts where the landlord and tenant are the same user.
 * Skips already-closed contracts (`completed`, `terminated`, `cancelled`).
 */
export function selectSelfLeaseContracts(
  contracts: ContractRecord[]
): ContractRecord[] {
  return contracts.filter(
    contract =>
      Boolean(contract.landlordId) &&
      contract.landlordId === contract.tenantId &&
      !CLOSED_CONTRACT_STATUSES.has(contract.status ?? 'draft')
  )
}

/**
 * Selects `pending` and `accepted` rental applications where the applicant
 * (`tenantId`) is the landlord of the target apartment.
 */
export function selectSelfLeaseApplications(
  applications: ApplicationRecord[],
  apartmentLandlordById: Map<string, string>
): ApplicationRecord[] {
  return applications.filter(application => {
    if (application.status !== 'pending' && application.status !== 'accepted') {
      return false
    }
    const landlordId =
      apartmentLandlordById.get(application.apartmentId) ??
      application.landlordId
    return Boolean(landlordId && application.tenantId === landlordId)
  })
}

/**
 * Selects unpaid deposit agreements linked to the selected contracts.
 */
export function selectUnpaidDepositAgreementsForContracts(
  contracts: ContractRecord[],
  agreements: DepositAgreementRecord[]
): DepositAgreementRecord[] {
  const agreementIds = new Set(
    contracts.map(c => c.depositAgreementId).filter((id): id is string => !!id)
  )
  const applicationIds = new Set(
    contracts.map(c => c.rentalApplicationId).filter((id): id is string => !!id)
  )

  const seen = new Set<string>()
  const result: DepositAgreementRecord[] = []
  for (const agreement of agreements) {
    if (!UNPAID_DEPOSIT_STATUSES.has(agreement.status)) continue
    if (
      !agreementIds.has(agreement._id) &&
      !applicationIds.has(agreement.applicationId)
    ) {
      continue
    }
    if (seen.has(agreement._id)) continue
    seen.add(agreement._id)
    result.push(agreement)
  }
  return result
}

/**
 * Checks whether an apartment's current reservation belongs to the contract.
 */
export function shouldReleaseApartmentReservation(
  apartment: ApartmentRecord,
  contract: ContractRecord
): boolean {
  const reservation = apartment.rentalReservation
  if (!reservation) return false
  if (reservation.contractId && reservation.contractId === contract._id) {
    return true
  }
  return (
    Boolean(contract.rentalApplicationId) &&
    reservation.applicationId === contract.rentalApplicationId
  )
}

function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (!value) return null
  return value instanceof Date ? value.toISOString() : value
}

/**
 * Builds a serializable rollback snapshot of all records that `--apply` will mutate.
 */
export function buildRollbackSnapshot(input: {
  dbName: string
  generatedAt: string
  contracts: ContractRecord[]
  depositAgreements: DepositAgreementRecord[]
  applications: ApplicationRecord[]
  apartments: ApartmentRecord[]
}): CleanupRollbackSnapshot {
  const apartmentById = new Map(input.apartments.map(a => [a._id, a]))
  const reservationByAptId = new Map<
    string,
    { apartmentId: string; applicationId: string; contractId: string | null }
  >()

  for (const contract of input.contracts) {
    const apartment = apartmentById.get(contract.propertyId)
    if (!apartment || !shouldReleaseApartmentReservation(apartment, contract)) {
      continue
    }
    const reservation = apartment.rentalReservation
    if (!reservation || reservationByAptId.has(apartment._id)) continue
    reservationByAptId.set(apartment._id, {
      apartmentId: apartment._id,
      applicationId: reservation.applicationId,
      contractId: reservation.contractId ?? null,
    })
  }

  return {
    version: 1,
    generatedAt: input.generatedAt,
    dbName: input.dbName,
    reasonCode: SELF_LEASE_CLEANUP_REASON_CODE,
    contracts: input.contracts.map(contract => ({
      _id: contract._id,
      contractCode: contract.contractCode,
      propertyId: contract.propertyId,
      rentalApplicationId: contract.rentalApplicationId ?? null,
      previousStatus: contract.status ?? null,
      previousCancelledAt: toIsoOrNull(contract.cancelledAt),
      previousTerminationReasonCode: contract.terminationReasonCode ?? null,
    })),
    depositAgreements: input.depositAgreements.map(agreement => ({
      _id: agreement._id,
      agreementCode: agreement.agreementCode,
      applicationId: agreement.applicationId,
      previousStatus: agreement.status,
    })),
    applications: input.applications
      .filter(application => application.status === 'pending')
      .map(application => ({
        _id: application._id,
        apartmentId: application.apartmentId,
        previousStatus: application.status,
        previousReasonCode: application.reasonCode ?? null,
      })),
    apartmentReservations: Array.from(reservationByAptId.values()),
  }
}

function readArgValue(argv: string[], prefix: string): string | undefined {
  const match = argv.find(arg => arg.startsWith(prefix))
  if (!match) return undefined
  const value = match.slice(prefix.length).trim()
  return value.length > 0 ? value : undefined
}

/**
 * Parses CLI flags for `cleanup-self-lease-records.ts`.
 */
export function parseCliArgs(argv: string[]): CleanupCliArgs {
  const apply = argv.includes('--apply')
  const rollback = argv.includes('--rollback')

  if (apply && rollback) {
    throw new Error('Cannot combine --apply and --rollback in one invocation.')
  }

  const confirmDb = readArgValue(argv, '--confirm-db=')
  const fromFile = readArgValue(argv, '--from=')

  if (apply) {
    if (!confirmDb) {
      throw new Error(
        '--apply requires --confirm-db=<dbName> matching the connected database.'
      )
    }
    return { mode: 'apply', confirmDb, fromFile }
  }

  if (rollback) {
    if (!fromFile) {
      throw new Error('--rollback requires --from=<snapshot-file.json>.')
    }
    return { mode: 'rollback', confirmDb, fromFile }
  }

  return { mode: 'dry-run', confirmDb, fromFile }
}

/**
 * Verifies `--confirm-db=<dbName>` matches the connected MongoDB database name.
 */
export function assertConfirmDbMatches(
  confirmDb: string | undefined,
  connectedDbName: string
): void {
  if (!confirmDb || confirmDb !== connectedDbName) {
    throw new Error(
      `Database confirmation mismatch: --confirm-db="${confirmDb ?? ''}" does not match connected database "${connectedDbName}".`
    )
  }
}
