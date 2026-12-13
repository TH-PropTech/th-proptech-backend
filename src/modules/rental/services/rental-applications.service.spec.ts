import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common'
import type { ConfigService } from '@nestjs/config'
import { ObjectId } from 'mongodb'
import type { Repository } from 'typeorm'
import type { ApartmentsService } from '../../properties/services/apartments.service'
import type { NotificationsService } from '../../notifications/services/notifications.service'
import type { LegalTermsService } from '../../legal/services/legal-terms.service'
import type { RentalFlowConfigResolver } from './rental-flow-config-resolver.service'
import type { CreateRentalApplicationDto } from '../dto/create-rental-application.dto'
import type { RentalApplication } from '../schemas/rental-application.schema'
import { RentalApplicationsService } from './rental-applications.service'
import {
  DEFAULT_RENTAL_EXECUTION_POLICY_INPUTS,
  computeRentalExecutionPolicyHash,
  getDefaultRentalExecutionPolicyRef,
} from '../utils/rental-execution-policy.util'
import { RentalTransactionEventService } from './rental-transaction-event.service'
import type { RentalTransactionEvent } from '../schemas/rental-transaction-event.schema'

function createInMemoryTransactionEventService(): {
  service: RentalTransactionEventService
  events: RentalTransactionEvent[]
} {
  const events: RentalTransactionEvent[] = []
  const repository = {
    findOne: jest.fn(({ where }: { where: { transitionKey: string } }) =>
      Promise.resolve(
        events.find(event => event.transitionKey === where.transitionKey) ??
          null
      )
    ),
    create: jest.fn(
      (input: Partial<RentalTransactionEvent>) =>
        ({ ...input }) as RentalTransactionEvent
    ),
    save: jest.fn((event: RentalTransactionEvent) => {
      events.push(event)
      return Promise.resolve(event)
    }),
  }
  return {
    service: new RentalTransactionEventService(repository as never),
    events,
  }
}

function application(
  overrides: Partial<RentalApplication> = {}
): RentalApplication {
  return {
    _id: new ObjectId(),
    tenantId: 'tenant-1',
    apartmentId: 'apartment-1',
    landlordId: 'landlord-1',
    packageId: 'pkg-12',
    packageVersion: 1,
    packageSnapshot: {
      packageId: 'pkg-12',
      version: 1,
      durationMonths: 12,
      monthlyRent: 12_000_000,
      depositPolicy: { type: 'MONTHS_OF_RENT', months: 2 },
      resolvedDepositAmount: 24_000_000,
    },
    contractId: null,
    depositAgreementId: null,
    applicationRevision: 1,
    pricingRevision: 1,
    listingSnapshot: null,
    reviewSnapshot: null,
    provisioningStatus: 'not-started',
    provisioningErrorCode: null,
    decisionIdempotencyKey: null,
    decisionNote: null,
    submittedAt: new Date(),
    decidedAt: null,
    occupants: 2,
    moveInDate: new Date('2030-01-01'),
    leaseDurationMonths: 12,
    occupation: 'Engineer',
    hasPets: false,
    notes: null,
    status: 'pending',
    reasonCode: null,
    actorId: null,
    actorTimestamp: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  }
}

function input(
  overrides: Partial<CreateRentalApplicationDto> = {}
): CreateRentalApplicationDto {
  return {
    apartmentId: 'apartment-1',
    packageId: 'pkg-12',
    packageVersion: 1,
    occupants: 1,
    moveInDate: '2030-01-01',
    occupation: 'Student',
    hasPets: false,
    disclosureVersion: 'rental-review-v1',
    acknowledgedDisclosureIds: [
      'listing-terms',
      'pre-contract-request',
      'future-payment-and-signing',
    ],
    ...overrides,
  }
}

const apartment = {
  landlordId: 'landlord-1',
  status: 'available' as const,
  pricingMode: 'packages' as const,
  pricingRevision: 1,
  title: 'Apartment',
  address: 'Address',
  location: 'Address',
  area: 60,
  rentalPackages: [
    {
      packageId: 'pkg-12',
      version: 1,
      durationMonths: 12 as const,
      monthlyRent: 12_000_000,
      depositPolicy: { type: 'MONTHS_OF_RENT' as const, months: 2 },
      resolvedDepositAmount: 24_000_000,
      status: 'active' as const,
    },
  ],
}

