import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { ObjectId, type UpdateResult } from 'mongodb'
import { MongoRepository } from 'typeorm'
import { User } from '../../users/schemas/user.schema'
import {
  CUSTOM_ROLE_NAME_PATTERN,
  RESERVED_ROLE_NAMES,
  type CreateRoleDto,
  type PermissionInputDto,
  type UpdateRoleDto,
} from '../dto/rbac.dto'
import { isAllowed, type PolicyEntry } from '../utils/permission-policy'
import type { PermissionSchema } from '../utils/permission-schema'
import {
  DEFAULT_ROLES,
  RBAC_ACTIONS,
  RBAC_SUBJECTS,
  MANAGED_ROLES,
  type DefaultRole,
  type ManagedRole,
  type PermissionAction,
  type PermissionSubject,
} from '../rbac.constants'
import { Role } from '../schemas/role.schema'
import {
  RolePermissionStore,
  uniqueByKey,
  type PermissionRow,
} from './role-permission.store'
import type { RolePermissionView, RoleView } from '../schemas/role.schema'

function toPermissionViews(
  roleId: string,
  list: readonly PermissionRow[]
): RolePermissionView[] {
  return list.map(p => ({
    _id: p._id,
    roleId,
    action: p.action,
    subject: p.subject,
    allowed: p.allowed,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  }))
}

/** Thời gian giữ bản chính sách các vai trò trong bộ nhớ (mỗi instance), để guard không đọc DB mỗi request. */
const POLICY_TTL_MS = 10_000

const managedRolesOf = (roleNames: readonly string[]): ManagedRole[] =>
  MANAGED_ROLES.filter(role =>
    roleNames.some(name => name.toLowerCase() === role)
  )

/** Vai trò có thao tác này trong bảng thao tác; không có vai nào thì `undefined` (xét mọi vai trò). */
function audienceOfCell(
  schema: PermissionSchema | undefined,
  action: PermissionAction,
  subject: PermissionSubject
): ManagedRole[] | undefined {
  if (!schema) return undefined
  const roles = MANAGED_ROLES.filter(role =>
    schema[role]?.some(
      row => row.subject === subject && row.actions.includes(action)
    )
  )
  return roles.length > 0 ? roles : undefined
}

const PERMISSION_ACTIONS: readonly PermissionAction[] = [
  'create',
  'read',
  'update',
  'delete',
  'approve',
]

/** Ảnh chụp chính sách trong bộ nhớ: quyền theo tên role và vai trò gốc của vai trò tùy chỉnh đang bật. */
interface PolicySnapshot {
  at: number
  byRole: Map<string, PolicyEntry[]>
  customBase: Map<string, ManagedRole>
  /** Tên role tùy chỉnh đang bật theo `_id` (giá trị `User.roleId`). */
  nameById: Map<string, string>
}

@Injectable()
export class RbacService implements OnModuleInit {
  private readonly logger = new Logger(RbacService.name)
  private policies: PolicySnapshot | null = null
  private readonly profiles = new Map<
    string,
    { profile: string | null; at: number }
  >()

  constructor(
    @InjectRepository(Role)
    private readonly roleRepository: MongoRepository<Role>,
    private readonly permissionStore: RolePermissionStore,
    @InjectRepository(User)
    private readonly userRepository: MongoRepository<User>
  ) {}

  /** Seed role mặc định; lỗi DB chỉ được ghi log, không làm app sập. */
  async onModuleInit(): Promise<void> {
    try {
      const created = await this.seedDefaults()
      if (created.length > 0) {
        this.logger.log(`Seeded default roles: ${created.join(', ')}`)
      }
    } catch (err) {
      this.logger.error(
        'Seed role mặc định thất bại (bỏ qua)',
        err instanceof Error ? err.stack : String(err)
      )
    }
  }

