import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { ObjectId } from 'mongodb'
import { MongoRepository } from 'typeorm'
import { NotificationsService } from '../../notifications/services/notifications.service'
import {
  CreateListingEditRequestDto,
  ListingEditRequestQueryDto,
  ResolveListingEditRequestDto,
} from '../dto/listing-edit-request.dto'
import { Apartment } from '../schemas/apartment.schema'
import { ListingEditRequest } from '../schemas/listing-edit-request.schema'

export interface ListingEditRequestListResult {
  items: ListingEditRequest[]
  total: number
  page: number
  limit: number
}

const DEFAULT_LIMIT = 20

@Injectable()
export class ListingEditRequestsService {
  private readonly logger = new Logger(ListingEditRequestsService.name)

  constructor(
    @InjectRepository(ListingEditRequest)
    private readonly requestRepository: MongoRepository<ListingEditRequest>,
    @InjectRepository(Apartment)
    private readonly apartmentRepository: MongoRepository<Apartment>,
    private readonly notifications: NotificationsService
  ) {}

  /** Chủ nhà gửi yêu cầu cho tin đang hiển thị; tin chờ duyệt/bị từ chối vẫn tự sửa được. */
  async create(
    landlordId: string,
    dto: CreateListingEditRequestDto
  ): Promise<ListingEditRequest> {
    if (!ObjectId.isValid(dto.apartmentId)) {
      throw new NotFoundException('APARTMENT_NOT_FOUND')
    }
    const apartment = await this.apartmentRepository.findOne({
      where: { _id: new ObjectId(dto.apartmentId) },
    })
    if (!apartment) throw new NotFoundException('APARTMENT_NOT_FOUND')
    if (apartment.landlordId !== landlordId) {
      throw new ForbiddenException('APARTMENT_ACCESS_DENIED')
    }
    if (apartment.status !== 'available') {
      throw new BadRequestException('LISTING_NOT_EDIT_REQUESTABLE')
    }

    const open = await this.requestRepository.findOne({
      where: { apartmentId: dto.apartmentId, status: 'open' },
    })
    if (open) throw new ConflictException('LISTING_EDIT_REQUEST_OPEN_EXISTS')

    return this.requestRepository.save(
      this.requestRepository.create({
        apartmentId: dto.apartmentId,
        apartmentTitle: apartment.title,
        landlordId,
        note: dto.note.trim(),
        status: 'open',
        resolvedBy: null,
        staffNote: null,
        resolvedAt: null,
      })
    )
  }

  listMine(
    landlordId: string,
    apartmentId?: string
  ): Promise<ListingEditRequest[]> {
    return this.requestRepository.find({
      where: { landlordId, ...(apartmentId ? { apartmentId } : {}) },
      order: { createdAt: 'DESC' },
      take: 100,
    })
  }

  async queue(
    query: ListingEditRequestQueryDto
  ): Promise<ListingEditRequestListResult> {
    const page = query.page ?? 1
    const limit = query.limit ?? DEFAULT_LIMIT
    const status = query.status ?? 'open'
    const [items, total] = await this.requestRepository.findAndCount({
      where: { status },
      order: { createdAt: 'ASC' },
      skip: (page - 1) * limit,
      take: limit,
    })
    return { items, total, page, limit }
  }

  /** Nhân viên đóng yêu cầu. Cập nhật có điều kiện trạng thái nên hai nhân viên không ghi đè nhau. */
  async resolve(
    id: string,
    staffId: string,
    dto: ResolveListingEditRequestDto
  ): Promise<ListingEditRequest> {
    if (!ObjectId.isValid(id)) {
      throw new NotFoundException('LISTING_EDIT_REQUEST_NOT_FOUND')
    }
    const _id = new ObjectId(id)
    const resolvedAt = new Date()
    const result = await this.requestRepository.updateOne(
      { _id, status: 'open' },
      {
        $set: {
          status: dto.resolution,
          resolvedBy: staffId,
          staffNote: dto.staffNote?.trim() || null,
          resolvedAt,
          updatedAt: resolvedAt,
        },
      }
    )
    const saved = await this.requestRepository.findOne({ where: { _id } })
    if (!saved) throw new NotFoundException('LISTING_EDIT_REQUEST_NOT_FOUND')
    if (result.matchedCount !== 1) {
      throw new ConflictException('LISTING_EDIT_REQUEST_ALREADY_RESOLVED')
    }

    await this.notifyLandlord(saved)
    return saved
  }

  private async notifyLandlord(request: ListingEditRequest): Promise<void> {
    const done = request.status === 'done'
    try {
      await this.notifications.createNotification(
        request.landlordId,
        done
          ? 'Tin đăng đã được chỉnh sửa'
          : 'Yêu cầu chỉnh sửa tin bị từ chối',
        request.staffNote ??
          (done
            ? `Nhân viên đã cập nhật tin "${request.apartmentTitle}" theo yêu cầu của bạn.`
            : `Yêu cầu chỉnh sửa tin "${request.apartmentTitle}" chưa được chấp nhận.`),
        'listing-edit-request-resolved',
        {
          requestId: request._id.toHexString(),
          apartmentId: request.apartmentId,
        }
      )
    } catch (error: unknown) {
      this.logger.warn(
        `Listing edit request notification failed: ${error instanceof Error ? error.message : String(error)}`
      )
    }
  }
}