describe('RentalApplicationsService', () => {
  const repository = {
    create: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    save: jest.fn(),
  }
  const apartments = { findOne: jest.fn() }
  const service = new RentalApplicationsService(
    repository as unknown as Repository<RentalApplication>,
    apartments as unknown as ApartmentsService
  )

  beforeEach(() => {
    jest.clearAllMocks()
    repository.findOne.mockResolvedValue(null)
  })

  it('creates a pending application with server-derived identities', async () => {
    apartments.findOne.mockResolvedValue(apartment)
    repository.findOne.mockResolvedValue(null)
    repository.create.mockImplementation(
      (value: unknown) =>
        ({ _id: new ObjectId(), ...(value as object) }) as RentalApplication
    )
    repository.save.mockImplementation((value: unknown) =>
      Promise.resolve(value as RentalApplication)
    )

    const result = await service.create(
      'tenant-1',
      input({ occupants: 2, occupation: 'Engineer' })
    )

    expect(result).toEqual(
      expect.objectContaining({
        tenantId: 'tenant-1',
        landlordId: 'landlord-1',
        status: 'pending',
        leaseDurationMonths: 12,
      })
    )
  })

  it('records an application signal for recommendations without waiting [uc_search_apartment]', async () => {
    const signals = {
      record: jest.fn().mockReturnValue(new Promise(() => undefined)),
    }
    const withSignals = new RentalApplicationsService(
      repository as unknown as Repository<RentalApplication>,
      apartments as unknown as ApartmentsService,
      ...(Array(11).fill(undefined) as []),
      signals as never
    )
    apartments.findOne.mockResolvedValue(apartment)
    repository.create.mockImplementation(
      (value: unknown) =>
        ({ _id: new ObjectId(), ...(value as object) }) as RentalApplication
    )
    repository.save.mockImplementation((value: unknown) =>
      Promise.resolve(value as RentalApplication)
    )

    const dto = input({ occupants: 1, occupation: 'Engineer' })
    await expect(withSignals.create('tenant-1', dto)).resolves.toBeDefined()
    expect(signals.record).toHaveBeenCalledWith(
      'tenant-1',
      dto.apartmentId,
      'application'
    )
  })

  it('rejects stale tenant fee quotes and requires tenant acknowledgement', async () => {
    const feeSnapshot = {
      scheduleId: 'fee-v1',
      version: 1,
      contentHash: 'a'.repeat(64),
      quote: [
        {
          feeKind: 'LANDLORD_COMMISSION' as const,
          payerRole: 'landlord' as const,
          amountBeforeVat: 1_000_000,
          vatAmount: 100_000,
          amount: 1_100_000,
        },
        {
          feeKind: 'TENANT_SERVICE' as const,
          payerRole: 'tenant' as const,
          amountBeforeVat: 200_000,
          vatAmount: 20_000,
          amount: 220_000,
        },
      ],
    }
    const platformFees = { quote: jest.fn().mockResolvedValue(feeSnapshot) }
    const moduleRefStub = { get: jest.fn().mockReturnValue(platformFees) }
    const feeService = new RentalApplicationsService(
      repository as unknown as Repository<RentalApplication>,
      apartments as unknown as ApartmentsService,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      moduleRefStub as never
    )
    apartments.findOne.mockResolvedValue(apartment)
    repository.findOne.mockResolvedValue(null)
    repository.create.mockImplementation(
      (value: unknown) =>
        ({ _id: new ObjectId(), ...(value as object) }) as RentalApplication
    )
    repository.save.mockImplementation((value: unknown) =>
      Promise.resolve(value as RentalApplication)
    )

    await expect(
      feeService.create(
        'tenant-1',
        input({
          feeScheduleId: 'fee-v1',
          feeScheduleVersion: 1,
          feeContentHash: 'b'.repeat(64),
        })
      )
    ).rejects.toThrow('PLATFORM_FEE_QUOTE_STALE')
    await expect(
      feeService.create(
        'tenant-1',
        input({
          feeScheduleId: 'fee-v1',
          feeScheduleVersion: 1,
          feeContentHash: feeSnapshot.contentHash,
        })
      )
    ).rejects.toBeInstanceOf(UnprocessableEntityException)
    const created = await feeService.create(
      'tenant-1',
      input({
        feeScheduleId: 'fee-v1',
        feeScheduleVersion: 1,
        feeContentHash: feeSnapshot.contentHash,
        feeAcknowledgedHash: feeSnapshot.contentHash,
      })
    )
    expect(created.feeSnapshot?.contentHash).toBe(feeSnapshot.contentHash)

    platformFees.quote.mockResolvedValueOnce(null)
    await expect(
      feeService.create(
        'tenant-1',
        input({
          feeScheduleId: 'fee-v1',
          feeScheduleVersion: 1,
          feeContentHash: feeSnapshot.contentHash,
        })
      )
    ).rejects.toThrow('PLATFORM_FEE_QUOTE_STALE')
  })

  it('rejects a co-occupant list that does not match the total occupants', async () => {
    apartments.findOne.mockResolvedValue(apartment)

    await expect(
      service.create(
        'tenant-1',
        Object.assign(input({ occupants: 3 }), { occupantsDetail: [] })
      )
    ).rejects.toThrow('APPLICATION_OCCUPANTS_MISMATCH')
    expect(repository.save).not.toHaveBeenCalled()
  })

  it('rejects occupants above the apartment maxOccupants', async () => {
    apartments.findOne.mockResolvedValue({ ...apartment, maxOccupants: 4 })

    await expect(
      service.create('tenant-1', input({ occupants: 5 }))
    ).rejects.toThrow('Căn hộ này cho phép tối đa 4 người ở.')
    expect(repository.save).not.toHaveBeenCalled()
  })

  it('masks the other party fee line in application responses', async () => {
    const stored = application({
      emergencyContact: {
        fullName: 'Contact',
        relationship: 'Friend',
        phone: '+84912345678',
      },
      feeSnapshot: {
        scheduleId: 'fees',
        version: 1,
        contentHash: 'a'.repeat(64),
        quote: [
          {
            feeKind: 'LANDLORD_COMMISSION',
            payerRole: 'landlord',
            amountBeforeVat: 1_000,
            vatAmount: 100,
            amount: 1_100,
          },
          {
            feeKind: 'TENANT_SERVICE',
            payerRole: 'tenant',
            amountBeforeVat: 2_000,
            vatAmount: 200,
            amount: 2_200,
          },
        ],
      },
    })
    repository.findOne.mockResolvedValue(stored)
    const tenantView = await service.getOne(
      stored._id.toHexString(),
      'tenant-1'
    )
    const landlordView = await service.getOne(
      stored._id.toHexString(),
      'landlord-1'
    )
    expect(tenantView.feeSnapshot?.quote.map(line => line.feeKind)).toEqual([
      'TENANT_SERVICE',
    ])
    expect(landlordView.feeSnapshot?.quote.map(line => line.feeKind)).toEqual([
      'LANDLORD_COMMISSION',
    ])
    expect(landlordView.emergencyContact?.phone).not.toBe(
      stored.emergencyContact?.phone
    )
    expect(stored.feeSnapshot?.quote).toHaveLength(2)
  })

  it('rejects a requested payment cycle that is not enabled by the package', async () => {
    apartments.findOne.mockResolvedValue({
      ...apartment,
      rentalPackages: [
        {
          ...(apartment.rentalPackages[0] ?? {}),
          settlementPolicy: {
            allowedPaymentCycles: [1, 3],
            defaultPaymentCycle: 1,
            firstPaymentDueOffsetDays: 3,
          },
        },
      ],
    })

    await expect(
      service.create(
        'tenant-1',
        Object.assign(input(), { selectedPaymentCycleMonths: 6 })
      )
    ).rejects.toThrow('PAYMENT_CYCLE_NOT_ALLOWED')
    expect(repository.save).not.toHaveBeenCalled()
  })

  it('rejects a viewing booking belonging to another tenant', async () => {
    const bookings = {
      findOneById: jest.fn().mockResolvedValue({
        tenantId: 'another-tenant',
        apartmentId: 'apartment-1',
        status: 'confirmed',
      }),
    }
    Reflect.set(service, 'bookingsService', bookings)
    apartments.findOne.mockResolvedValue(apartment)

    await expect(
      service.create(
        'tenant-1',
        Object.assign(input(), {
          viewingBookingId: '507f1f77bcf86cd799439011',
        })
      )
    ).rejects.toThrow('APPLICATION_VIEWING_INVALID')
    expect(repository.save).not.toHaveBeenCalled()
  })

  it('masks emergency contact phone numbers in landlord detail responses', async () => {
    const record = Object.assign(application(), {
      emergencyContact: {
        fullName: 'Contact',
        relationship: 'Parent',
        phone: '+84912345678',
      },
    })
    repository.findOne.mockResolvedValue(record)

    const result = await service.getOne(record._id.toHexString(), 'landlord-1')

    const resultContact = Reflect.get(result, 'emergencyContact') as
      | { phone: string }
      | undefined
    const originalContact = Reflect.get(record, 'emergencyContact') as
      | { phone: string }
      | undefined
    expect(resultContact?.phone).toBe('+84*******78')
    expect(originalContact?.phone).toBe('+84912345678')
  })

  it('reports the disabled context and blocks creation when v4 is disabled', async () => {
    const disabledConfig = {
      get: jest.fn().mockReturnValue(false),
    }
    const disabledService = new RentalApplicationsService(
      repository as unknown as Repository<RentalApplication>,
      apartments as unknown as ApartmentsService,
      disabledConfig as unknown as ConfigService
    )
    apartments.findOne.mockResolvedValue(apartment)

    await expect(
      disabledService.getContext('tenant-1', 'apartment-1')
    ).resolves.toMatchObject({
      enabled: false,
      eligible: false,
      reasonCode: 'RENTAL_FLOW_DISABLED',
    })
    apartments.findOne.mockClear()
    await expect(disabledService.create('tenant-1', input())).rejects.toThrow(
      'RENTAL_FLOW_DISABLED'
    )
    expect(apartments.findOne).not.toHaveBeenCalled()
  })

  it('snapshots the tenant-selected execution policy when a package exposes two options', async () => {
    const depositFirst = getDefaultRentalExecutionPolicyRef()
    const signFirstInput = DEFAULT_RENTAL_EXECUTION_POLICY_INPUTS[0]
    const signFirst = {
      policyId: signFirstInput.policyId,
      version: 1,
      strategy: signFirstInput.strategy,
      contentHash: computeRentalExecutionPolicyHash({
        ...signFirstInput,
        version: 1,
      }),
    }
    apartments.findOne.mockResolvedValue({
      ...apartment,
      rentalPackages: [
        {
          ...apartment.rentalPackages[0],
          allowedExecutionPolicies: [depositFirst, signFirst],
          defaultExecutionPolicy: depositFirst,
        },
      ],
    })
    repository.findOne.mockResolvedValue(null)
    repository.create.mockImplementation(
      (value: unknown) =>
        ({ _id: new ObjectId(), ...(value as object) }) as RentalApplication
    )
    repository.save.mockImplementation(value => Promise.resolve(value))

    const result = await service.create(
      'tenant-1',
      input({ selectedExecutionPolicy: signFirst })
    )

    expect(result.executionPolicySnapshot).toEqual(signFirst)
    expect(result.packageSnapshot?.defaultExecutionPolicy).toEqual(signFirst)
    expect(result.reviewSnapshot?.reviewHash).toBeDefined()
  })

  it.each([
    ['freezes the response days chosen in the listing', { responseDays: 7 }, 7],
    ['falls back to 3 days for a legacy package', undefined, 3],
  ])('%s in the package snapshot', async (_name, moveOutPolicy, expected) => {
    apartments.findOne.mockResolvedValue({
      ...apartment,
      rentalPackages: [
        {
          ...apartment.rentalPackages[0],
          ...(moveOutPolicy ? { moveOutPolicy } : {}),
        },
      ],
    })
    repository.findOne.mockResolvedValue(null)
    repository.create.mockImplementation(
      (value: unknown) =>
        ({ _id: new ObjectId(), ...(value as object) }) as RentalApplication
    )
    repository.save.mockImplementation(value => Promise.resolve(value))

    const result = await service.create('tenant-1', input())

    expect(result.packageSnapshot?.moveOutPolicy).toEqual({
      responseDays: expected,
    })
  })

  it('requires a selection when a package exposes multiple execution policies', async () => {
    const depositFirst = getDefaultRentalExecutionPolicyRef()
    const signFirstInput = DEFAULT_RENTAL_EXECUTION_POLICY_INPUTS[0]
    const signFirst = {
      policyId: signFirstInput.policyId,
      version: 1,
      strategy: signFirstInput.strategy,
      contentHash: computeRentalExecutionPolicyHash({
        ...signFirstInput,
        version: 1,
      }),
    }
    apartments.findOne.mockResolvedValue({
      ...apartment,
      rentalPackages: [
        {
          ...apartment.rentalPackages[0],
          allowedExecutionPolicies: [depositFirst, signFirst],
          defaultExecutionPolicy: depositFirst,
        },
      ],
    })
    repository.findOne.mockResolvedValue(null)

    await expect(service.create('tenant-1', input())).rejects.toThrow(
      'RENTAL_EXECUTION_POLICY_SELECTION_REQUIRED'
    )
    expect(repository.save).not.toHaveBeenCalled()
  })

  it('projects a ready contract handoff only after accepted provisioning completes', async () => {
    const ready = application({
      status: 'accepted',
      provisioningStatus: 'ready',
      contractId: '507f1f77bcf86cd799439011',
    })
    repository.findOne.mockResolvedValue(ready)

    const result = await service.getOne(ready._id.toHexString(), 'tenant-1')

    expect(result.contractHandoff).toEqual({
      state: 'ready',
      contractId: '507f1f77bcf86cd799439011',
      href: '/contracts/507f1f77bcf86cd799439011',
      reasonCode: null,
    })
  })

  it('does not expose a contract handoff to an unrelated actor', async () => {
    const pending = application()
    repository.findOne.mockResolvedValue(pending)

    await expect(
      service.getOne(pending._id.toHexString(), 'outsider')
    ).rejects.toThrow('APPLICATION_ACCESS_DENIED')
  })

  it('rejects past move-in dates and applying to own listing', async () => {
    apartments.findOne.mockResolvedValue(apartment)
    await expect(
      service.create('tenant-1', input({ moveInDate: '2020-01-01' }))
    ).rejects.toThrow(BadRequestException)
    apartments.findOne.mockResolvedValue({
      ...apartment,
      landlordId: 'tenant-1',
    })
    await expect(service.create('tenant-1', input())).rejects.toThrow(
      BadRequestException
    )
  })

  it('rejects an expired listing with LISTING_EXPIRED, not the generic unavailable code', async () => {
    apartments.findOne.mockResolvedValue({ ...apartment, status: 'expired' })
    await expect(service.create('tenant-1', input())).rejects.toThrow(
      'LISTING_EXPIRED'
    )
    expect(repository.save).not.toHaveBeenCalled()
  })

  it('rejects a listing past expiresAt even before the expiry job has marked it', async () => {
    apartments.findOne.mockResolvedValue({
      ...apartment,
      expiresAt: new Date(Date.now() - 60_000),
    })
    await expect(service.create('tenant-1', input())).rejects.toThrow(
      'LISTING_EXPIRED'
    )
  })

  it('still accepts a listing whose expiresAt is in the future', async () => {
    apartments.findOne.mockResolvedValue({
      ...apartment,
      expiresAt: new Date(Date.now() + 86_400_000),
    })
    repository.create.mockImplementation(
      (value: unknown) =>
        ({ _id: new ObjectId(), ...(value as object) }) as RentalApplication
    )
    repository.save.mockImplementation((value: unknown) =>
      Promise.resolve(value as RentalApplication)
    )
    await expect(
      service.create(
        'tenant-1',
        input({ occupants: 2, occupation: 'Engineer' })
      )
    ).resolves.toBeDefined()
  })

  it('reports an expired listing in the eligibility context', async () => {
    apartments.findOne.mockResolvedValue({ ...apartment, status: 'expired' })
    const context = await service.getContext('tenant-1', 'apartment-1')
    expect(context.eligible).toBe(false)
    expect(context.reasonCode).toBe('LISTING_EXPIRED')
  })

  it('prevents duplicate pending applications', async () => {
    apartments.findOne.mockResolvedValue(apartment)
    repository.findOne.mockResolvedValue(application())
    await expect(service.create('tenant-1', input())).rejects.toThrow(
      ConflictException
    )
  })

  it('rejects a stale package version before creating an application', async () => {
    apartments.findOne.mockResolvedValue({
      ...apartment,
      rentalPackages: [{ ...apartment.rentalPackages[0], version: 2 }],
    })
    repository.findOne.mockResolvedValue(null)

    await expect(
      service.create('tenant-1', input({ packageVersion: 1 }))
    ).rejects.toThrow('PACKAGE_STALE')
    expect(repository.save).not.toHaveBeenCalled()
  })

  it('lists records scoped to the actor', async () => {
    repository.find.mockResolvedValue([application()])
    await service.getMine('tenant-1', { page: 1, limit: 20 })
    expect(repository.find).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-1' },
      order: { updatedAt: 'DESC' },
    })
    await service.getReceived('landlord-1', { page: 1, limit: 20 })
    expect(repository.find).toHaveBeenLastCalledWith({
      where: { landlordId: 'landlord-1' },
      order: { updatedAt: 'DESC' },
    })
  })

  it('attaches the real tenant name and eKYC status to received applications', async () => {
    const tenantId = '507f1f77bcf86cd799439099'
    const users = {
      find: jest.fn().mockResolvedValue([
        {
          _id: new ObjectId(tenantId),
          fullName: 'Nguyễn Văn A',
          kycStatus: 'pending',
        },
      ]),
    }
    const withUsers = new RentalApplicationsService(
      repository as unknown as Repository<RentalApplication>,
      apartments as unknown as ApartmentsService,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      users as never
    )
    repository.find.mockResolvedValue([
      application({ tenantId }),
      application({ tenantId: 'unknown-tenant' }),
    ])

    const result = await withUsers.getReceived('landlord-1', {
      page: 1,
      limit: 20,
    })

    expect(
      result.items.map(item => [item.tenantName, item.tenantKycStatus])
    ).toEqual([
      ['Nguyễn Văn A', 'pending'],
      [null, null],
    ])
  })

  it('records an owning landlord rejection with actor audit fields', async () => {
    repository.findOne.mockResolvedValue(application())
    repository.save.mockImplementation(value => Promise.resolve(value))
    const result = await service.respond(
      '507f1f77bcf86cd799439011',
      'landlord-1',
      { status: 'rejected', reasonCode: 'NOT_AVAILABLE' }
    )
    expect(result).toEqual(
      expect.objectContaining({
        status: 'rejected',
        reasonCode: 'NOT_AVAILABLE',
        actorId: 'landlord-1',
      })
    )
  })

  it('rejects another landlord and a second decision', async () => {
    repository.findOne.mockResolvedValueOnce(application())
    await expect(
      service.respond('507f1f77bcf86cd799439011', 'other', {
        status: 'rejected',
        reasonCode: 'OTHER',
      })
    ).rejects.toThrow(ForbiddenException)
    repository.findOne.mockResolvedValueOnce(
      application({ status: 'accepted' })
    )
    await expect(
      service.respond('507f1f77bcf86cd799439011', 'landlord-1', {
        status: 'rejected',
        reasonCode: 'OTHER',
      })
    ).rejects.toThrow(ConflictException)
  })

  it('retries provisionAcceptedApplication when status is accepted and provisioningStatus was failed', async () => {
    const existing = application({
      status: 'accepted',
      provisioningStatus: 'failed',
      provisioningErrorCode: 'RENTAL_RESERVATION_CONFLICT',
    })
    repository.findOne.mockResolvedValue(existing)

    const result = await service.respond(
      '507f1f77bcf86cd799439011',
      'landlord-1',
      { status: 'accepted', reasonCode: 'APPROVED' }
    )

    expect(result.status).toBe('accepted')
  })

  it('returns not found for invalid IDs without repository access', async () => {
    await expect(
      service.respond('bad-id', 'landlord-1', {
        status: 'rejected',
        reasonCode: 'OTHER',
      })
    ).rejects.toThrow(NotFoundException)
    expect(repository.findOne).not.toHaveBeenCalled()
  })

  it('rejects application creation with 409 TERMS_STALE when terms version or hash does not match published terms', async () => {
    apartments.findOne.mockResolvedValue(apartment)
    repository.findOne.mockResolvedValue(null)

    const legalTermsMock = {
      getCurrentPublishedTerms: jest.fn().mockResolvedValue({
        key: 'rental-service-terms',
        version: 2,
        contentHash: 'valid-hash-v2',
      }),
    }

    const serviceWithTerms = new RentalApplicationsService(
      repository as unknown as Repository<RentalApplication>,
      apartments as unknown as ApartmentsService,
      undefined,
      undefined,
      undefined,
      undefined,
      legalTermsMock as unknown as LegalTermsService
    )

    await expect(
      serviceWithTerms.create(
        'tenant-1',
        input({
          acceptedTermsVersion: 1, // Stale version!
          acceptedTermsHash: 'old-hash',
        })
      )
    ).rejects.toThrow(ConflictException)
  })

  it('records termsRef in reviewSnapshot when valid terms are accepted', async () => {
    apartments.findOne.mockResolvedValue(apartment)
    repository.findOne.mockResolvedValue(null)
    repository.create.mockImplementation(
      (value: unknown) =>
        ({ _id: new ObjectId(), ...(value as object) }) as RentalApplication
    )
    repository.save.mockImplementation(value => Promise.resolve(value))

    const legalTermsMock = {
      getCurrentPublishedTerms: jest.fn().mockResolvedValue({
        key: 'rental-service-terms',
        version: 1,
        contentHash: 'hash-v1',
      }),
    }

    const serviceWithTerms = new RentalApplicationsService(
      repository as unknown as Repository<RentalApplication>,
      apartments as unknown as ApartmentsService,
      undefined,
      undefined,
      undefined,
      undefined,
      legalTermsMock as unknown as LegalTermsService
    )

    const result = await serviceWithTerms.create(
      'tenant-1',
      input({
        acceptedTermsVersion: 1,
        acceptedTermsHash: 'hash-v1',
      })
    )

    expect(result.reviewSnapshot?.termsRef).toEqual({
      key: 'rental-service-terms',
      version: 1,
      contentHash: 'hash-v1',
    })
    expect(result.reviewSnapshot?.reviewHash).toBeDefined()
  })

  describe('Step 1 Flow Profile validations', () => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)

    const flowResolverMock = {
      resolveProfile: jest.fn().mockResolvedValue({
        profileId: 'flow-p1',
        version: 2,
        hash: 'flow-hash-v2',
        precedence: 'GLOBAL',
        steps: {
          step1: {
            moveInDateLabel: 'Ngày vào ở dự kiến',
            minMoveInLeadDays: 3,
            maxMoveInLeadDays: 30,
            minOccupants: 2,
            maxOccupants: 4,
            allowNotes: true,
            notesMaxLength: 500,
          },
        },
      }),
    }

    const serviceWithFlow = new RentalApplicationsService(
      repository as unknown as Repository<RentalApplication>,
      apartments as unknown as ApartmentsService,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      flowResolverMock as unknown as RentalFlowConfigResolver
    )

    it('rejects when moveInDate lead days is less than minMoveInLeadDays', async () => {
      apartments.findOne.mockResolvedValue(apartment)
      repository.findOne.mockResolvedValue(null)

      const tooEarly = new Date(today)
      tooEarly.setDate(today.getDate() + 1) // 1 day lead, min is 3

      await expect(
        serviceWithFlow.create(
          'tenant-1',
          input({
            moveInDate: tooEarly.toISOString().split('T')[0]!,
            occupants: 2,
            flowProfileVersion: 2,
            flowProfileHash: 'flow-hash-v2',
          })
        )
      ).rejects.toThrow(BadRequestException)
    })

    it('rejects when moveInDate lead days exceeds maxMoveInLeadDays', async () => {
      apartments.findOne.mockResolvedValue(apartment)
      repository.findOne.mockResolvedValue(null)

      const tooLate = new Date(today)
      tooLate.setDate(today.getDate() + 45) // 45 days lead, max is 30

      await expect(
        serviceWithFlow.create(
          'tenant-1',
          input({
            moveInDate: tooLate.toISOString().split('T')[0]!,
            occupants: 2,
            flowProfileVersion: 2,
            flowProfileHash: 'flow-hash-v2',
          })
        )
      ).rejects.toThrow(BadRequestException)
    })

    it('rejects when occupants is below minOccupants or above maxOccupants', async () => {
      apartments.findOne.mockResolvedValue(apartment)
      repository.findOne.mockResolvedValue(null)

      const validDate = new Date(today)
      validDate.setDate(today.getDate() + 10)

      // Below minOccupants (min is 2, testing with 1)
      await expect(
        serviceWithFlow.create(
          'tenant-1',
          input({
            moveInDate: validDate.toISOString().split('T')[0]!,
            occupants: 1,
            flowProfileVersion: 2,
            flowProfileHash: 'flow-hash-v2',
          })
        )
      ).rejects.toThrow(BadRequestException)

      // Above maxOccupants (max is 4, testing with 5)
      await expect(
        serviceWithFlow.create(
          'tenant-1',
          input({
            moveInDate: validDate.toISOString().split('T')[0]!,
            occupants: 5,
            flowProfileVersion: 2,
            flowProfileHash: 'flow-hash-v2',
          })
        )
      ).rejects.toThrow(BadRequestException)
    })

    it('succeeds when moveInDate and occupants satisfy Step 1 flow profile rules', async () => {
      apartments.findOne.mockResolvedValue(apartment)
      repository.findOne.mockResolvedValue(null)
      repository.create.mockImplementation(
        (value: unknown) =>
          ({ _id: new ObjectId(), ...(value as object) }) as RentalApplication
      )
      repository.save.mockImplementation(value => Promise.resolve(value))

      const validDate = new Date(today)
      validDate.setDate(today.getDate() + 10) // 10 days lead: 3 <= 10 <= 30

      const result = await serviceWithFlow.create(
        'tenant-1',
        input({
          moveInDate: validDate.toISOString().split('T')[0]!,
          occupants: 3, // 2 <= 3 <= 4
          flowProfileVersion: 2,
          flowProfileHash: 'flow-hash-v2',
        })
      )

      expect(result).toBeDefined()
      expect(result.occupants).toBe(3)
    })
  })
})