  /**
   * Idempotent: chỉ tạo role còn thiếu (theo name) cùng quyền mặc định của nó. Ghi quyền TRƯỚC rồi
   * mới ghi role: lỗi giữa chừng chỉ để lại quyền mồ côi vô hại, không để role mặc định có 0 quyền
   * (chính sách "không có mục nào khớp thì cho phép" sẽ nới quyền). Role đã tồn tại không bị ghi đè.
   * @returns tên các role vừa được tạo
   */
  async seedDefaults(
    defaults: DefaultRole[] = DEFAULT_ROLES
  ): Promise<string[]> {
    const created: string[] = []
    for (const def of defaults) {
      const existing = await this.roleRepository.findOne({
        where: { name: def.name },
      })
      if (existing) continue

      const _id = new ObjectId()
      await this.permissionStore.insert(_id.toString(), def.permissions)
      await this.roleRepository.save(
        this.roleRepository.create({
          _id,
          name: def.name,
          description: def.description,
          isActive: true,
          isSystem: true,
        })
      )
      created.push(def.name)
    }
    return created
  }

  getMetadata(): { actions: readonly string[]; subjects: readonly string[] } {
    return { actions: RBAC_ACTIONS, subjects: RBAC_SUBJECTS }
  }

  // ───────────── Role ─────────────

  listRoles(): Promise<RoleView[]> {
    return this.roleRepository.find({ order: { name: 'ASC' } })
  }

  getRole(id: string): Promise<RoleView> {
    return this.findRole(id)
  }

  async createRole(dto: CreateRoleDto): Promise<RoleView> {
    if (dto.baseRole) return this.createCustomRole(dto, dto.baseRole)
    await this.assertNameAvailable(dto.name)
    return this.roleRepository.save(
      this.roleRepository.create({
        name: dto.name,
        description: dto.description ?? '',
        isActive: true,
        isSystem: false,
      })
    )
  }

  async updateRole(id: string, dto: UpdateRoleDto): Promise<RoleView> {
    const role = await this.findRole(id)
    const set: Partial<
      Pick<Role, 'name' | 'description' | 'isActive' | 'label'>
    > = {}
    if (dto.name !== undefined && dto.name !== role.name) {
      if (role.isSystem) {
        throw new BadRequestException('Không thể đổi tên role mặc định')
      }
      if (role.baseRole) {
        // Mã vai trò tùy chỉnh là định danh hiển thị gắn với người dùng (roleId), nên cố định.
        throw new BadRequestException('Không thể đổi mã vai trò tùy chỉnh')
      }
      await this.assertNameAvailable(dto.name)
      role.name = dto.name
      set.name = dto.name
    }
    if (dto.description !== undefined) {
      role.description = dto.description
      set.description = dto.description
    }
    if (dto.label !== undefined) {
      role.label = dto.label
      set.label = dto.label
    }
    if (dto.isActive !== undefined) {
      role.isActive = dto.isActive
      set.isActive = dto.isActive
    }
    role.updatedAt = new Date()
    await this.roleRepository.updateOne(
      { _id: role._id },
      { $set: { ...set, updatedAt: role.updatedAt } }
    )
    this.invalidate()
    return role
  }

  /**
   * Xóa role trước, rồi mới xóa quyền của nó: lỗi giữa chừng chỉ để lại quyền mồ côi vô hại (id role
   * không dùng lại), không để role còn sống mà mất quyền.
   */
  async deleteRole(id: string): Promise<{ deleted: true }> {
    const role = await this.findRole(id)
    if (role.isSystem) {
      throw new BadRequestException('Không thể xóa role mặc định')
    }
    await this.roleRepository.delete(role._id)
    await this.permissionStore.deleteAll(role._id.toString())
    if (role.baseRole) {
      // Người dùng đang gán vai trò này trở về quyền của vai trò gốc.
      await this.userRepository.updateMany(
        { roleId: role._id.toString() },
        { $set: { roleId: null } }
      )
    }
    this.invalidate()
    return { deleted: true }
  }

  // ───────────── Permission ─────────────

