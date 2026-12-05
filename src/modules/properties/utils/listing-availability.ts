import type { Apartment } from '../schemas/apartment.schema'

type ListingState = Pick<
  Apartment,
  'status' | 'expiresAt' | 'rentalReservation'
>

/**
 * Tin hết hạn: đã bị job đánh dấu `expired`, hoặc đã quá `expiresAt` mà job chưa chạy.
 * Phân biệt với `LISTING_UNAVAILABLE` để khách biết tin cần được chủ nhà đăng lại.
 */
export function isListingExpired(apartment: {
  status: string
  expiresAt?: Date | string | null
}): boolean {
  if (apartment.status === 'expired') return true
  if (!apartment.expiresAt) return false
  return new Date(apartment.expiresAt).getTime() <= Date.now()
}

export type ListingClosedReason =
  | 'rented'
  | 'deposit-paid'
  | 'reserved'
  | 'expired'
  | 'not-listed'

/**
 * Lý do căn hộ không còn nhận khách mới (đặt lịch xem, nộp hồ sơ thuê), hoặc `null` khi còn trống.
 * Cùng điều kiện với nộp hồ sơ thuê: phải `available`, chưa hết hạn và chưa có ai giữ chỗ.
 * Giữ chỗ được nhả (`rentalReservation = null`) khi hồ sơ bị hủy hoặc hợp đồng kết thúc.
 */
export function listingClosedReason(
  apartment: ListingState
): ListingClosedReason | null {
  const reservation = apartment.rentalReservation
  if (apartment.status === 'rented' || reservation?.contractId) return 'rented'
  if (isListingExpired(apartment)) return 'expired'
  if (apartment.status !== 'available') return 'not-listed'
  if (reservation?.mode === 'deposit-paid') return 'deposit-paid'
  if (reservation) return 'reserved'
  return null
}
