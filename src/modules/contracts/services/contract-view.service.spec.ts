import { Test, TestingModule } from '@nestjs/testing'
import { getRepositoryToken } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { ObjectId } from 'mongodb'
import { ForbiddenException } from '@nestjs/common'
import { ContractViewService } from './contract-view.service'
import { Contract } from '../schemas/contract.schema'
import { DepositAgreement } from '../schemas/deposit-agreement.schema'
import { KycService } from '../../users/services/kyc.service'
import type { KycRecord } from '../../users/schemas/user.schema'
import { LedgerAuditQueryService } from '../../fabric/services/ledger-audit-query.service'
import { ContractArtifactService } from './contract-artifact.service'
import { Payment } from '../../payments/schemas/payment.schema'

describe('ContractViewService', () => {
  let service: ContractViewService
  let contractRepo: jest.Mocked<Repository<Contract>>
  let depositAgreementRepo: jest.Mocked<Repository<DepositAgreement>>
  let kycService: jest.Mocked<KycService>
  let artifactService: { resolveCanonicalArtifact: jest.Mock }
  let ledgerQueryService: { getContractEvents: jest.Mock }
  let paymentRepo: { find: jest.Mock }

  const validContractId = new ObjectId().toString()

  const mockContract: Partial<Contract> = {
    _id: new ObjectId(validContractId),
    contractCode: 'CT-2026-VIEW',
    propertyId: 'prop-1',
    propertyTitle: 'Căn hộ Masteri Thảo Điền',
    tenantId: 'user-tenant-1',
    tenantName: 'Nguyễn Văn Thuê',
    tenantCccd: '079123456789',
    landlordId: 'user-landlord-1',
    landlordName: 'Trần Thị Chủ',
    landlordCccd: '079987654321',
    monthlyRent: 15000000,
    deposit: 30000000,
    paymentDay: 5,
    status: 'awaiting-signature',
    contentLockedHash: 'mock-locked-sha256-hash',
    contentLockedAt: new Date('2026-09-14T08:00:00Z'),
    contentRevision: 1,
    depositPaidAt: new Date('2026-09-14T07:30:00Z'),
    signedByTenant: false,
    signedByLandlord: false,
    configStatus: null,
  }

  beforeEach(async () => {
    const mockContractRepo = {
      findOne: jest.fn(),
    }
    const mockDepositRepo = {
      findOne: jest.fn(),
    }
    const mockKycService = {
      findByUserId: jest.fn(),
    }
    const mockLedgerQueryService = {
      getContractEvents: jest.fn().mockResolvedValue([]),
    }
    const mockArtifactService = {
      resolveCanonicalArtifact: jest.fn().mockResolvedValue({}),
    }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ContractViewService,
        {
          provide: getRepositoryToken(Contract),
          useValue: mockContractRepo,
        },
        {
          provide: getRepositoryToken(DepositAgreement),
          useValue: mockDepositRepo,
        },
        {
          provide: KycService,
          useValue: mockKycService,
        },
        {
          provide: LedgerAuditQueryService,
          useValue: mockLedgerQueryService,
        },
        {
          provide: ContractArtifactService,
          useValue: mockArtifactService,
        },
        {
          provide: getRepositoryToken(Payment),
          useValue: { find: jest.fn().mockResolvedValue([]) },
        },
      ],
    }).compile()

    service = module.get<ContractViewService>(ContractViewService)
    contractRepo = module.get(getRepositoryToken(Contract))
    depositAgreementRepo = module.get(getRepositoryToken(DepositAgreement))
    kycService = module.get(KycService)
    artifactService = module.get(ContractArtifactService)
    ledgerQueryService = module.get(LedgerAuditQueryService)
    paymentRepo = module.get(getRepositoryToken(Payment))
  })

  it('should return enriched ContractViewDto for authorized tenant and calculate eligible=true', async () => {
    contractRepo.findOne.mockResolvedValue(mockContract as Contract)
    kycService.findByUserId.mockImplementation((userId: string) => {
      if (userId === 'user-tenant-1') {
        return Promise.resolve({
          status: 'verified',
          idCardNumber: '079123456789',
        } as KycRecord)
      }
      return Promise.resolve({
        status: 'verified',
        idCardNumber: '079987654321',
      } as KycRecord)
    })

    const view = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )

    expect(view.contract.code).toBe('CT-2026-VIEW')
    expect(view.parties.tenant.maskedCccd).toBe('079***789')
    expect(view.parties.landlord.maskedCccd).toBe('079***321')
    expect(view.document.sections).toHaveLength(12)
    expect(view.actions.signingEligibility.eligible).toBe(true)
    expect(view.actions.signingEligibility.reasonCode).toBeNull()
  })

  it('exposes co-occupants and agreed utility rates in the commercial snapshot, and omits them for legacy contracts', async () => {
    kycService.findByUserId.mockResolvedValue({
      status: 'verified',
      idCardNumber: '079123456789',
    } as KycRecord)
    const occupants = [
      { fullName: 'Nguyễn Văn A', birthYear: 1995, relationship: 'Bạn' },
    ]
    const utilityRates = {
      electricityPerKwh: 3500,
      waterPerM3: 20000,
      serviceFeeMonthly: 200000,
    }
    contractRepo.findOne.mockResolvedValue({
      ...mockContract,
      occupants,
      utilityRates,
    } as unknown as Contract)
    const withData = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )
    expect(withData.contract.commercial.occupants).toEqual(occupants)
    expect(withData.contract.commercial.utilityRates).toEqual(utilityRates)

    contractRepo.findOne.mockResolvedValue(mockContract as Contract)
    const legacy = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )
    expect('occupants' in legacy.contract.commercial).toBe(false)
    expect('utilityRates' in legacy.contract.commercial).toBe(false)
  })

  it('shows the negotiated draft terms before the content is locked', async () => {
    kycService.findByUserId.mockResolvedValue({
      status: 'verified',
      idCardNumber: '079123456789',
    } as KycRecord)
    contractRepo.findOne.mockResolvedValue({
      ...mockContract,
      monthlyRent: 10_000_000,
      deposit: 10_000_000,
      startDate: new Date(2026, 10, 18),
      endDate: new Date(2027, 10, 18),
      commercialDraft: {
        monthlyRent: 8_000_000,
        deposit: 6_000_000,
        paymentDay: 1,
        latePenaltyRate: 0,
        terminationNoticeDays: 30,
        durationMonths: 3,
      },
      contentLockedAt: null,
      contentLockedHash: null,
      effectiveCommercial: null,
    } as unknown as Contract)
    const view = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )
    expect(view.contract.commercial.monthlyRent).toBe(8_000_000)
    expect(view.contract.commercial.deposit).toBe(6_000_000)
    // Thời hạn 3 tháng đã thương lượng kéo theo ngày kết thúc xem trước, dù cột gốc còn 12 tháng.
    expect(new Date(view.contract.endDate ?? '').getMonth()).toBe(1)
  })

  it('never reports a holding deposit larger than the agreed deposit', async () => {
    kycService.findByUserId.mockResolvedValue({
      status: 'verified',
      idCardNumber: '079123456789',
    } as KycRecord)
    contractRepo.findOne.mockResolvedValue({
      ...mockContract,
      deposit: 6_000_000,
      packageSnapshot: { resolvedHoldingDepositAmount: 10_000_000 },
    } as unknown as Contract)
    const view = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )
    expect(view.financialSummary?.holdingDeposit).toBeLessThanOrEqual(
      view.contract.commercial.deposit
    )
    expect(view.financialSummary?.securityTopUpAmount).toBe(0)
  })

  it('projects the current linked deposit agreement revision and hash for tenant consent', async () => {
    const agreementId = new ObjectId()
    contractRepo.findOne.mockResolvedValue({
      ...mockContract,
      depositAgreementId: agreementId.toHexString(),
      depositPaidAt: null,
    } as Contract)
    depositAgreementRepo.findOne.mockResolvedValue({
      _id: agreementId,
      agreementCode: 'DPA-2026-001',
      amount: 30000000,
      status: 'draft',
      tenantConsent: null,
      contentRevision: 3,
      contentHash: 'deposit-content-hash',
    } as DepositAgreement)
    kycService.findByUserId.mockResolvedValue({
      status: 'verified',
      idCardNumber: '079123456789',
    } as KycRecord)

    const view = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )

    expect(view.deposit).toEqual(
      expect.objectContaining({
        consentGiven: false,
        contentRevision: 3,
        contentHash: 'deposit-content-hash',
      })
    )
  })

  it('treats an agreement applied to lease security as a confirmed deposit', async () => {
    const agreementId = new ObjectId()
    contractRepo.findOne.mockResolvedValue({
      ...mockContract,
      depositAgreementId: agreementId.toHexString(),
      depositPaidAt: null,
    } as Contract)
    depositAgreementRepo.findOne.mockResolvedValue({
      _id: agreementId,
      agreementCode: 'DPA-2026-APPLIED',
      amount: 30000000,
      status: 'applied-to-lease-security',
      tenantConsent: {
        consentedAt: new Date('2026-09-14T07:00:00Z'),
        contentHash: 'deposit-content-hash',
      },
      contentRevision: 3,
      contentHash: 'deposit-content-hash',
      paidAt: new Date('2026-09-14T07:30:00Z'),
    } as DepositAgreement)
    kycService.findByUserId.mockResolvedValue({
      status: 'verified',
      idCardNumber: '079123456789',
    } as KycRecord)

    const view = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )

    expect(view.contract.executionPolicy.depositConfirmed).toBe(true)
    expect(view.actions.signingEligibility.eligible).toBe(true)
    expect(view.deposit?.status).toBe('transferred')
  })

  it('blocks SmartCA signing with ARTIFACT_NOT_LOCKED until the PDF artifact is locked', async () => {
    contractRepo.findOne.mockResolvedValue({
      ...mockContract,
      executionMethod: 'SMARTCA',
    } as Contract)
    kycService.findByUserId.mockResolvedValue({
      status: 'verified',
      idCardNumber: '079123456789',
    } as KycRecord)

    const view = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )

    expect(view.actions.signingEligibility).toEqual(
      expect.objectContaining({
        eligible: false,
        reasonCode: 'ARTIFACT_NOT_LOCKED',
      })
    )
  })

  it('enables deposit payment only after tenant consent on the linked agreement', async () => {
    const agreementId = new ObjectId()
    const agreement = {
      _id: agreementId,
      agreementCode: 'DPA-2026-PAY',
      amount: 30000000,
      contentRevision: 1,
      contentHash: 'deposit-content-hash',
    }
    contractRepo.findOne.mockResolvedValue({
      ...mockContract,
      status: 'draft',
      depositAgreementId: agreementId.toHexString(),
      depositPaidAt: null,
    } as Contract)
    kycService.findByUserId.mockResolvedValue(null)

    depositAgreementRepo.findOne.mockResolvedValue({
      ...agreement,
      status: 'draft',
      tenantConsent: null,
    } as DepositAgreement)
    const beforeConsent = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )

    depositAgreementRepo.findOne.mockResolvedValue({
      ...agreement,
      status: 'accepted',
      tenantConsent: {
        consentedAt: new Date('2026-09-14T07:00:00Z'),
        contentHash: 'deposit-content-hash',
      },
    } as DepositAgreement)
    const afterConsent = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )
    const landlordView = await service.getForActor(
      validContractId,
      'user-landlord-1',
      false
    )

    expect(beforeConsent.actions).toEqual(
      expect.objectContaining({
        canPayDeposit: false,
        paymentReasonCode: 'DEPOSIT_NOT_READY',
      })
    )
    expect(afterConsent.actions).toEqual(
      expect.objectContaining({ canPayDeposit: true, paymentReasonCode: null })
    )
    expect(landlordView.actions.canPayDeposit).toBe(false)
  })

  describe('canTerminate follows the signing and deposit state', () => {
    const terminateView = async (
      overrides: Partial<Contract>
    ): Promise<boolean[]> => {
      const agreementId = new ObjectId()
      contractRepo.findOne.mockResolvedValue({
        ...mockContract,
        depositAgreementId: agreementId.toHexString(),
        depositPaidAt: null,
        ...overrides,
      } as Contract)
      kycService.findByUserId.mockResolvedValue(null)
      depositAgreementRepo.findOne.mockResolvedValue({
        _id: agreementId,
        agreementCode: 'DPA-2026-TERM',
        amount: 30000000,
        contentRevision: 1,
        contentHash: 'deposit-content-hash',
        status: 'accepted',
        tenantConsent: null,
      } as DepositAgreement)
      const tenant = await service.getForActor(
        validContractId,
        'user-tenant-1',
        false
      )
      const landlord = await service.getForActor(
        validContractId,
        'user-landlord-1',
        false
      )
      return [tenant.actions.canTerminate, landlord.actions.canTerminate]
    }

    it('offers terminate to both parties once both signed, before the deposit', async () => {
      expect(
        await terminateView({
          status: 'fully-signed-pending-deposit',
          signedByTenant: true,
          signedByLandlord: true,
        })
      ).toEqual([true, true])
    })

    it('keeps it hidden while only one party signed (that is cancel territory)', async () => {
      expect(
        await terminateView({
          status: 'awaiting-signature',
          signedByTenant: true,
          signedByLandlord: false,
        })
      ).toEqual([false, false])
    })

    it('offers terminate on an active contract', async () => {
      expect(
        await terminateView({
          status: 'active',
          signedByTenant: true,
          signedByLandlord: true,
        })
      ).toEqual([true, true])
    })
  })

  describe('canCancel follows the signing state', () => {
    const agreementId = new ObjectId()
    const cancelView = async (
      overrides: Partial<Contract>
    ): Promise<boolean[]> => {
      contractRepo.findOne.mockResolvedValue({
        ...mockContract,
        status: 'awaiting-signature',
        depositAgreementId: agreementId.toHexString(),
        depositPaidAt: null,
        ...overrides,
      } as Contract)
      kycService.findByUserId.mockResolvedValue(null)
      depositAgreementRepo.findOne.mockResolvedValue({
        _id: agreementId,
        agreementCode: 'DPA-2026-CANCEL',
        amount: 30000000,
        contentRevision: 1,
        contentHash: 'deposit-content-hash',
        status: 'draft',
        tenantConsent: null,
      } as DepositAgreement)
      const tenant = await service.getForActor(
        validContractId,
        'user-tenant-1',
        false
      )
      const landlord = await service.getForActor(
        validContractId,
        'user-landlord-1',
        false
      )
      return [tenant.actions.canCancel, landlord.actions.canCancel]
    }

    it.each([
      ['nobody has signed', { signedByTenant: false, signedByLandlord: false }],
      [
        'only the tenant signed',
        { signedByTenant: true, signedByLandlord: false },
      ],
      [
        'only the landlord signed',
        { signedByTenant: false, signedByLandlord: true },
      ],
    ])('lets both parties cancel when %s', async (_name, signed) => {
      expect(await cancelView(signed as Partial<Contract>)).toEqual([
        true,
        true,
      ])
    })

    it('stops offering cancel once both parties have signed', async () => {
      expect(
        await cancelView({
          status: 'fully-signed-pending-deposit',
          signedByTenant: true,
          signedByLandlord: true,
        })
      ).toEqual([false, false])
    })
  })

  it('projects the same flow stages but role-specific nextActions for tenant, landlord and staff', async () => {
    const agreementId = new ObjectId()
    contractRepo.findOne.mockResolvedValue({
      ...mockContract,
      status: 'draft',
      contentLockedHash: null,
      contentLockedAt: null,
      depositAgreementId: agreementId.toHexString(),
      depositPaidAt: null,
      executionPolicySnapshot: {
        policyId: 'deposit-first',
        version: 1,
        strategy: 'DEPOSIT_FIRST' as never, // legacy snapshot
        hash: 'policy-hash',
      },
    } as unknown as Contract)
    depositAgreementRepo.findOne.mockResolvedValue({
      _id: agreementId,
      agreementCode: 'DPA-2026-FLOW',
      amount: 30000000,
      status: 'draft',
      tenantConsent: null,
      contentRevision: 1,
      contentHash: 'deposit-content-hash',
    } as DepositAgreement)
    kycService.findByUserId.mockImplementation((userId: string) =>
      Promise.resolve(
        userId === 'user-landlord-1'
          ? null
          : ({ status: 'verified', idCardNumber: '079123456789' } as KycRecord)
      )
    )

    const tenantView = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )
    const landlordView = await service.getForActor(
      validContractId,
      'user-landlord-1',
      false
    )
    const staffView = await service.getForActor(
      validContractId,
      'user-staff-1',
      true
    )

    expect(tenantView.flow).toEqual(
      expect.objectContaining({
        strategy: 'SIGN_FIRST',
        activeStage: 'document',
      })
    )
    expect(
      tenantView.flow?.stages.find(stage => stage.key === 'signing')?.blockers
    ).toEqual([{ code: 'KYC_NOT_VERIFIED', partyRole: 'landlord' }])
    expect(tenantView.flow?.nextActions).toContainEqual({
      action: 'CONSENT_DEPOSIT',
      actorRole: 'tenant',
      enabled: true,
      reasonCode: null,
      stage: 'deposit',
    })
    expect(landlordView.flow?.stages).toEqual(tenantView.flow?.stages)
    expect(
      landlordView.flow?.nextActions.map(item => item.action)
    ).not.toContain('CONSENT_DEPOSIT')
    expect(landlordView.flow?.nextActions).toContainEqual(
      expect.objectContaining({ action: 'COMPLETE_KYC', enabled: true })
    )
    expect(staffView.flow?.nextActions).toEqual([
      {
        action: 'LOCK_CONTENT',
        actorRole: 'staff',
        enabled: true,
        reasonCode: null,
        stage: 'document',
      },
    ])
  })

  it('hides the PAY_FEE action once the platform fee invoice is waived or paid', async () => {
    contractRepo.findOne.mockResolvedValue({
      ...mockContract,
      status: 'active',
      signedByTenant: true,
      signedByLandlord: true,
      feeSnapshot: {
        quote: [
          { payerRole: 'landlord', amount: 110000 },
          { payerRole: 'tenant', amount: 110000 },
        ],
      },
    } as unknown as Contract)
    kycService.findByUserId.mockResolvedValue({
      status: 'verified',
      idCardNumber: '079987654321',
    } as KycRecord)
    const payFee = async (): Promise<boolean> => {
      const view = await service.getForActor(
        validContractId,
        'user-landlord-1',
        false
      )
      return (view.flow?.nextActions ?? []).some(
        item => item.action === 'PAY_FEE'
      )
    }

    expect(await payFee()).toBe(true)

    paymentRepo.find.mockResolvedValue([
      {
        type: 'platform-fee',
        feeKind: 'LANDLORD_COMMISSION',
        status: 'waived',
      },
    ])
    expect(await payFee()).toBe(false)

    paymentRepo.find.mockResolvedValue([
      {
        type: 'platform-fee',
        feeKind: 'LANDLORD_COMMISSION',
        status: 'unpaid',
      },
    ])
    expect(await payFee()).toBe(true)
  })

  it('keeps a contract without a linked agreement compatible with null consent metadata', async () => {
    contractRepo.findOne.mockResolvedValue({
      ...mockContract,
      depositAgreementId: null,
      depositPaidAt: null,
    } as Contract)
    kycService.findByUserId.mockResolvedValue({
      status: 'verified',
      idCardNumber: '079123456789',
    } as KycRecord)

    const view = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )

    expect(view.deposit).toEqual(
      expect.objectContaining({
        contentRevision: null,
        contentHash: null,
      })
    )
  })

  it('projects SmartCA certificate evidence into both party view records', async () => {
    contractRepo.findOne.mockResolvedValue({
      ...mockContract,
      signedByTenant: true,
      signedByLandlord: true,
      tenantSignature: {
        signerId: 'user-tenant-1',
        role: 'tenant',
        signedAt: new Date('2026-09-15T09:00:00Z'),
        contentHash: 'tenant-hash',
        provider: 'smartca',
        providerTransactionId: 'sca-tenant-1',
        certificateSerial: 'cert-tenant-1',
        signatureAlgorithm: 'RSA-PSS-SHA256',
        signatureValueRef: 'sig-ref-tenant-1',
        providerStatus: 'signed',
        verifiedAt: new Date('2026-09-15T09:01:00Z'),
      },
      landlordSignature: {
        signerId: 'user-landlord-1',
        role: 'landlord',
        signedAt: new Date('2026-09-15T09:02:00Z'),
        contentHash: 'landlord-hash',
        provider: 'smartca',
        providerTransactionId: 'sca-landlord-1',
        certificateSerial: 'cert-landlord-1',
        signatureAlgorithm: 'RSA-PSS-SHA256',
        signatureValueRef: 'sig-ref-landlord-1',
        providerStatus: 'signed',
        verifiedAt: new Date('2026-09-15T09:03:00Z'),
      },
    } as Contract)
    kycService.findByUserId.mockResolvedValue({
      status: 'verified',
      idCardNumber: '079123456789',
    } as KycRecord)

    const view = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )

    expect(view.parties.tenant).toEqual(
      expect.objectContaining({
        provider: 'smartca',
        providerTransactionId: 'sca-tenant-1',
        certificateSerial: 'cert-tenant-1',
        signatureAlgorithm: 'RSA-PSS-SHA256',
        providerStatus: 'signed',
        verifiedAt: '2026-09-15T09:01:00.000Z',
      })
    )
    expect(view.parties.landlord).toEqual(
      expect.objectContaining({
        provider: 'smartca',
        providerTransactionId: 'sca-landlord-1',
        certificateSerial: 'cert-landlord-1',
        signatureValueRef: 'sig-ref-landlord-1',
      })
    )
  })

  it('resolves the stored canonical artifact before exposing a locked contract view', async () => {
    const artifactRef = {
      artifactId: new ObjectId().toHexString(),
      revision: 2,
      templateKey: 'lease-vn',
      templateVersion: 4,
      hashSchemaVersion: 1,
      artifactHash: mockContract.contentLockedHash,
      contentType: 'application/pdf' as const,
      lockedAt: mockContract.contentLockedAt as Date,
    }
    contractRepo.findOne.mockResolvedValue({
      ...mockContract,
      artifactRef,
    } as Contract)
    kycService.findByUserId.mockResolvedValue({
      status: 'verified',
      idCardNumber: '079123456789',
    } as KycRecord)

    const view = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )

    expect(artifactService.resolveCanonicalArtifact).toHaveBeenCalledWith(
      expect.objectContaining({ artifactRef })
    )
    expect(view.document.canonicalArtifact).toEqual(
      expect.objectContaining({
        artifactId: artifactRef.artifactId,
        revision: artifactRef.revision,
        artifactHash: artifactRef.artifactHash,
      })
    )
  })

  describe('artifact verification cache', () => {
    const lockedContract = (): Contract => {
      const artifactRef = {
        artifactId: new ObjectId().toHexString(),
        revision: 1,
        templateKey: 'lease-vn',
        templateVersion: 1,
        hashSchemaVersion: 1,
        artifactHash: mockContract.contentLockedHash,
        contentType: 'application/pdf' as const,
        lockedAt: mockContract.contentLockedAt as Date,
      }
      return { ...mockContract, artifactRef } as Contract
    }

    it('does not re-download the artifact for repeated views of the same locked artifact', async () => {
      contractRepo.findOne.mockResolvedValue(lockedContract())
      kycService.findByUserId.mockResolvedValue({
        status: 'verified',
        idCardNumber: '079123456789',
      } as KycRecord)

      const first = await service.getForActor(
        validContractId,
        'user-tenant-1',
        false
      )
      const second = await service.getForActor(
        validContractId,
        'user-tenant-1',
        false
      )

      expect(artifactService.resolveCanonicalArtifact).toHaveBeenCalledTimes(1)
      expect(first.actions.canDownloadArtifact).toBe(true)
      expect(second.actions.canDownloadArtifact).toBe(true)
    })

    it('never caches a failed verification and checks again on the next view', async () => {
      contractRepo.findOne.mockResolvedValue(lockedContract())
      kycService.findByUserId.mockResolvedValue({
        status: 'verified',
        idCardNumber: '079123456789',
      } as KycRecord)
      artifactService.resolveCanonicalArtifact
        .mockRejectedValueOnce(new Error('storage down'))
        .mockResolvedValueOnce({})

      const failed = await service.getForActor(
        validContractId,
        'user-tenant-1',
        false
      )
      const recovered = await service.getForActor(
        validContractId,
        'user-tenant-1',
        false
      )

      expect(failed.actions.canDownloadArtifact).toBe(false)
      expect(recovered.actions.canDownloadArtifact).toBe(true)
      expect(artifactService.resolveCanonicalArtifact).toHaveBeenCalledTimes(2)
    })
  })

  it('should throw ForbiddenException if actor is neither tenant, landlord, nor staff', async () => {
    contractRepo.findOne.mockResolvedValue(mockContract as Contract)

    await expect(
      service.getForActor(validContractId, 'intruder-user', false)
    ).rejects.toThrow(ForbiddenException)
  })

  it('should return eligible=false with KYC_NOT_VERIFIED if tenant KYC is not verified', async () => {
    contractRepo.findOne.mockResolvedValue(mockContract as Contract)
    kycService.findByUserId.mockImplementation((userId: string) => {
      if (userId === 'user-tenant-1') {
        return Promise.resolve({
          status: 'pending',
          idCardNumber: '079123456789',
        } as KycRecord)
      }
      return Promise.resolve({
        status: 'verified',
        idCardNumber: '079987654321',
      } as KycRecord)
    })

    const view = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )

    expect(view.actions.signingEligibility.eligible).toBe(false)
    expect(view.actions.signingEligibility.reasonCode).toBe('KYC_NOT_VERIFIED')
  })
  it('should stay eligible to sign when the deposit is unpaid (sign-first)', async () => {
    const unpaidContract = {
      ...mockContract,
      depositPaidAt: null,
    }
    contractRepo.findOne.mockResolvedValue(unpaidContract as Contract)
    kycService.findByUserId.mockResolvedValue({
      status: 'verified',
      idCardNumber: '079123456789',
    } as KycRecord)

    const view = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )

    expect(view.actions.signingEligibility.eligible).toBe(true)
    expect(view.actions.signingEligibility.reasonCode).toBeNull()
  })

  it('should return eligible=false with ALREADY_SIGNED if participant already signed', async () => {
    const signedContract = {
      ...mockContract,
      signedByTenant: true,
    }
    contractRepo.findOne.mockResolvedValue(signedContract as Contract)
    kycService.findByUserId.mockResolvedValue({
      status: 'verified',
      idCardNumber: '079123456789',
    } as KycRecord)

    const view = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )

    expect(view.actions.signingEligibility.eligible).toBe(false)
    expect(view.actions.signingEligibility.reasonCode).toBe('ALREADY_SIGNED')
  })

  it('should return eligible=false with CONTENT_NOT_LOCKED if content is unlocked', async () => {
    const unlockedContract = {
      ...mockContract,
      contentLockedHash: null,
      contentLockedAt: null,
    }
    contractRepo.findOne.mockResolvedValue(unlockedContract as Contract)
    kycService.findByUserId.mockResolvedValue({
      status: 'verified',
      idCardNumber: '079123456789',
    } as KycRecord)

    const view = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )

    expect(view.actions.signingEligibility.eligible).toBe(false)
    expect(view.actions.signingEligibility.reasonCode).toBe(
      'CONTENT_NOT_LOCKED'
    )
  })

  it('projects truthful confirmed-fabric ledger summary with onChainValid=null', async () => {
    const confirmedContract = {
      ...mockContract,
      status: 'active',
      ledgerStatus: 'confirmed',
      ledgerNetworkMode: 'fabric' as const,
      blockchainAddress: 'tx-fabric-real-999',
      ledgerRecordedAt: new Date('2026-09-14T10:00:00Z'),
    }
    contractRepo.findOne.mockResolvedValue(confirmedContract as Contract)
    kycService.findByUserId.mockResolvedValue({
      status: 'verified',
      idCardNumber: '079123456789',
    } as KycRecord)

    const view = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )

    expect(view.ledger.networkMode).toBe('fabric')
    expect(view.ledger.status).toBe('confirmed-fabric')
    expect(view.ledger.txHash).toBe('tx-fabric-real-999')
    expect(view.ledger.onChainValid).toBeNull()
  })

  it('projects pending ledger status without claiming confirmation when outbox is pending', async () => {
    const pendingContract = {
      ...mockContract,
      status: 'active',
      ledgerStatus: 'pending',
      ledgerNetworkMode: null,
      blockchainAddress: null,
    }
    contractRepo.findOne.mockResolvedValue(pendingContract as Contract)
    kycService.findByUserId.mockResolvedValue({
      status: 'verified',
      idCardNumber: '079123456789',
    } as KycRecord)

    const view = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )

    expect(view.ledger.status).toBe('pending')
    expect(view.ledger.txHash).toBeNull()
    expect(view.ledger.onChainValid).toBeNull()
    expect(view.ledger.connectionState).toBeDefined()
  })

  it('projects failed ledger status as failed-terminal when the latest event is not retryable', async () => {
    const failedContract = {
      ...mockContract,
      status: 'active',
      ledgerStatus: 'failed',
      ledgerNetworkMode: 'fabric' as const,
      blockchainAddress: null,
    }
    contractRepo.findOne.mockResolvedValue(failedContract as Contract)
    kycService.findByUserId.mockResolvedValue({
      status: 'verified',
      idCardNumber: '079123456789',
    } as KycRecord)
    ledgerQueryService.getContractEvents.mockResolvedValue([
      {
        id: 'outbox-failed',
        category: 'ledger',
        eventType: 'contract.activated',
        status: 'failed',
        occurredAt: new Date().toISOString(),
        actorRole: 'system',
        networkMode: 'fabric',
        txHash: null,
        blockNumber: null,
        retryable: false,
        displayCode: 'LEDGER_FAILED',
        description: 'Cần retry thủ công',
      },
    ])

    const view = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )

    expect(view.ledger.status).toBe('failed-terminal')
  })

  it('exposes canEditContent=true and canLockContent=true for staff on unlocked draft contracts', async () => {
    const draftContract = {
      ...mockContract,
      status: 'draft',
      contentLockedHash: null,
      contentLockedAt: null,
      editorContent: { type: 'doc', content: [{ type: 'paragraph' }] },
    }
    contractRepo.findOne.mockResolvedValue(draftContract as Contract)
    kycService.findByUserId.mockResolvedValue({
      status: 'verified',
      idCardNumber: '079123456789',
    } as KycRecord)

    const view = await service.getForActor(
      validContractId,
      'staff-admin-id',
      true
    )

    expect(view.actions.canEditContent).toBe(true)
    expect(view.actions.canLockContent).toBe(true)
  })

  it('denies canEditContent and canLockContent for participant tenant', async () => {
    contractRepo.findOne.mockResolvedValue(mockContract as Contract)
    kycService.findByUserId.mockResolvedValue({
      status: 'verified',
      idCardNumber: '079123456789',
    } as KycRecord)

    const view = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )

    expect(view.actions.canEditContent).toBe(false)
    expect(view.actions.canLockContent).toBe(false)
  })

  it('exposes canEditContent=true and canLockContent=true for landlord on unlocked draft contracts', async () => {
    const draftContract = {
      ...mockContract,
      status: 'draft',
      contentLockedHash: null,
      contentLockedAt: null,
      landlordId: 'user-landlord-1',
    }
    contractRepo.findOne.mockResolvedValue(draftContract as Contract)
    kycService.findByUserId.mockResolvedValue({
      status: 'verified',
      idCardNumber: '079123456789',
    } as KycRecord)

    const view = await service.getForActor(
      validContractId,
      'user-landlord-1',
      false
    )

    expect(view.actions.canEditContent).toBe(true)
    expect(view.actions.canLockContent).toBe(true)
  })

  it('returns the full handover record (inventory, discrepancies, deadline, completion reason) to the parties', async () => {
    contractRepo.findOne.mockResolvedValue({
      ...mockContract,
      status: 'active',
    } as unknown as Contract)
    const handover = {
      revision: 2,
      handedOverAt: new Date('2030-02-01T09:00:00.000Z'),
      meterReadings: { electricity: 120, water: 125 },
      keyCount: 1,
      inventoryReference: null,
      inventoryItems: [
        { name: 'Sofa', quantity: 1, condition: 'good', note: null },
      ],
      discrepancies: [
        { revision: 1, note: 'Nước 125', at: new Date('2030-02-02') },
      ],
      responseDueAt: new Date('2030-02-05T10:00:00.000Z'),
      completionReason: 'tenant-no-response',
      notes: null,
      handoverHash: 'a'.repeat(64),
      recordedBy: 'user-landlord-1',
      tenantConfirmation: null,
      landlordConfirmation: { at: new Date(), hash: 'a'.repeat(64) },
      discrepancyNote: null,
      completedAt: new Date('2030-02-05T11:00:00.000Z'),
    }
    Reflect.set(service, 'settlementRepository', {
      findOne: jest.fn().mockResolvedValue({
        _id: new ObjectId(),
        status: 'paid',
        total: 8_000_000,
        dueAt: new Date('2030-01-29T00:00:00.000Z'),
        statementHash: 'b'.repeat(64),
        lines: [{ kind: 'FIRST_RENT', amount: 8_000_000, paymentId: 'p1' }],
        handover,
      }),
    })

    const view = await service.getForActor(
      validContractId,
      'user-tenant-1',
      false
    )

    expect(view.settlement?.handover).toMatchObject({
      inventoryItems: handover.inventoryItems,
      discrepancies: handover.discrepancies,
      responseDueAt: handover.responseDueAt,
      completionReason: 'tenant-no-response',
    })
  })
})