  async getPermissions(roleId: string): Promise<RolePermissionView[]> {
    const role = await this.findRole(roleId)
    const key = role._id.toString()
    return toPermissionViews(key, await this.permissionStore.of(key))
  }

  /**
   * Thay toàn bộ quyền của role bằng danh sách mới (đã loại trùng action+subject): ghi quyền mới
   * (upsert theo khóa duy nhất, giữ `_id` và `createdAt` của quyền còn lại) rồi mới gỡ quyền thừa. Nhờ
   * thứ tự này trạng thái trung gian luôn là hợp của danh sách cũ và mới, và chạy được khi MongoDB
   * không có transaction; gọi lại cùng yêu cầu sẽ đưa role về đúng danh sách mới.
   */
  async setPermissions(
    roleId: string,
    permissions: PermissionInputDto[]
  ): Promise<RolePermissionView[]> {
    const role = await this.findRole(roleId)
    this.assertValidPermissions(permissions)
    const key = role._id.toString()
    const next = [...uniqueByKey(permissions).values()]

    await this.permissionStore.upsert(key, next)
    await this.permissionStore.pruneExcept(key, next)
    // Gỡ mảng quyền nhúng cũ (nếu còn): để danh sách rỗng không bị "hồi sinh" từ dữ liệu cũ.
    await this.roleRepository.updateOne(
      { _id: role._id },
      { $unset: { permissions: '' } }
    )
    this.invalidate()
    return toPermissionViews(key, await this.permissionStore.of(key))
  }

  // ───────────── Hiệu lực quyền theo vai trò ─────────────

  /**
   * Người dùng có các vai trò `roleNames` có được `action` trên `subject` không.
   *
   * - Người dùng được gán vai trò tùy chỉnh (`userId` có `roleId`) thì dùng bảng quyền
   *   của vai trò đó, miễn là vai trò gốc của nó khớp với một vai trò của người dùng.
   * - Ngược lại: được nếu BẤT KỲ vai trò quản lý được (khách thuê, chủ nhà, nhân viên) của họ cho phép.
   * - Không có vai trò nào trong số đó thì không bị ma trận chi phối.
   *
   * Admin do `PermissionsGuard` cho qua trước.
   */
  async roleCan(
    roleNames: readonly string[],
    action: PermissionAction,
    subject: PermissionSubject,
    userId?: string,
    audience?: readonly ManagedRole[]
  ): Promise<boolean> {
    const managed = managedRolesOf(roleNames)
    if (managed.length === 0) return true
    // Chỉ xét vai trò thuộc đối tượng sử dụng của route; phần giao rỗng (vd. nhân viên gọi route
    // của chủ nhà) thì xét mọi vai trò quản lý được của người gọi.
    const scoped = audience ? managed.filter(r => audience.includes(r)) : []
    const scope = scoped.length > 0 ? scoped : managed
    const { byRole, customBase, nameById } = await this.loadPolicies()
    const roleId = userId ? await this.profileOf(userId) : null
    const profile = roleId ? nameById.get(roleId) : undefined
    const base = profile ? customBase.get(profile) : undefined
    return scope.some(role => {
      // Vai trò tùy chỉnh chỉ thay bảng của đúng vai trò gốc; các vai khác giữ bảng riêng.
      const table =
        profile && base === role ? byRole.get(profile) : byRole.get(role)
      return isAllowed(table ?? [], action, subject)
    })
  }

  /**
   * Bảng quyền hiệu lực của người gọi dạng `'read:Kyc': true`, cho giao diện ẩn nút. Admin luôn đủ
   * quyền. Đây chỉ để hiển thị: việc chặn thật nằm ở `PermissionsGuard`.
   */
  async effectivePermissions(
    roleNames: readonly string[],
    isAdmin: boolean,
    userId?: string,
    schema?: PermissionSchema
  ): Promise<Record<string, boolean>> {
    const out: Record<string, boolean> = {}
    for (const subject of RBAC_SUBJECTS) {
      if (subject === 'all') continue
      for (const action of PERMISSION_ACTIONS) {
        out[`${action}:${subject}`] =
          isAdmin ||
          (await this.roleCan(
            roleNames,
            action,
            subject,
            userId,
            audienceOfCell(schema, action, subject)
          ))
      }
    }
    return out
  }

