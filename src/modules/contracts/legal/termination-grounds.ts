import {
  HOUSING_LAW_2023_ART_171_2_B,
  HOUSING_LAW_2023_ART_172_2_B,
  HOUSING_LAW_2023_ART_172_2_C,
  HOUSING_LAW_2023_ART_172_2_D,
  HOUSING_LAW_2023_ART_172_2_DD,
  HOUSING_LAW_2023_ART_172_2_E,
  HOUSING_LAW_2023_ART_172_3_A,
  HOUSING_LAW_2023_ART_172_3_B,
  HOUSING_LAW_2023_ART_172_3_C,
  CIVIL_CODE_2015_NO_STATED_GROUND_BASIS,
} from './utils/legal-citations'

export type TerminationPartyRole = 'tenant' | 'landlord'

export type TerminationGroundCode =
  | 'MUTUAL'
  | 'LNO_172_2_B'
  | 'LNO_172_2_C'
  | 'LNO_172_2_D'
  | 'LNO_172_2_DD'
  | 'LNO_172_2_E'
  | 'LNO_172_3_A'
  | 'LNO_172_3_B'
  | 'LNO_172_3_C'
  | 'NO_STATED_GROUND'

export interface TerminationGround {
  code: TerminationGroundCode
  citation: string
  description: string
  roles: readonly TerminationPartyRole[]
  modes: readonly ('agreement' | 'unilateral')[]
}

export const TERMINATION_GROUNDS: readonly TerminationGround[] = [
  {
    code: 'MUTUAL',
    citation: HOUSING_LAW_2023_ART_171_2_B,
    description: 'Hai bên thỏa thuận chấm dứt hợp đồng',
    roles: ['tenant', 'landlord'],
    modes: ['agreement'],
  },
  // Chủ nhà - Điều 172 khoản 2
  {
    code: 'LNO_172_2_B',
    citation: HOUSING_LAW_2023_ART_172_2_B,
    description:
      'Bên thuê không trả đủ tiền thuê nhà ở theo thỏa thuận từ 03 tháng trở lên mà không có lý do chính đáng',
    roles: ['landlord'],
    modes: ['unilateral'],
  },
  {
    code: 'LNO_172_2_C',
    citation: HOUSING_LAW_2023_ART_172_2_C,
    description:
      'Bên thuê sử dụng nhà ở không đúng mục đích đã thỏa thuận trong hợp đồng',
    roles: ['landlord'],
    modes: ['unilateral'],
  },
  {
    code: 'LNO_172_2_D',
    citation: HOUSING_LAW_2023_ART_172_2_D,
    description:
      'Bên thuê tự ý đục phá, cơi nới, cải tạo, phá dỡ nhà ở đang thuê',
    roles: ['landlord'],
    modes: ['unilateral'],
  },
  {
    code: 'LNO_172_2_DD',
    citation: HOUSING_LAW_2023_ART_172_2_DD,
    description:
      'Bên thuê chuyển đổi, cho mượn, cho thuê lại nhà ở đang thuê mà không có sự đồng ý của bên cho thuê',
    roles: ['landlord'],
    modes: ['unilateral'],
  },
  {
    code: 'LNO_172_2_E',
    citation: HOUSING_LAW_2023_ART_172_2_E,
    description:
      'Bên thuê làm mất trật tự, vệ sinh môi trường, vi phạm nội quy quản lý sử dụng nhà chung cư đã bị lập biên bản đến lần thứ ba mà không khắc phục',
    roles: ['landlord'],
    modes: ['unilateral'],
  },
  // Khách thuê - Điều 172 khoản 3
  {
    code: 'LNO_172_3_A',
    citation: HOUSING_LAW_2023_ART_172_3_A,
    description: 'Bên cho thuê không sửa chữa nhà ở khi có hư hỏng nặng',
    roles: ['tenant'],
    modes: ['unilateral'],
  },
  {
    code: 'LNO_172_3_B',
    citation: HOUSING_LAW_2023_ART_172_3_B,
    description:
      'Bên cho thuê tăng giá thuê nhà ở bất hợp lý hoặc tăng giá thuê mà không thông báo trước theo thỏa thuận trong hợp đồng',
    roles: ['tenant'],
    modes: ['unilateral'],
  },
  {
    code: 'LNO_172_3_C',
    citation: HOUSING_LAW_2023_ART_172_3_C,
    description:
      'Khi quyền sử dụng nhà ở bị hạn chế do lợi ích của người thứ ba',
    roles: ['tenant'],
    modes: ['unilateral'],
  },
  // Chỉ khách thuê - Không nêu căn cứ. Chủ nhà không có lựa chọn này: Điều 172 khoản 1
  // cấm bên cho thuê đơn phương chấm dứt trong thời hạn thuê ngoài các căn cứ khoản 2;
  // chủ nhà chưa có căn cứ thì đề nghị thỏa thuận chấm dứt (Điều 171 khoản 2 điểm b).
  {
    code: 'NO_STATED_GROUND',
    citation: CIVIL_CODE_2015_NO_STATED_GROUND_BASIS,
    description:
      'Không nêu căn cứ theo luật (áp dụng chế tài phạt cọc và bồi thường thiệt hại)',
    roles: ['tenant'],
    modes: ['unilateral'],
  },
]

export const TERMINATION_GROUNDS_MAP = new Map<
  TerminationGroundCode,
  TerminationGround
>(TERMINATION_GROUNDS.map(g => [g.code, g]))

/**
 * Lấy danh sách căn cứ cho một vai trò nhất định
 */
export function getTerminationGroundsForRole(
  role: TerminationPartyRole,
  mode?: 'agreement' | 'unilateral'
): Array<{
  code: TerminationGroundCode
  citation: string
  description: string
}> {
  return TERMINATION_GROUNDS.filter(g => {
    if (!g.roles.includes(role)) return false
    if (mode && !g.modes.includes(mode)) return false
    return true
  }).map(({ code, citation, description }) => ({ code, citation, description }))
}

/**
 * Kiểm tra mã căn cứ có hợp lệ với vai trò và phương thức không
 */
export function isGroundAllowedForRole(
  groundCode: string,
  role: TerminationPartyRole,
  mode: 'agreement' | 'unilateral'
): boolean {
  const ground = TERMINATION_GROUNDS_MAP.get(
    groundCode as TerminationGroundCode
  )
  if (!ground) return false
  return ground.roles.includes(role) && ground.modes.includes(mode)
}

/**
 * Lấy thông tin chi tiết căn cứ theo mã
 */
export function getTerminationGround(
  code: string
): TerminationGround | undefined {
  return TERMINATION_GROUNDS_MAP.get(code as TerminationGroundCode)
}