describe('RentalApplicationsService notifications', () => {
  const repository = {
    create: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    save: jest.fn(),
  }
  const apartments = { findOne: jest.fn() }
  const notifications = { createNotification: jest.fn() }
  const service = new RentalApplicationsService(
    repository as unknown as Repository<RentalApplication>,
    apartments as unknown as ApartmentsService,
    undefined,
    undefined,
    undefined,
    notifications as unknown as NotificationsService
  )

  beforeEach(() => {
    jest.clearAllMocks()
    notifications.createNotification.mockResolvedValue(undefined)
  })

  it('notifies the landlord when a tenant submits an application', async () => {
    apartments.findOne.mockResolvedValue(apartment)
    repository.findOne.mockResolvedValue(null)
    repository.create.mockImplementation(
      (value: unknown) =>
        ({ _id: new ObjectId(), ...(value as object) }) as RentalApplication
    )
    repository.save.mockImplementation((value: unknown) =>
      Promise.resolve(value as RentalApplication)
    )

    await service.create('tenant-1', input())

    expect(notifications.createNotification).toHaveBeenCalledWith(
      'landlord-1',
      expect.any(String),
      expect.any(String),
      'rental-application-submitted',
      expect.any(Object)
    )
  })

  it('notifies the tenant when the landlord rejects, and survives a notification failure', async () => {
    repository.findOne.mockResolvedValue(application())
    repository.save.mockImplementation(value => Promise.resolve(value))
    notifications.createNotification.mockRejectedValue(new Error('down'))

    const result = await service.respond(
      '507f1f77bcf86cd799439011',
      'landlord-1',
      { status: 'rejected', reasonCode: 'NOT_AVAILABLE' }
    )

    expect(result.status).toBe('rejected')
    expect(notifications.createNotification).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      expect.any(String),
      'rental-application-rejected',
      expect.any(Object)
    )
  })
})

