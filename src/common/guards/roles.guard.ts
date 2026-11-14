import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { ROLES_KEY } from '../decorators/roles.decorator'
import { IS_PUBLIC_KEY } from '../decorators/public.decorator'
import { UserPayload } from '../../modules/auth/interfaces/auth.interface'

/**
 * RolesGuard — kiểm tra user có ít nhất 1 role trong danh sách yêu cầu.
 *
 * Sử dụng:
 *   @UseGuards(JwtAuthGuard, RolesGuard)
 *   @Roles('lender', 'admin')
 *   @Controller('invest')
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    // Lấy roles yêu cầu từ metadata (set bởi @Roles decorator)
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()]
    )

    // Nếu không có @Roles() → cho phép tất cả
    if (!requiredRoles || requiredRoles.length === 0) {
      return true
    }

    const request = context.switchToHttp().getRequest<{ user?: UserPayload }>()
    const user = request.user

    if (!user) {
      // Route @Public() (vd. khách đặt lịch xem không đăng nhập) không có người dùng để áp vai trò.
      const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(
        IS_PUBLIC_KEY,
        [context.getHandler(), context.getClass()]
      )
      if (isPublic) return true
      throw new ForbiddenException('Bạn cần đăng nhập')
    }

    const userRoles: string[] = (user.roles || []).map(r => r.toLowerCase())
    // Tài khoản nội bộ (staff/admin) qua cổng của route tenant/landlord; quyền sở hữu theo id
    // của từng bản ghi vẫn do service kiểm tra.
    const isOperator =
      userRoles.includes('staff') || userRoles.includes('admin')
    const hasRole =
      userRoles.includes('admin') ||
      requiredRoles.some(role => {
        const required = role.toLowerCase()
        if (userRoles.includes(required)) return true
        return isOperator && (required === 'tenant' || required === 'landlord')
      })

    if (!hasRole) {
      throw new ForbiddenException(
        `Chức năng này chỉ dành cho: ${requiredRoles.join(', ')}`
      )
    }

    return true
  }
}