  // ───────────── Vai trò tùy chỉnh ─────────────

  /**
   * Tạo vai trò tùy chỉnh dựa trên `baseRole`: sao chép quyền hiện tại của vai trò gốc làm điểm
   * xuất phát, sau đó chỉnh độc lập. Ghi quyền trước, role sau (như `seedDefaults`).
   */
  private async createCustomRole(
    dto: CreateRoleDto,
    baseRole: ManagedRole
  ): Promise<RoleView> {
    if (
      !CUSTOM_ROLE_NAME_PATTERN.test(dto.name) ||
      (RESERVED_ROLE_NAMES as readonly string[]).includes(dto.name)
    ) {
      throw new BadRequestException(
        'Mã vai trò gồm 3 đến 40 ký tự: chữ thường, số, gạch ngang hoặc gạch dưới, bắt đầu bằng chữ, và không trùng mã hệ thống'
      )
    }
    await this.assertNameAvailable(dto.name)
    const base = await this.roleRepository.findOne({
      where: { name: baseRole },
    })
    const basePermissions = base
      ? await this.permissionStore.of(base._id.toString())
      : []
    const _id = new ObjectId()
    await this.permissionStore.insert(_id.toString(), basePermissions)
    const saved = await this.roleRepository.save(
      this.roleRepository.create({
        _id,
        name: dto.name,
        label: dto.label ?? dto.name,
        description: dto.description ?? '',
        isActive: true,
        isSystem: false,
        baseRole,
      })
    )
    this.invalidate()
    return saved
  }

  /**
   * Đặt đúng danh sách người dùng của một vai trò tùy chỉnh: người trong danh sách được gán, người
   * đang gán mà không còn trong danh sách trở về quyền của vai trò gốc. Mỗi người chỉ có một vai
   * trò tùy chỉnh (gán sang vai trò này thì thay vai trò cũ) và phải có đúng vai trò gốc.
   */
  async setRoleUsers(
    roleId: string,
    userIds: readonly string[]
  ): Promise<{ assigned: number; removed: number }> {
    const role = await this.findRole(roleId)
    if (!role.baseRole) {
      throw new BadRequestException('Chỉ gán người dùng cho vai trò tùy chỉnh')
    }
    if (!role.isActive) {
      throw new BadRequestException(
        'Vai trò đang tắt, hãy bật lại trước khi gán'
      )
    }
    const ids = [...new Set(userIds)]
    if (ids.some(id => !ObjectId.isValid(id))) {
      throw new BadRequestException('Mã người dùng không hợp lệ')
    }
    const objectIds = ids.map(id => new ObjectId(id))
    if (objectIds.length > 0) {
      const eligible = await this.userRepository.countBy({
        _id: { $in: objectIds },
        roles: role.baseRole as never,
      })
      if (eligible !== objectIds.length) {
        throw new BadRequestException(
          `Chỉ gán được người dùng có vai trò gốc "${role.baseRole}"`
        )
      }
    }
    const removed = (await this.userRepository.updateMany(
      { roleId: role._id.toString(), _id: { $nin: objectIds } },
      { $set: { roleId: null } }
    )) as UpdateResult
    const assigned =
      objectIds.length > 0
        ? ((await this.userRepository.updateMany(
            { _id: { $in: objectIds } },
            { $set: { roleId: role._id.toString() } }
          )) as UpdateResult)
        : null
    this.profiles.clear()
    return {
      assigned: assigned?.modifiedCount ?? 0,
      removed: removed.modifiedCount ?? 0,
    }
  }