describe('RentalApplicationsService transaction audit', () => {
  it('records exactly one application.provisioned event even if provisioning runs twice for the same application', async () => {
    const repository = {
      create: jest.fn(),
      find: jest.fn(),
      findOne: jest.fn(),
      save: jest.fn((value: unknown) => Promise.resolve(value)),
    }
    const apartments = {
      findOne: jest.fn().mockResolvedValue({ title: 'Apartment' }),
      reserveRentalApplication: jest.fn().mockResolvedValue(true),
    }
    const depositAgreementsService = {
      createFromApplicationSnapshot: jest.fn().mockResolvedValue({
        _id: new ObjectId(),
      }),
    }
    const contractsService = {
      createDraftFromApplication: jest.fn().mockResolvedValue({
        _id: new ObjectId(),
      }),
    }
    const { service: transactionEventService, events } =
      createInMemoryTransactionEventService()
    const service = new RentalApplicationsService(
      repository as unknown as Repository<RentalApplication>,
      apartments as unknown as ApartmentsService,
      undefined,
      depositAgreementsService as never,
      contractsService as never,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      transactionEventService
    )

    const app = application({ packageSnapshot: {} as never })
    const provisionOnce = async (): Promise<void> => {
      await (
        service as unknown as {
          provisionAcceptedApplication: (
            application: RentalApplication
          ) => Promise<RentalApplication>
        }
      ).provisionAcceptedApplication(app)
    }

    await provisionOnce()
    await provisionOnce()

    const provisionedEvents = events.filter(
      event => event.eventType === 'application.provisioned'
    )
    expect(provisionedEvents).toHaveLength(1)
  })
})

