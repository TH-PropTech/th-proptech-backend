import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { ObjectId } from 'mongodb'
import { MongoRepository } from 'typeorm'
import { Contract } from '../../contracts/schemas/contract.schema'
import { MoveOutHandover } from '../../rental/schemas/move-out-handover.schema'
import { User } from '../../users/schemas/user.schema'
import type {
  ApartmentReviewDto,
  ApartmentReviewListDto,
  CreateApartmentReviewDto,
} from '../dto/apartment-review.dto'
import {
  Apartment,
  MAX_APARTMENT_REVIEWS,
  type ApartmentReviewEntry,
  type ReviewRatings,
} from '../schemas/apartment.schema'

const RATING_KEYS: Array<keyof ReviewRatings> = [
  'responsiveness',
  'quality',
  'maintenance',
  'commitment',
]

/**
 * Đánh giá nhúng `Apartment.reviews[]`. Ghi một `updateOne` có điều kiện: còn dưới
 * trần và hợp đồng chưa có đánh giá, nên hai request đồng thời không tạo hai bản.
 */
@Injectable()
export class ApartmentReviewsService {
  constructor(
    @InjectRepository(Apartment)
    private readonly apartments: MongoRepository<Apartment>,
    @InjectRepository(Contract)
    private readonly contracts: MongoRepository<Contract>,
    @InjectRepository(MoveOutHandover)
    private readonly moveOutHandovers: MongoRepository<MoveOutHandover>,
    @InjectRepository(User)
    private readonly users: MongoRepository<User>
  ) {}

  async listForApartment(apartmentId: string): Promise<ApartmentReviewListDto> {
    const reviews = await this.loadReviews(toObjectId(apartmentId))
    const items = [...reviews]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map(toPublicDto)
    return { items, count: items.length, averages: averagesOf(reviews) }
  }

  async findForContract(
    contractId: string,
    userId: string
  ): Promise<ApartmentReviewDto | null> {
    const contract = await this.loadContract(contractId)
    if (contract.tenantId !== userId && contract.landlordId !== userId) {
      throw new ForbiddenException('REVIEW_FORBIDDEN')
    }
    const reviews = await this.loadReviews(toObjectId(contract.propertyId))
    const own = reviews.find(review => review.contractId === contractId)
    return own ? toPublicDto(own) : null
  }

  async create(
    contractId: string,
    input: CreateApartmentReviewDto,
    userId: string
  ): Promise<ApartmentReviewDto> {
    const contract = await this.loadContract(contractId)
    if (contract.tenantId !== userId) {
      throw new ForbiddenException('REVIEW_TENANT_ONLY')
    }
    await this.assertContractEnded(contract)

    const now = new Date()
    const ratings: ReviewRatings = {
      responsiveness: input.ratings.responsiveness,
      quality: input.ratings.quality,
      maintenance: input.ratings.maintenance,
      commitment: input.ratings.commitment,
    }
    const entry: ApartmentReviewEntry = {
      _id: new ObjectId(),
      authorId: userId,
      authorName: await this.authorName(userId),
      targetUserId: contract.landlordId,
      contractId,
      comment: input.comment,
      ratings,
      overall: overallOf(ratings),
      createdAt: now,
      updatedAt: now,
    }
    const result = await this.apartments.updateOne(
      {
        _id: toObjectId(contract.propertyId),
        'reviews.contractId': { $ne: contractId },
        [`reviews.${MAX_APARTMENT_REVIEWS - 1}`]: { $exists: false },
      },
      { $push: { reviews: entry } } as never
    )
    if (result.matchedCount === 0) {
      throw new ConflictException('REVIEW_ALREADY_EXISTS_OR_LIMIT_REACHED')
    }
    return toPublicDto(entry)
  }

  private async assertContractEnded(contract: Contract): Promise<void> {
    if (contract.status === 'completed') return
    if (contract.status === 'terminated') {
      const handover = await this.moveOutHandovers.findOne({
        where: { contractId: contract._id.toHexString() },
      })
      if (handover?.status === 'completed') return
    }
    throw new ConflictException('REVIEW_CONTRACT_NOT_ENDED')
  }

  private async loadContract(contractId: string): Promise<Contract> {
    const contract = await this.contracts.findOne({
      where: { _id: toObjectId(contractId) },
    })
    if (!contract) throw new NotFoundException('CONTRACT_NOT_FOUND')
    return contract
  }

  /** Đọc thô vì entity `Apartment` bỏ `reviews` khi nạp. */
  private async loadReviews(
    apartmentId: ObjectId
  ): Promise<ApartmentReviewEntry[]> {
    const rows = (await this.apartments
      .aggregate([
        { $match: { _id: apartmentId } },
        { $project: { reviews: 1 } },
      ])
      .toArray()) as Array<{ reviews?: ApartmentReviewEntry[] }>
    if (rows.length === 0) throw new NotFoundException('APARTMENT_NOT_FOUND')
    return rows[0]?.reviews ?? []
  }

  private async authorName(userId: string): Promise<string> {
    const user = ObjectId.isValid(userId)
      ? await this.users.findOne({ where: { _id: new ObjectId(userId) } })
      : null
    return shortName(user?.fullName ?? '')
  }
}

function toObjectId(id: string): ObjectId {
  if (!ObjectId.isValid(id)) throw new NotFoundException('NOT_FOUND')
  return new ObjectId(id)
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

export function overallOf(ratings: ReviewRatings): number {
  return round1(
    RATING_KEYS.reduce((sum, key) => sum + ratings[key], 0) / RATING_KEYS.length
  )
}

/** "Trần Minh Hiếu" -> "Trần Minh H."; không đủ dữ liệu thì "Khách thuê". */
export function shortName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'Khách thuê'
  if (parts.length === 1) return parts[0] ?? 'Khách thuê'
  const last = parts[parts.length - 1] ?? ''
  return `${parts.slice(0, -1).join(' ')} ${last.charAt(0).toUpperCase()}.`
}

function averagesOf(
  reviews: ApartmentReviewEntry[]
): ApartmentReviewListDto['averages'] {
  if (reviews.length === 0) return null
  const avg = (key: keyof ReviewRatings): number =>
    round1(reviews.reduce((sum, r) => sum + r.ratings[key], 0) / reviews.length)
  return {
    responsiveness: avg('responsiveness'),
    quality: avg('quality'),
    maintenance: avg('maintenance'),
    commitment: avg('commitment'),
    overall: round1(
      reviews.reduce((sum, r) => sum + r.overall, 0) / reviews.length
    ),
  }
}

function toPublicDto(review: ApartmentReviewEntry): ApartmentReviewDto {
  return {
    id: review._id.toHexString(),
    authorName: review.authorName,
    ratings: { ...review.ratings },
    overall: review.overall,
    comment: review.comment,
    createdAt: review.createdAt.toISOString(),
  }
}