  /** Vai trò tùy chỉnh đang gán cho người dùng (null nếu không có). */
  private async profileOf(userId: string): Promise<string | null> {
    const cached = this.profiles.get(userId)
    if (cached && Date.now() - cached.at < POLICY_TTL_MS) return cached.profile
    if (!ObjectId.isValid(userId)) return null
    try {
      const rows = (await this.userRepository
        .aggregate([
          { $match: { _id: new ObjectId(userId) } },
          { $project: { roleId: 1 } },
        ])
        .toArray()) as Array<{ roleId?: string | null }>
      const profile = rows[0]?.roleId ?? null
      this.profiles.set(userId, { profile, at: Date.now() })
      return profile
    } catch (error) {
      this.logger.warn(
        `Failed to load permission profile: ${error instanceof Error ? error.message : 'unknown'}`
      )
      return cached?.profile ?? null
    }
  }

  /** Bỏ bản chính sách trong bộ nhớ để lần kiểm tra sau đọc lại DB. */
  private invalidate(): void {
    this.policies = null
    this.profiles.clear()
  }

  /** Lỗi đọc DB thì dùng bản cũ (nếu có), nếu không thì không có mục nào tức cho phép như mặc định. */
  private async loadPolicies(): Promise<PolicySnapshot> {
    const cached = this.policies
    if (cached && Date.now() - cached.at < POLICY_TTL_MS) return cached
    try {
      const roles = await this.roleRepository.find()
      const customBase = new Map<string, ManagedRole>()
      const nameById = new Map<string, string>()
      const relevant = roles.filter(role => {
        const custom =
          role.baseRole && role.isActive !== false
            ? MANAGED_ROLES.find(r => r === role.baseRole)
            : undefined
        if (custom) {
          customBase.set(role.name, custom)
          nameById.set(role._id.toString(), role.name)
        }
        return (
          custom || (MANAGED_ROLES as readonly string[]).includes(role.name)
        )
      })
      const rows = await this.permissionStore.byRoles(
        relevant.map(role => role._id.toString())
      )
      const byRole = new Map<string, PolicyEntry[]>(
        relevant.map(role => [
          role.name,
          (rows.get(role._id.toString()) ?? []).map(p => ({
            action: p.action,
            subject: p.subject,
            allowed: p.allowed,
          })),
        ])
      )
      const snapshot: PolicySnapshot = {
        at: Date.now(),
        byRole,
        customBase,
        nameById,
      }
      this.policies = snapshot
      return snapshot
    } catch (error) {
      this.logger.warn(
        `Failed to load role permissions: ${error instanceof Error ? error.message : 'unknown'}`
      )
      return (
        cached ?? {
          at: 0,
          byRole: new Map(),
          customBase: new Map(),
          nameById: new Map(),
        }
      )
    }
  }

  // ───────────── helpers: quyền ─────────────

  private assertValidPermissions(permissions: PermissionInputDto[]): void {
    for (const p of permissions) {
      if (!(RBAC_ACTIONS as readonly string[]).includes(p.action)) {
        throw new BadRequestException(`Action "${p.action}" không hợp lệ`)
      }
      if (!(RBAC_SUBJECTS as readonly string[]).includes(p.subject)) {
        throw new BadRequestException(`Subject "${p.subject}" không hợp lệ`)
      }
    }
  }

  // ───────────── helpers ─────────────

  private async findRole(id: string): Promise<Role> {
    if (!ObjectId.isValid(id)) {
      throw new NotFoundException('Role không tồn tại')
    }
    const role = await this.roleRepository.findOne({
      where: { _id: new ObjectId(id) },
    })
    if (!role) throw new NotFoundException('Role không tồn tại')
    return role
  }

  private async assertNameAvailable(name: string): Promise<void> {
    // Mongo: `countBy` nhận filter thô; `count({ where })` sẽ lọc theo trường `where` và trả 0.
    if ((await this.roleRepository.countBy({ name })) > 0) {
      throw new ConflictException(`Role "${name}" đã tồn tại`)
    }
  }
}