describe('RentalApplicationsService reservation conflict', () => {
  const APPLICATION_ID = '507f1f77bcf86cd799439011'

  function build(
    options: {
      reserved?: boolean
      depositFails?: boolean
      notificationFails?: boolean
    } = {}
  ): {
    service: RentalApplicationsService
    events: RentalTransactionEvent[]
    notifications: { createNotification: jest.Mock }
    repository: { findOne: jest.Mock; save: jest.Mock }
  } {
    const repository = {
      findOne: jest.fn(),
      save: jest.fn((value: unknown) => Promise.resolve(value)),
    }
    const apartments = {
      findOne: jest.fn().mockResolvedValue({ title: 'Apartment' }),
      reserveRentalApplication: jest
        .fn()
        .mockResolvedValue(options.reserved ?? true),
    }
    const depositAgreementsService = {
      createFromApplicationSnapshot: options.depositFails
        ? jest.fn().mockRejectedValue(new Error('DEPOSIT_DOWN'))
        : jest.fn().mockResolvedValue({ _id: new ObjectId() }),
    }
    const contractsService = {
      createDraftFromApplication: jest
        .fn()
        .mockResolvedValue({ _id: new ObjectId() }),
    }
    const notifications = {
      createNotification: options.notificationFails
        ? jest.fn().mockRejectedValue(new Error('PUSH_DOWN'))
        : jest.fn().mockResolvedValue(undefined),
    }
    const { service: transactionEventService, events } =
      createInMemoryTransactionEventService()
    const service = new RentalApplicationsService(
      repository as unknown as Repository<RentalApplication>,
      apartments as unknown as ApartmentsService,
      undefined,
      depositAgreementsService as never,
      contractsService as never,
      notifications as never,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      transactionEventService
    )
    return { service, events, notifications, repository }
  }

  function pending(
    overrides: Partial<RentalApplication> = {}
  ): RentalApplication {
    return application({
      _id: new ObjectId(APPLICATION_ID),
      packageSnapshot: {} as never,
      ...overrides,
    })
  }

  it('provisions an accepted application when the reservation is won', async () => {
    const { service, repository } = build()
    repository.findOne.mockResolvedValue(pending())

    const result = await service.respond(APPLICATION_ID, 'landlord-1', {
      status: 'accepted',
      reasonCode: 'APPROVED',
    })

    expect(result).toEqual(
      expect.objectContaining({
        status: 'accepted',
        provisioningStatus: 'ready',
      })
    )
  })

  it('accepts an application with landlord commission without requiring landlordFeeAck', async () => {
    const { service, repository } = build()
    const app = pending({
      feeSnapshot: {
        scheduleId: 'fee-1',
        version: 1,
        contentHash: 'fee-hash-1',
        quote: [
          {
            feeKind: 'LANDLORD_COMMISSION',
            payerRole: 'landlord',
            amountBeforeVat: 1_000_000,
            vatAmount: 100_000,
            amount: 1_100_000,
          },
        ],
      },
      landlordFeeAck: null,
    })
    repository.findOne.mockResolvedValue(app)

    const result = await service.respond(APPLICATION_ID, 'landlord-1', {
      status: 'accepted',
      reasonCode: 'APPROVED',
    })

    expect(result).toEqual(
      expect.objectContaining({
        status: 'accepted',
        provisioningStatus: 'ready',
      })
    )
    expect(app.landlordFeeAck).toBeNull()
  })

  it('accepts an application when a legacy client still sends landlordFeeAck and ignores it', async () => {
    const { service, repository } = build()
    const app = pending({
      feeSnapshot: {
        scheduleId: 'fee-1',
        version: 1,
        contentHash: 'fee-hash-1',
        quote: [
          {
            feeKind: 'LANDLORD_COMMISSION',
            payerRole: 'landlord',
            amountBeforeVat: 1_000_000,
            vatAmount: 100_000,
            amount: 1_100_000,
          },
        ],
      },
      landlordFeeAck: null,
    })
    repository.findOne.mockResolvedValue(app)

    const result = await service.respond(APPLICATION_ID, 'landlord-1', {
      status: 'accepted',
      reasonCode: 'APPROVED',
      landlordFeeAck: 'legacy-hash',
    })

    expect(result).toEqual(
      expect.objectContaining({
        status: 'accepted',
        provisioningStatus: 'ready',
      })
    )
    expect(app.landlordFeeAck).toBeNull()
  })

  it('auto-rejects with PROPERTY_UNAVAILABLE and responds 409 when the reservation is lost', async () => {
    const { service, repository, events, notifications } = build({
      reserved: false,
    })
    const app = pending()
    repository.findOne.mockResolvedValue(app)

    await expect(
      service.respond(APPLICATION_ID, 'landlord-1', {
        status: 'accepted',
        reasonCode: 'APPROVED',
      })
    ).rejects.toThrow(new ConflictException('RENTAL_RESERVATION_CONFLICT'))

    expect(app).toEqual(
      expect.objectContaining({
        status: 'rejected',
        reasonCode: 'PROPERTY_UNAVAILABLE',
        decisionNote:
          'Căn hộ đã có hồ sơ khác được chấp thuận nên hồ sơ này được tự động từ chối.',
        provisioningStatus: 'not-started',
        provisioningErrorCode: null,
        applicationRevision: 3,
        depositAgreementId: null,
        contractId: null,
      })
    )
    expect(events).toContainEqual(
      expect.objectContaining({
        eventType: 'application.auto-rejected',
        actorRole: 'system',
        reasonCode: 'PROPERTY_UNAVAILABLE',
        transitionKey: `application:${APPLICATION_ID}:auto-rejected`,
      })
    )
    expect(notifications.createNotification).toHaveBeenCalledWith(
      'tenant-1',
      expect.any(String),
      expect.any(String),
      'rental-application-rejected',
      { applicationId: APPLICATION_ID }
    )
  })

  it('auto-rejects a stuck accepted application whose provisioning previously failed', async () => {
    const { service, repository } = build({ reserved: false })
    const app = pending({
      status: 'accepted',
      provisioningStatus: 'failed',
      provisioningErrorCode: 'RENTAL_RESERVATION_CONFLICT',
    })
    repository.findOne.mockResolvedValue(app)

    await expect(
      service.respond(APPLICATION_ID, 'landlord-1', {
        status: 'accepted',
        reasonCode: 'APPROVED',
      })
    ).rejects.toThrow(ConflictException)

    expect(app).toEqual(
      expect.objectContaining({
        status: 'rejected',
        reasonCode: 'PROPERTY_UNAVAILABLE',
        provisioningStatus: 'not-started',
        provisioningErrorCode: null,
      })
    )
  })

  it('auto-rejects a stuck application through staff retryProvisioning', async () => {
    const { service, repository } = build({ reserved: false })
    const app = pending({
      status: 'accepted',
      provisioningStatus: 'failed',
    })
    repository.findOne.mockResolvedValue(app)

    await expect(
      service.retryProvisioning(APPLICATION_ID, 'staff-1')
    ).rejects.toThrow(ConflictException)

    expect(app.status).toBe('rejected')
  })

  it('keeps accepted with failed provisioning when deposit creation throws', async () => {
    const { service, repository, events } = build({ depositFails: true })
    const app = pending()
    repository.findOne.mockResolvedValue(app)

    await expect(
      service.respond(APPLICATION_ID, 'landlord-1', {
        status: 'accepted',
        reasonCode: 'APPROVED',
      })
    ).rejects.toThrow('DEPOSIT_DOWN')

    expect(app).toEqual(
      expect.objectContaining({
        status: 'accepted',
        provisioningStatus: 'failed',
        provisioningErrorCode: 'DEPOSIT_DOWN',
      })
    )
    expect(events.map(event => event.eventType)).not.toContain(
      'application.auto-rejected'
    )
  })

  it('still auto-rejects and responds 409 when the tenant notification fails', async () => {
    const { service, repository } = build({
      reserved: false,
      notificationFails: true,
    })
    const app = pending()
    repository.findOne.mockResolvedValue(app)

    await expect(
      service.respond(APPLICATION_ID, 'landlord-1', {
        status: 'accepted',
        reasonCode: 'APPROVED',
      })
    ).rejects.toThrow(new ConflictException('RENTAL_RESERVATION_CONFLICT'))

    expect(app.status).toBe('rejected')
  })
})

