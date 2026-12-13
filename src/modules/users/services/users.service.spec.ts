/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { ObjectId } from 'mongodb'
import { NotFoundException, BadRequestException } from '@nestjs/common'
import { UsersService } from './users.service'
import { User } from '../schemas/user.schema'
import { AuthSession } from '../../auth/schemas/auth-session.schema'

describe('UsersService', () => {
  let service: UsersService
  let mockUserRepo: {
    findOne: jest.Mock
    update: jest.Mock
    create: jest.Mock
    save: jest.Mock
    find: jest.Mock
  }
  let mockSessionsService: {
    findActiveSessionsByUserId: jest.Mock
    revokeSession: jest.Mock
  }

  beforeEach(() => {
    mockUserRepo = {
      findOne: jest.fn(),
      update: jest
        .fn()
        .mockResolvedValue({ matchedCount: 1, modifiedCount: 1 }),
      create: jest
        .fn()
        .mockImplementation((data: Record<string, unknown>) => ({ ...data })),
      save: jest
        .fn()
        .mockImplementation((data: Record<string, unknown>) =>
          Promise.resolve({ _id: new ObjectId(), ...data })
        ),
      find: jest.fn().mockResolvedValue([]),
    }
    mockSessionsService = {
      findActiveSessionsByUserId: jest.fn(),
      revokeSession: jest.fn(),
    }
    service = new UsersService(
      mockUserRepo as never,
      mockSessionsService as never
    )
  })

  describe('getMe', () => {
    it('returns user profile without sensitive fields and with default notification preferences', async () => {
      const user: Partial<User> = {
        _id: new ObjectId(),
        fullName: 'Nguyễn Văn A',
        email: 'vana@example.com',
        phone: '0912345678',
        passwordHash: 'hash-password',
        pin: { hash: 'pin-hash', setAt: new Date() },
        twoFactor: { enabled: true, secret: 'secret', enabledAt: new Date() },
        smartOTP: {
          enabled: true,
          maxDevices: 2,
          registeredDevices: 1,
          otpAttempts: 0,
          devices: [
            {
              deviceId: 'd1',
              deviceName: 'iPhone',
              publicKey: 'PK',
              status: 'ACTIVE',
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          ],
        },
      }
      mockUserRepo.findOne.mockResolvedValue(user)

      const result = await service.getMe(user._id!.toString())

      expect(result).not.toHaveProperty('passwordHash')
      expect(result).not.toHaveProperty('pin.hash')
      expect(result).not.toHaveProperty('twoFactor.secret')
      expect(result.smartOTP).toEqual({
        enabled: true,
        maxDevices: 2,
        registeredDevices: 1,
        otpAttempts: 0,
      })
      expect(result.notificationPreferences).toEqual({
        email: true,
        push: true,
      })
      expect(result.hasPin).toBe(true)
      expect(result.twoFactorEnabled).toBe(true)
    })

    it('throws NotFoundException when user does not exist', async () => {
      mockUserRepo.findOne.mockResolvedValue(null)
      await expect(service.getMe(new ObjectId().toString())).rejects.toThrow(
        NotFoundException
      )
    })

    it('throws NotFoundException when userId is not a valid ObjectId', async () => {
      await expect(service.getMe('invalid-id')).rejects.toThrow(
        NotFoundException
      )
    })
  })

  describe('updateProfile', () => {
    it('updates fullName and valid phone', async () => {
      const userId = new ObjectId()
      const existingUser: Partial<User> = {
        _id: userId,
        fullName: 'Old Name',
        phone: '0901111111',
      }
      mockUserRepo.findOne
        .mockResolvedValueOnce(existingUser) // check user exists
        .mockResolvedValueOnce(null) // check duplicate phone
        .mockResolvedValueOnce({
          ...existingUser,
          fullName: 'New Name',
          phone: '0902222222',
        }) // getMe reload

      const result = await service.updateProfile(userId.toString(), {
        fullName: 'New Name',
        phone: '0902222222',
      })

      expect(mockUserRepo.update).toHaveBeenCalledWith(
        userId,
        expect.objectContaining({
          fullName: 'New Name',
          phone: '0902222222',
        })
      )
      expect(result.fullName).toBe('New Name')
    })

    it('throws BadRequestException when phone is already used by another user', async () => {
      const userId = new ObjectId()
      const otherUserId = new ObjectId()
      mockUserRepo.findOne
        .mockResolvedValueOnce({ _id: userId, phone: '0901111111' })
        .mockResolvedValueOnce({ _id: otherUserId, phone: '0909999999' })

      await expect(
        service.updateProfile(userId.toString(), { phone: '0909999999' })
      ).rejects.toThrow(BadRequestException)
    })

    it('duplicate phone error carries errors[].field = phone', async () => {
      const userId = new ObjectId()
      mockUserRepo.findOne
        .mockResolvedValueOnce({ _id: userId, phone: '0901111111' })
        .mockResolvedValueOnce({ _id: new ObjectId(), phone: '0909999999' })

      const err = await service
        .updateProfile(userId.toString(), { phone: '0909999999' })
        .catch((e: BadRequestException) => e)

      expect((err as BadRequestException).getResponse()).toMatchObject({
        errors: [
          {
            field: 'phone',
            message: 'Số điện thoại đã được sử dụng bởi tài khoản khác',
          },
        ],
      })
    })

    it('throws NotFoundException when user does not exist', async () => {
      mockUserRepo.findOne.mockResolvedValueOnce(null)
      await expect(
        service.updateProfile(new ObjectId().toString(), { fullName: 'Abc' })
      ).rejects.toThrow('Tài khoản không tồn tại')
    })
  })

  describe('notification preferences', () => {
    it('getNotificationPreferences returns saved preferences or defaults', async () => {
      const userId = new ObjectId()
      mockUserRepo.findOne.mockResolvedValueOnce({
        _id: userId,
        notificationPreferences: { email: false, push: true },
      })

      const prefs = await service.getNotificationPreferences(userId.toString())
      expect(prefs).toEqual({ email: false, push: true })
    })

    it('updateNotificationPreferences updates preferences', async () => {
      const userId = new ObjectId()
      mockUserRepo.findOne.mockResolvedValueOnce({ _id: userId })

      const updated = await service.updateNotificationPreferences(
        userId.toString(),
        { email: false, push: false }
      )

      expect(mockUserRepo.update).toHaveBeenCalledWith(
        userId,
        expect.objectContaining({
          notificationPreferences: { email: false, push: false },
        })
      )
      expect(updated).toEqual({ email: false, push: false })
    })
  })

  describe('rental needs [uc_search_apartment]', () => {
    const input = {
      monthlyBudget: 5000000,
      city: 'Thành phố Hà Nội',
      ward: '',
      bedrooms: 1,
      needsGym: false,
      needsParking: true,
    }

    it('getRentalNeeds returns null when never saved', async () => {
      const userId = new ObjectId()
      mockUserRepo.findOne.mockResolvedValueOnce({ _id: userId })
      await expect(
        service.getRentalNeeds(userId.toString())
      ).resolves.toBeNull()
    })

    it('getRentalNeeds returns saved needs with ISO updatedAt', async () => {
      const userId = new ObjectId()
      const updatedAt = new Date('2026-12-13T08:00:00.000Z')
      mockUserRepo.findOne.mockResolvedValueOnce({
        _id: userId,
        rentalNeeds: { ...input, updatedAt },
      })
      await expect(service.getRentalNeeds(userId.toString())).resolves.toEqual({
        ...input,
        updatedAt: '2026-12-13T08:00:00.000Z',
      })
    })

    it('updateRentalNeeds replaces the whole object and only that column', async () => {
      const userId = new ObjectId()
      mockUserRepo.findOne.mockResolvedValueOnce({
        _id: userId,
        preferences: { fontSize: 'large' },
        rentalNeeds: {
          ...input,
          ward: 'Phường Bến Nghé',
          needsGym: true,
          updatedAt: new Date('2026-01-01'),
        },
      })

      const saved = await service.updateRentalNeeds(userId.toString(), input)

      expect(saved).toMatchObject({ ...input })
      const [, patch] = mockUserRepo.update.mock.calls[0] as [
        ObjectId,
        Record<string, unknown>,
      ]
      expect(Object.keys(patch).sort()).toEqual(['rentalNeeds', 'updatedAt'])
      expect(patch.rentalNeeds).toEqual({
        ...input,
        updatedAt: expect.any(Date),
      })
    })

    it('throws NotFound for an invalid user id', async () => {
      await expect(service.getRentalNeeds('not-an-id')).rejects.toBeInstanceOf(
        NotFoundException
      )
    })
  })

  describe('sessions management', () => {
    it('getUserSessions masks IP and sets isCurrent for active session', async () => {
      const userId = new ObjectId()
      const currentSessionId = new ObjectId()
      const otherSessionId = new ObjectId()

      const sessions: AuthSession[] = [
        {
          _id: currentSessionId,
          userId,
          refreshTokenHash: 'hash1',
          userAgent: 'Chrome',
          deviceLabel: 'Chrome trên Windows',
          ip: '113.161.45.102',
          lastActiveAt: new Date(),
          createdAt: new Date(),
          revokedAt: null,
          expiresAt: new Date(),
        },
        {
          _id: otherSessionId,
          userId,
          refreshTokenHash: 'hash2',
          userAgent: 'Safari',
          deviceLabel: 'Safari trên iOS',
          ip: '14.162.210.55',
          lastActiveAt: new Date(Date.now() - 3600000),
          createdAt: new Date(),
          revokedAt: null,
          expiresAt: new Date(),
        },
      ]

      mockSessionsService.findActiveSessionsByUserId.mockResolvedValue(sessions)

      const result = await service.getUserSessions(
        userId.toString(),
        currentSessionId.toString()
      )

      expect(result.items).toHaveLength(2)
      expect(result.items[0]).toEqual({
        id: currentSessionId.toString(),
        deviceLabel: 'Chrome trên Windows',
        ipMasked: '113.161.45.*',
        lastActiveAt: expect.any(Date),
        isCurrent: true,
      })
      expect(result.items[1]?.isCurrent).toBe(false)
      expect(result.items[1]?.ipMasked).toBe('14.162.210.*')
    })

    it('revokeSession throws BadRequestException (400) if attempting to revoke current session', async () => {
      const currentSessionId = new ObjectId().toString()
      await expect(
        service.revokeSession(
          new ObjectId().toString(),
          currentSessionId,
          currentSessionId
        )
      ).rejects.toThrow(BadRequestException)
    })

    it('revokeSession throws NotFoundException (404) if session does not exist or belongs to another user', async () => {
      mockSessionsService.revokeSession.mockResolvedValue(false)
      await expect(
        service.revokeSession(
          new ObjectId().toString(),
          new ObjectId().toString()
        )
      ).rejects.toThrow(NotFoundException)
    })

    it('revokeSession revokes session when valid and not current', async () => {
      mockSessionsService.revokeSession.mockResolvedValue(true)
      await expect(
        service.revokeSession(
          new ObjectId().toString(),
          new ObjectId().toString(),
          'other-session-id'
        )
      ).resolves.toBeUndefined()
    })
  })

  describe('createStaffUser [uc_manage_users]', () => {
    it('creates a new staff user successfully', async () => {
      mockUserRepo.findOne.mockResolvedValue(null)

      const result = await service.createStaffUser({
        fullName: 'Nhân Viên Mới',
        email: 'staff1@thproptech.vn',
        phone: '0901234567',
        password: 'Password123',
      })

      expect(result).toHaveProperty('_id')
      expect(result.fullName).toBe('Nhân Viên Mới')
      expect(result.email).toBe('staff1@thproptech.vn')
      expect(result.phone).toBe('0901234567')
      expect(result.roles).toEqual(['staff'])
      expect(result.status).toBe('active')
      expect(result).not.toHaveProperty('passwordHash')
    })

    it('throws BadRequestException if email already exists', async () => {
      mockUserRepo.findOne.mockResolvedValueOnce({ _id: new ObjectId() })

      await expect(
        service.createStaffUser({
          fullName: 'Nhân Viên',
          email: 'dup@example.com',
          phone: '0901111111',
          password: 'Password123',
        })
      ).rejects.toThrow(BadRequestException)
    })

    it('throws BadRequestException if phone already exists', async () => {
      mockUserRepo.findOne
        .mockResolvedValueOnce(null) // email check
        .mockResolvedValueOnce({ _id: new ObjectId() }) // phone check

      await expect(
        service.createStaffUser({
          fullName: 'Nhân Viên',
          email: 'new@example.com',
          phone: '0902222222',
          password: 'Password123',
        })
      ).rejects.toThrow(BadRequestException)
    })
  })

  describe('updateUserStatus [uc_manage_users]', () => {
    it('updates user status to suspended successfully', async () => {
      const targetId = new ObjectId()
      const adminId = new ObjectId().toString()
      mockUserRepo.findOne.mockResolvedValue({
        _id: targetId,
        status: 'active',
      })

      const result = await service.updateUserStatus(
        targetId.toString(),
        adminId,
        'suspended' as never
      )

      expect(result).toEqual({
        success: true,
        userId: targetId.toString(),
        status: 'suspended',
      })
      expect(mockUserRepo.update).toHaveBeenCalledWith(
        targetId,
        expect.objectContaining({ status: 'suspended' })
      )
    })

    it('throws BadRequestException if admin attempts to update own status', async () => {
      const adminId = new ObjectId().toString()
      await expect(
        service.updateUserStatus(adminId, adminId, 'suspended' as never)
      ).rejects.toThrow(BadRequestException)
    })

    it('throws NotFoundException if target user does not exist', async () => {
      mockUserRepo.findOne.mockResolvedValue(null)
      await expect(
        service.updateUserStatus(
          new ObjectId().toString(),
          new ObjectId().toString(),
          'suspended' as never
        )
      ).rejects.toThrow(NotFoundException)
    })
  })

  describe('getUsers [uc_manage_users]', () => {
    const mockUsers = [
      {
        _id: new ObjectId(),
        fullName: 'Nguyễn Văn A',
        email: 'a@example.com',
        phone: '0911111111',
        roles: ['tenant', 'landlord'],
        status: 'active',
        createdAt: new Date('2026-01-01'),
      },
      {
        _id: new ObjectId(),
        fullName: 'Trần Thị B',
        email: 'b@example.com',
        phone: '0922222222',
        roles: ['staff'],
        status: 'suspended',
        createdAt: new Date('2026-01-02'),
      },
    ]

    it('returns all users without query', async () => {
      mockUserRepo.find.mockResolvedValue(mockUsers)
      const result = await service.getUsers()
      expect(Array.isArray(result)).toBe(true)
      expect(result).toHaveLength(2)
    })

    it('filters users by search and paginates result', async () => {
      mockUserRepo.find.mockResolvedValue(mockUsers)
      const result = (await service.getUsers({
        search: 'Trần',
        page: 1,
        limit: 10,
      })) as { items: unknown[]; total: number }

      expect(result.items).toHaveLength(1)
      expect(result.total).toBe(1)
    })

    it('filters users by role and status', async () => {
      mockUserRepo.find.mockResolvedValue(mockUsers)
      const result = (await service.getUsers({
        role: 'staff',
        status: 'suspended',
        page: 1,
        limit: 10,
      })) as { items: unknown[]; total: number }

      expect(result.items).toHaveLength(1)
      expect(result.total).toBe(1)
    })
  })
})
