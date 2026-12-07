import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { ObjectId } from 'mongodb'
import { MongoRepository } from 'typeorm'
import { NotificationsService } from '../../notifications/services/notifications.service'
import type {
  CreateMaintenanceRequestDto,
  MaintenanceRequestDto,
  ResolveMaintenanceRequestDto,
} from '../dto/contract-maintenance.dto'
import {
  Contract,
  MAX_CONTRACT_MAINTENANCE_REQUESTS,
  type ContractMaintenanceRequest,
} from '../schemas/contract.schema'

export type MaintenanceActor = { userId: string; isStaff: boolean }

type ContractRow = {
  _id: ObjectId
  tenantId: string
  landlordId: string
  status?: string
  maintenanceRequests?: ContractMaintenanceRequest[]
}

const NOTIFICATION_TYPE = 'contract-maintenance'

/**
 * Yêu cầu bảo trì nhúng `Contract.maintenanceRequests[]`. Mọi thao tác ghi là một
 * `updateOne` có điều kiện nên không cần đọc-rồi-ghi mảng và không bao giờ `save`
 * cả hợp đồng.
 */
@Injectable()
export class ContractMaintenanceService {
  private readonly logger = new Logger(ContractMaintenanceService.name)

  constructor(
    @InjectRepository(Contract)
    private readonly contracts: MongoRepository<Contract>,
    @Optional() private readonly notificationsService?: NotificationsService
  ) {}

  async list(
    contractId: string,
    actor: MaintenanceActor
  ): Promise<MaintenanceRequestDto[]> {
    const contract = await this.load(contractId)
    if (!actor.isStaff) this.assertParty(contract, actor.userId)
    return [...(contract.maintenanceRequests ?? [])]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map(toDto)
  }

  async create(
    contractId: string,
    input: CreateMaintenanceRequestDto,
    actor: MaintenanceActor
  ): Promise<MaintenanceRequestDto> {
    const contract = await this.load(contractId)
    if (contract.tenantId !== actor.userId) {
      throw new ForbiddenException('MAINTENANCE_TENANT_ONLY')
    }
    if (contract.status !== 'active') {
      throw new ConflictException('MAINTENANCE_CONTRACT_NOT_ACTIVE')
    }

    const entry: ContractMaintenanceRequest = {
      _id: new ObjectId(),
      description: input.description,
      images: input.images ?? [],
      status: 'pending',
      resolutionNote: null,
      createdAt: new Date(),
      resolvedAt: null,
    }
    // Hợp đồng ghi qua save() mang `maintenanceRequests: null`; $push vào null làm Mongo lỗi (500).
    // Chuẩn hóa về mảng rỗng trước (filter `null` khớp cả null lẫn thiếu trường, không đụng mảng đã có).
    await this.contracts.updateOne(
      { _id: contract._id, maintenanceRequests: null },
      { $set: { maintenanceRequests: [] } }
    )
    const result = await this.contracts.updateOne(
      {
        _id: contract._id,
        status: 'active',
        [`maintenanceRequests.${MAX_CONTRACT_MAINTENANCE_REQUESTS - 1}`]: {
          $exists: false,
        },
      },
      { $push: { maintenanceRequests: entry } } as never
    )
    if (result.matchedCount === 0) {
      throw new ConflictException('MAINTENANCE_LIMIT_REACHED')
    }

    await this.notify(
      contract.landlordId,
      'Yêu cầu bảo trì mới',
      `Khách thuê vừa gửi yêu cầu bảo trì: ${truncate(entry.description)}`,
      contractId
    )
    return toDto(entry)
  }

  async resolve(
    contractId: string,
    requestId: string,
    input: ResolveMaintenanceRequestDto,
    actor: MaintenanceActor
  ): Promise<MaintenanceRequestDto> {
    const contract = await this.load(contractId)
    if (contract.landlordId !== actor.userId) {
      throw new ForbiddenException('MAINTENANCE_LANDLORD_ONLY')
    }
    const requestOid = toObjectId(requestId, 'MAINTENANCE_REQUEST_NOT_FOUND')
    const current = contract.maintenanceRequests?.find(item =>
      item._id.equals(requestOid)
    )
    if (!current) throw new NotFoundException('MAINTENANCE_REQUEST_NOT_FOUND')

    const resolvedAt = new Date()
    const resolutionNote = input.note || null
    const result = await this.contracts.updateOne(
      {
        _id: contract._id,
        maintenanceRequests: {
          $elemMatch: { _id: requestOid, status: 'pending' },
        },
      },
      {
        $set: {
          'maintenanceRequests.$.status': 'resolved',
          'maintenanceRequests.$.resolutionNote': resolutionNote,
          'maintenanceRequests.$.resolvedAt': resolvedAt,
        },
      }
    )
    if (result.matchedCount === 0) {
      throw new ConflictException('MAINTENANCE_ALREADY_RESOLVED')
    }

    await this.notify(
      contract.tenantId,
      'Yêu cầu bảo trì đã được xử lý',
      `Chủ nhà đã xử lý yêu cầu: ${truncate(current.description)}`,
      contractId
    )
    return toDto({
      ...current,
      status: 'resolved',
      resolutionNote,
      resolvedAt,
    })
  }

  /** Đọc thô vì entity `Contract` bỏ `maintenanceRequests` khi nạp. */
  async findRequests(
    contractId: string
  ): Promise<ContractMaintenanceRequest[]> {
    const contract = await this.load(contractId)
    return contract.maintenanceRequests ?? []
  }

  private async load(contractId: string): Promise<ContractRow> {
    const _id = toObjectId(contractId, 'CONTRACT_NOT_FOUND')
    const rows = (await this.contracts
      .aggregate([
        { $match: { _id } },
        {
          $project: {
            tenantId: 1,
            landlordId: 1,
            status: 1,
            maintenanceRequests: 1,
          },
        },
      ])
      .toArray()) as ContractRow[]
    const contract = rows[0]
    if (!contract) throw new NotFoundException('CONTRACT_NOT_FOUND')
    return contract
  }

  private assertParty(contract: ContractRow, userId: string): void {
    if (contract.tenantId !== userId && contract.landlordId !== userId) {
      throw new ForbiddenException('MAINTENANCE_FORBIDDEN')
    }
  }

  private async notify(
    userId: string,
    title: string,
    body: string,
    contractId: string
  ): Promise<void> {
    if (!this.notificationsService) return
    try {
      await this.notificationsService.createNotification(
        userId,
        title,
        body,
        NOTIFICATION_TYPE,
        { contractId, link: `/contracts/${contractId}` }
      )
    } catch (error: unknown) {
      this.logger.warn(
        `Maintenance notification failed: ${error instanceof Error ? error.message : String(error)}`
      )
    }
  }
}

function toObjectId(id: string, notFoundCode: string): ObjectId {
  if (!ObjectId.isValid(id)) throw new NotFoundException(notFoundCode)
  return new ObjectId(id)
}

function truncate(text: string, max = 80): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function toDto(item: ContractMaintenanceRequest): MaintenanceRequestDto {
  return {
    id: item._id.toHexString(),
    description: item.description,
    images: item.images,
    status: item.status,
    resolutionNote: item.resolutionNote,
    createdAt: item.createdAt.toISOString(),
    resolvedAt: item.resolvedAt ? item.resolvedAt.toISOString() : null,
  }
}