describe('RentalApplicationsService tenant cancel', () => {
  const applicationId = new ObjectId()
  const buildPending = (): RentalApplication =>
    ({
      _id: applicationId,
      tenantId: 'tenant-1',
      landlordId: 'landlord-1',
      status: 'pending',
      applicationRevision: 3,
    }) as unknown as RentalApplication

  const setup = (
    found: RentalApplication,
    affected = 1
  ): {
    service: RentalApplicationsService
    update: jest.Mock
  } => {
    const update = jest.fn().mockResolvedValue({ affected })
    const repository = {
      findOne: jest.fn().mockResolvedValue(found),
      update,
    }
    const service = new RentalApplicationsService(
      repository as unknown as Repository<RentalApplication>,
      { findOne: jest.fn() } as unknown as ApartmentsService
    )
    return { service, update }
  }

  it('withdraws a pending application so the tenant can apply again', async () => {
    const { service, update } = setup(buildPending())

    const result = await service.cancel(applicationId.toHexString(), 'tenant-1')

    expect(result).toMatchObject({
      status: 'rejected',
      reasonCode: 'TENANT_WITHDRAWN',
      applicationRevision: 4,
    })
    expect(update).toHaveBeenCalledWith(
      { _id: applicationId, status: 'pending', applicationRevision: 3 },
      expect.objectContaining({ status: 'rejected' })
    )
  })

  it('refuses another tenant', async () => {
    const { service, update } = setup(buildPending())

    await expect(
      service.cancel(applicationId.toHexString(), 'tenant-2')
    ).rejects.toThrow(ForbiddenException)
    expect(update).not.toHaveBeenCalled()
  })

  it('refuses an application that is already resolved', async () => {
    const { service, update } = setup({
      ...buildPending(),
      status: 'accepted',
    })

    await expect(
      service.cancel(applicationId.toHexString(), 'tenant-1')
    ).rejects.toThrow(ConflictException)
    expect(update).not.toHaveBeenCalled()
  })

  it('loses the race when the landlord decided first', async () => {
    const { service } = setup(buildPending(), 0)

    await expect(
      service.cancel(applicationId.toHexString(), 'tenant-1')
    ).rejects.toThrow('APPLICATION_REVISION_STALE')
  })
})

