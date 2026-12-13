import { ApartmentFilterDto } from '../dto/apartment-filter.dto'

export interface ApartmentMongoQuery {
  $or?: Array<Record<string, unknown>>
  $and?: ApartmentMongoQuery[]
  city?: string | Record<string, unknown>
  district?: string | Record<string, unknown>
  ward?: string | Record<string, unknown>
  street?: string | Record<string, unknown>
  projectName?: string | Record<string, unknown>
  category?: string
  priceMonthly?: { $gte?: number; $lte?: number }
  area?: { $gte?: number; $lte?: number }
  bedrooms?: number
  bathrooms?: number
  direction?: string
  balconyDirection?: string
  furniture?: string | Record<string, unknown>
  moveInTime?: string
  electricity?: string
  water?: string
  internet?: string
  isVerified?: boolean
  amenities?: { $all: string[] }
  [key: string]: unknown
}

function normalizeCity(city?: string): string {
  if (!city) return ''
  const norm = city.toLowerCase()
  if (
    norm.includes('hồ chí minh') ||
    norm.includes('tp.hcm') ||
    norm.includes('tphcm') ||
    norm.includes('hcm') ||
    norm.includes('sài gòn')
  ) {
    return 'hcm'
  }
  if (norm.includes('hà nội') || norm.includes('hn')) {
    return 'hn'
  }
  return norm
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function buildVietnameseRegex(str: string): string {
  const search = str.toLowerCase()
  const map: Record<string, string> = {
    a: '[aàáảãạăằắẳẵặâầấẩẫậAÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬ]',
    à: '[aàáảãạăằắẳẵặâầấẩẫậAÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬ]',
    á: '[aàáảãạăằắẳẵặâầấẩẫậAÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬ]',
    ả: '[aàáảãạăằắẳẵặâầấẩẫậAÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬ]',
    ã: '[aàáảãạăằắẳẵặâầấẩẫậAÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬ]',
    ạ: '[aàáảãạăằắẳẵặâầấẩẫậAÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬ]',
    ă: '[aàáảãạăằắẳẵặâầấẩẫậAÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬ]',
    ằ: '[aàáảãạăằắẳẵặâầấẩẫậAÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬ]',
    ắ: '[aàáảãạăằắẳẵặâầấẩẫậAÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬ]',
    ẳ: '[aàáảãạăằắẳẵặâầấẩẫậAÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬ]',
    ẵ: '[aàáảãạăằắẳẵặâầấẩẫậAÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬ]',
    ặ: '[aàáảãạăằắẳẵặâầấẩẫậAÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬ]',
    â: '[aàáảãạăằắẳẵặâầấẩẫậAÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬ]',
    ầ: '[aàáảãạăằắẳẵặâầấẩẫậAÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬ]',
    ấ: '[aàáảãạăằắẳẵặâầấẩẫậAÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬ]',
    ẩ: '[aàáảãạăằắẳẵặâầấẩẫậAÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬ]',
    ẫ: '[aàáảãạăằắẳẵặâầấẩẫậAÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬ]',
    ậ: '[aàáảãạăằắẳẵặâầấẩẫậAÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬ]',
    e: '[eèéẻẽẹêềếểễệEÈÉẺẼẸÊỀẾỂỄỆ]',
    è: '[eèéẻẽẹêềếểễệEÈÉẺẼẸÊỀẾỂỄỆ]',
    é: '[eèéẻẽẹêềếểễệEÈÉẺẼẸÊỀẾỂỄỆ]',
    ẻ: '[eèéẻẽẹêềếểễệEÈÉẺẼẸÊỀẾỂỄỆ]',
    ẽ: '[eèéẻẽẹêềếểễệEÈÉẺẼẸÊỀẾỂỄỆ]',
    ẹ: '[eèéẻẽẹêềếểễệEÈÉẺẼẸÊỀẾỂỄỆ]',
    ê: '[eèéẻẽẹêềếểễệEÈÉẺẼẸÊỀẾỂỄỆ]',
    ề: '[eèéẻẽẹêềếểễệEÈÉẺẼẸÊỀẾỂỄỆ]',
    ế: '[eèéẻẽẹêềếểễệEÈÉẺẼẸÊỀẾỂỄỆ]',
    ể: '[eèéẻẽẹêềếểễệEÈÉẺẼẸÊỀẾỂỄỆ]',
    ẽ: '[eèéẻẽẹêềếểễệEÈÉẺẼẸÊỀẾỂỄỆ]',
    ệ: '[eèéẻẽẹêềếểễệEÈÉẺẼẸÊỀẾỂỄỆ]',
    i: '[iìíỉĩịIÌÍỈĨỊ]',
    ì: '[iìíỉĩịIÌÍỈĨỊ]',
    í: '[iìíỉĩịIÌÍỈĨỊ]',
    ỉ: '[iìíỉĩịIÌÍỈĨỊ]',
    ĩ: '[iìíỉĩịIÌÍỈĨỊ]',
    ị: '[iìíỉĩịIÌÍỈĨỊ]',
    o: '[oòóỏõọôồốổỗộơờớởỡợOÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢ]',
    ò: '[oòóỏõọôồốổỗộơờớởỡợOÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢ]',
    ó: '[oòóỏõọôồốổỗộơờớởỡợOÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢ]',
    ỏ: '[oòóỏõọôồốổỗộơờớởỡợOÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢ]',
    õ: '[oòóỏõọôồốổỗộơờớởỡợOÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢ]',
    ọ: '[oòóỏõọôồốổỗộơờớởỡợOÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢ]',
    ô: '[oòóỏõọôồốổỗộơờớởỡợOÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢ]',
    ồ: '[oòóỏõọôồốổỗộơờớởỡợOÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢ]',
    ố: '[oòóỏõọôồốổỗộơờớởỡợOÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢ]',
    ổ: '[oòóỏõọôồốổỗộơờớởỡợOÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢ]',
    ỗ: '[oòóỏõọôồốổỗộơờớởỡợOÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢ]',
    ộ: '[oòóỏõọôồốổỗộơờớởỡợOÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢ]',
    ơ: '[oòóỏõọôồốổỗộơờớởỡợOÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢ]',
    ờ: '[oòóỏõọôồốổỗộơờớởỡợOÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢ]',
    ớ: '[oòóỏõọôồốổỗộơờớởỡợOÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢ]',
    ở: '[oòóỏõọôồốổỗộơờớởỡợOÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢ]',
    ỡ: '[oòóỏõọôồốổỗộơờớởỡợOÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢ]',
    ợ: '[oòóỏõọôồốổỗộơờớởỡợOÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢ]',
    u: '[uùúủũụưừứửữựUÙÚỦŨỤƯỪỨỬỮỰ]',
    ù: '[uùúủũụưừứửữựUÙÚỦŨỤƯỪỨỬỮỰ]',
    ú: '[uùúủũụưừứửữựUÙÚỦŨỤƯỪỨỬỮỰ]',
    ủ: '[uùúủũụưừứửữựUÙÚỦŨỤƯỪỨỬỮỰ]',
    ũ: '[uùúủũụưừứửữựUÙÚỦŨỤƯỪỨỬỮỰ]',
    ụ: '[uùúủũụưừứửữựUÙÚỦŨỤƯỪỨỬỮỰ]',
    ư: '[uùúủũụưừứửữựUÙÚỦŨỤƯỪỨỬỮỰ]',
    ừ: '[uùúủũụưừứửữựUÙÚỦŨỤƯỪỨỬỮỰ]',
    ứ: '[uùúủũụưừứửữựUÙÚỦŨỤƯỪỨỬỮỰ]',
    ử: '[uùúủũụưừứửữựUÙÚỦŨỤƯỪỨỬỮỰ]',
    ữ: '[uùúủũụưừứửữựUÙÚỦŨỤƯỪỨỬỮỰ]',
    ự: '[uùúủũụưừứửữựUÙÚỦŨỤƯỪỨỬỮỰ]',
    y: '[yỳýỷỹỵYỲÝỶỸỴ]',
    ỳ: '[yỳýỷỹỵYỲÝỶỸỴ]',
    ý: '[yỳýỷỹỵYỲÝỶỸỴ]',
    ỷ: '[yỳýỷỹỵYỲÝỶỸỴ]',
    ỹ: '[yỳýỷỹỵYỲÝỶỸỴ]',
    ỵ: '[yỳýỷỹỵYỲÝỶỸỴ]',
    d: '[dđDĐ]',
    đ: '[dđDĐ]',
  }
  return search
    .split('')
    .map(char => map[char] || escapeRegex(char))
    .join('')
}

/**
 * Dựng điều kiện Mongo cho danh sách căn hộ công khai từ bộ lọc.
 * Dùng chung cho đường đọc có cache (ApartmentsQueryService) và đường nội bộ (ApartmentsService).
 */
export function buildApartmentQuery(
  filters?: ApartmentFilterDto
): ApartmentMongoQuery {
  const query: ApartmentMongoQuery = {}

  if (filters) {
    const orGroups: Array<Array<Record<string, unknown>>> = []
    const {
      search,
      city,
      district,
      ward,
      street,
      projectName,
      category,
      minPrice,
      maxPrice,
      minArea,
      maxArea,
      bedrooms,
      bathrooms,
      direction,
      balconyDirection,
      furniture,
      moveInTime,
      electricity,
      water,
      internet,
      isVerified,
      hasMedia,
      onlyAvailable,
      amenities,
    } = filters

    // 1. Từ khóa tìm kiếm (Accent insensitive regex)
    if (search && search.trim() !== '') {
      const regexVal = { $regex: buildVietnameseRegex(search), $options: 'i' }
      orGroups.push([
        { title: regexVal },
        { description: regexVal },
        { location: regexVal },
        { projectName: regexVal },
        { district: regexVal },
      ])
    }

    // 2. Thành phố (Chuẩn hóa TP.HCM và Hà Nội)
    if (city && city.trim() !== '') {
      const cityNorm = normalizeCity(city)
      if (cityNorm === 'hcm') {
        query.city = { $regex: 'Hồ Chí Minh|TP.HCM|HCM', $options: 'i' }
      } else if (cityNorm === 'hn') {
        query.city = { $regex: 'Hà Nội|HN', $options: 'i' }
      } else {
        query.city = { $regex: escapeRegex(city), $options: 'i' }
      }
    }

    // 3. Quận, Phường, Đường phố, Dự án, Tòa nhà
    if (district && district.trim() !== '') {
      query.district = { $regex: escapeRegex(district), $options: 'i' }
    }
    if (ward && ward.trim() !== '') {
      query.ward = { $regex: escapeRegex(ward), $options: 'i' }
    }
    if (street && street.trim() !== '') {
      query.street = { $regex: escapeRegex(street), $options: 'i' }
    }
    if (projectName && projectName.trim() !== '') {
      query.projectName = { $regex: escapeRegex(projectName), $options: 'i' }
    }

    // 4. Phân loại căn hộ
    if (category && category !== 'Tất cả') {
      query.category = category
    }

    // 5. Khoảng giá (Triệu VNĐ -> VNĐ)
    if (minPrice !== undefined || maxPrice !== undefined) {
      query.priceMonthly = {}
      if (minPrice !== undefined) {
        query.priceMonthly.$gte = minPrice * 1000000
      }
      if (maxPrice !== undefined) {
        query.priceMonthly.$lte = maxPrice * 1000000
      }
    }

    // 6. Diện tích (m²)
    if (minArea !== undefined || maxArea !== undefined) {
      query.area = {}
      if (minArea !== undefined) {
        query.area.$gte = minArea
      }
      if (maxArea !== undefined) {
        query.area.$lte = maxArea
      }
    }

    // 7. Phòng ngủ / Phòng tắm
    if (bedrooms !== undefined) {
      query.bedrooms = bedrooms
    }
    if (bathrooms !== undefined) {
      query.bathrooms = bathrooms
    }

    // 8. Hướng nhà, Hướng ban công
    if (direction && direction !== 'all') {
      query.direction = direction
    }
    if (balconyDirection && balconyDirection !== 'all') {
      query.balconyDirection = balconyDirection
    }

    // 9. Nội thất (So khớp fuzzy chứa)
    if (furniture && furniture !== 'all') {
      query.furniture = { $regex: escapeRegex(furniture), $options: 'i' }
    }

    // 10. Thời gian dọn vào
    if (moveInTime && moveInTime !== 'all') {
      query.moveInTime = moveInTime
    }

    // 11. Các loại chi phí
    if (electricity && electricity !== 'all') {
      query.electricity = electricity
    }
    if (water && water !== 'all') {
      query.water = water
    }
    if (internet && internet !== 'all') {
      query.internet = internet
    }

    // 12. Trạng thái kiểm duyệt
    if (isVerified === true) {
      query.isVerified = true
    }

    // 13. Có Media (gallery hoặc images360 hoặc vrUrl)
    if (hasMedia === true) {
      orGroups.push([
        { 'gallery.0': { $exists: true } },
        { 'images360.0': { $exists: true } },
        { vrUrl: { $ne: '' } },
      ])
    }

    // 13b. Chỉ căn còn trống: khớp với mapRentalAvailability (status available,
    // chưa có hợp đồng, chưa có người giữ chỗ, chưa đặt cọc)
    if (onlyAvailable === true) {
      query.status = 'available'
      query['rentalReservation.contractId'] = { $in: [null, ''] }
      query['rentalReservation.applicationId'] = { $in: [null, ''] }
      query['rentalReservation.mode'] = { $ne: 'deposit-paid' }
    }

    // 14. Tiện ích (Phải chứa tất cả các tiện ích được chọn)
    if (amenities && amenities.trim() !== '') {
      const amenitiesList = amenities
        .split(',')
        .map(a => a.trim())
        .filter(Boolean)
      if (amenitiesList.length > 0) {
        query.amenities = { $all: amenitiesList }
      }
    }

    const firstGroup = orGroups[0]
    if (orGroups.length === 1 && firstGroup) {
      query.$or = firstGroup
    } else if (orGroups.length >= 2) {
      query.$and = orGroups.map(group => ({ $or: group }))
    }
  }

  // Mặc định hiển thị bài đăng đã duyệt cho public (gồm cả căn đang trống và căn đang cho thuê)
  if (!query.status && !query.landlordId) {
    query.status = { $in: ['available', 'rented'] }
  }

  return query
}
