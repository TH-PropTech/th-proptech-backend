import {
  MANAGED_ROLES,
  type ManagedRole,
  type RequiredPermission,
} from '../rbac.constants'

const isManaged = (role: string): role is ManagedRole =>
  (MANAGED_ROLES as readonly string[]).includes(role)

/**
 * Đối tượng sử dụng của một route: `@Roles` của route, rồi `@Roles` của controller, rồi `audience`
 * khai báo trong `@RequirePermission`. Dùng chung cho việc dựng ma trận và cho việc kiểm tra quyền, để
 * công tắc admin bật/tắt trong ma trận có hiệu lực đúng với route sinh ra nó.
 *
 * Trả về `undefined` khi route không khai báo gì (tức mọi vai trò quản lý được), và mảng đã lọc theo
 * vai trò quản lý được khi có khai báo (có thể rỗng, vd. route chỉ dành cho admin).
 */
export function resolveRouteAudience(
  handlerRoles: readonly string[] | undefined,
  classRoles: readonly string[] | undefined,
  required: Pick<RequiredPermission, 'audience'>
): ManagedRole[] | undefined {
  const declared = handlerRoles ?? classRoles ?? required.audience
  if (!declared) return undefined
  return declared.map(role => role.toLowerCase()).filter(isManaged)
}