describe('RentalApplicationsService list enrichment (contractStatus & apartment summary)', () => {
  const buildService = (opts?: {
    contracts?: Array<{
      _id: ObjectId
      status: string
      signedByTenant: boolean
    }>
    apartmentsList?: Array<{
      _id: ObjectId
      title: string
      gallery?: string[]
    }>
  }): {
    service: RentalApplicationsService
    repository: { find: jest.Mock }
    contractsService: { findByUser: jest.Mock }
    apartmentRepository: { find: jest.Mock }
  } => {
    const repository = {
      find: jest.fn(),
    }
    const apartments = { findOne: jest.fn() }
    const contractsService = {
      findByUser: jest.fn().mockResolvedValue(opts?.contracts ?? []),
    }
    const apartmentRepository = {
      find: jest.fn().mockResolvedValue(opts?.apartmentsList ?? []),
    }
    const userRepository = {
      find: jest.fn().mockResolvedValue([]),
    }

    const service = new RentalApplicationsService(
      repository as unknown as Repository<RentalApplication>,
      apartments as unknown as ApartmentsService,
      undefined,
      undefined,
      contractsService as never,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      userRepository as never,
      apartmentRepository as never
    )

    return { service, repository, contractsService, apartmentRepository }
  }

  it('returns contractStatus = completed and signedByTenant for ready application, null for pending, and apartmentTitle/apartmentThumbnail', async () => {
    const completedContractId = new ObjectId()
    const apt1Id = new ObjectId()
    const apt2Id = new ObjectId()
    const { service, repository } = buildService({
      contracts: [
        {
          _id: completedContractId,
          status: 'completed',
          signedByTenant: true,
        },
      ],
      apartmentsList: [
        {
          _id: apt1Id,
          title: '151 An Phu Dong',
          gallery: [
            'https://cdn.example.com/a1.jpg',
            'https://cdn.example.com/a2.jpg',
          ],
        },
        {
          _id: apt2Id,
          title: 'Sunrise City',
          gallery: [],
        },
      ],
    })

    repository.find.mockResolvedValue([
      application({
        apartmentId: apt1Id.toHexString(),
        status: 'accepted',
        provisioningStatus: 'ready',
        contractId: completedContractId.toHexString(),
      }),
      application({
        apartmentId: apt2Id.toHexString(),
        status: 'pending',
        provisioningStatus: 'not-started',
        contractId: null,
      }),
    ])

    const result = await service.getMine('tenant-1', { page: 1, limit: 20 })

    expect(result.items[0]?.contractHandoff).toEqual({
      state: 'ready',
      contractId: completedContractId.toHexString(),
      href: `/contracts/${completedContractId.toHexString()}`,
      reasonCode: null,
      contractStatus: 'completed',
      signedByTenant: true,
    })
    expect(result.items[0]?.apartmentTitle).toBe('151 An Phu Dong')
    expect(result.items[0]?.apartmentThumbnail).toBe(
      'https://cdn.example.com/a1.jpg'
    )

    expect(result.items[1]?.contractHandoff).toEqual({
      state: 'pending',
      contractId: null,
      href: null,
      reasonCode: null,
      contractStatus: null,
      signedByTenant: null,
    })
    expect(result.items[1]?.apartmentTitle).toBe('Sunrise City')
    expect(result.items[1]?.apartmentThumbnail).toBeNull()
  })

  it('calls ContractsService.findByUser only 1 time and queries apartments once for 20 applications', async () => {
    const aptId = new ObjectId()
    const contracts = Array.from({ length: 20 }, () => ({
      _id: new ObjectId(),
      status: 'awaiting-signature',
      signedByTenant: false,
    }))
    const { service, repository, contractsService, apartmentRepository } =
      buildService({
        contracts,
        apartmentsList: [
          {
            _id: aptId,
            title: 'Masteri Thao Dien',
            gallery: ['https://cdn.example.com/m1.jpg'],
          },
        ],
      })

    repository.find.mockResolvedValue(
      contracts.map(c =>
        application({
          apartmentId: aptId.toHexString(),
          status: 'accepted',
          provisioningStatus: 'ready',
          contractId: c._id.toHexString(),
        })
      )
    )

    const result = await service.getMine('tenant-1', { page: 1, limit: 20 })

    expect(result.items).toHaveLength(20)
    expect(contractsService.findByUser).toHaveBeenCalledTimes(1)
    expect(contractsService.findByUser).toHaveBeenCalledWith('tenant-1')
    expect(apartmentRepository.find).toHaveBeenCalledTimes(1)
    expect(result.items[0]?.contractHandoff?.contractStatus).toBe(
      'awaiting-signature'
    )
    expect(result.items[0]?.contractHandoff?.signedByTenant).toBe(false)
    expect(result.items[0]?.apartmentTitle).toBe('Masteri Thao Dien')
  })

  it('attaches contractStatus, signedByTenant, and apartment summary in getReceived', async () => {
    const contractId = new ObjectId()
    const aptId = new ObjectId()
    const { service, repository, contractsService, apartmentRepository } =
      buildService({
        contracts: [
          {
            _id: contractId,
            status: 'active',
            signedByTenant: true,
          },
        ],
        apartmentsList: [
          {
            _id: aptId,
            title: 'Vinhomes Central Park',
            gallery: ['https://cdn.example.com/v1.jpg'],
          },
        ],
      })

    repository.find.mockResolvedValue([
      application({
        apartmentId: aptId.toHexString(),
        landlordId: 'landlord-1',
        status: 'accepted',
        provisioningStatus: 'ready',
        contractId: contractId.toHexString(),
      }),
    ])

    const result = await service.getReceived('landlord-1', {
      page: 1,
      limit: 20,
    })

    expect(contractsService.findByUser).toHaveBeenCalledTimes(1)
    expect(contractsService.findByUser).toHaveBeenCalledWith('landlord-1')
    expect(apartmentRepository.find).toHaveBeenCalledTimes(1)
    expect(result.items[0]?.contractHandoff?.contractStatus).toBe('active')
    expect(result.items[0]?.contractHandoff?.signedByTenant).toBe(true)
    expect(result.items[0]?.apartmentTitle).toBe('Vinhomes Central Park')
    expect(result.items[0]?.apartmentThumbnail).toBe(
      'https://cdn.example.com/v1.jpg'
    )
  })
})
