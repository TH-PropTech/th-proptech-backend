import { describe, expect, it } from 'vitest'
import {
  SELF_LEASE_CLEANUP_REASON_CODE,
  assertConfirmDbMatches,
  buildRollbackSnapshot,
  parseCliArgs,
  selectSelfLeaseApplications,
  selectSelfLeaseContracts,
  selectUnpaidDepositAgreementsForContracts,
  shouldReleaseApartmentReservation,
  type ApartmentRecord,
  type ApplicationRecord,
  type ContractRecord,
  type DepositAgreementRecord,
} from './cleanup-self-lease-records.util'

describe('cleanup-self-lease-records.util', () => {
  describe('selectSelfLeaseContracts', () => {
    it('selects open contracts where landlordId === tenantId', () => {
      const contracts: ContractRecord[] = [
        {
          _id: 'c1',
          contractCode: 'HD-001',
          propertyId: 'apt1',
          landlordId: 'u1',
          tenantId: 'u1',
          status: 'draft',
        },
        {
          _id: 'c2',
          contractCode: 'HD-002',
          propertyId: 'apt2',
          landlordId: 'u1',
          tenantId: 'u1',
          status: 'active',
        },
        {
          _id: 'c3',
          contractCode: 'HD-003',
          propertyId: 'apt3',
          landlordId: 'u1',
          tenantId: 'u1',
          status: 'awaiting-signature',
        },
        {
          _id: 'c4',
          contractCode: 'HD-004',
          propertyId: 'apt4',
          landlordId: 'u1',
          tenantId: 'u2',
          status: 'active',
        },
      ]

      const result = selectSelfLeaseContracts(contracts)
      expect(result.map(c => c._id)).toEqual(['c1', 'c2', 'c3'])
    })

    it('skips completed, terminated, and cancelled contracts (idempotent)', () => {
      const contracts: ContractRecord[] = [
        {
          _id: 'c-completed',
          contractCode: 'HD-101',
          propertyId: 'apt1',
          landlordId: 'u1',
          tenantId: 'u1',
          status: 'completed',
        },
        {
          _id: 'c-terminated',
          contractCode: 'HD-102',
          propertyId: 'apt1',
          landlordId: 'u1',
          tenantId: 'u1',
          status: 'terminated',
        },
        {
          _id: 'c-cancelled',
          contractCode: 'HD-103',
          propertyId: 'apt1',
          landlordId: 'u1',
          tenantId: 'u1',
          status: 'cancelled',
        },
      ]

      expect(selectSelfLeaseContracts(contracts)).toEqual([])
    })
  })

  describe('selectSelfLeaseApplications', () => {
    it('selects pending and accepted applications where tenantId equals apartment landlordId', () => {
      const apartmentLandlordById = new Map<string, string>([
        ['apt1', 'landlord-1'],
        ['apt2', 'landlord-2'],
      ])

      const applications: ApplicationRecord[] = [
        {
          _id: 'app-pending-self',
          apartmentId: 'apt1',
          landlordId: 'landlord-1',
          tenantId: 'landlord-1',
          status: 'pending',
        },
        {
          _id: 'app-accepted-self',
          apartmentId: 'apt1',
          landlordId: 'landlord-1',
          tenantId: 'landlord-1',
          status: 'accepted',
        },
        {
          _id: 'app-rejected-self',
          apartmentId: 'apt1',
          landlordId: 'landlord-1',
          tenantId: 'landlord-1',
          status: 'rejected',
        },
        {
          _id: 'app-normal-tenant',
          apartmentId: 'apt2',
          landlordId: 'landlord-2',
          tenantId: 'tenant-99',
          status: 'pending',
        },
      ]

      const result = selectSelfLeaseApplications(
        applications,
        apartmentLandlordById
      )
      expect(result.map(a => a._id)).toEqual([
        'app-pending-self',
        'app-accepted-self',
      ])
    })

    it('uses apartment landlordId as source of truth when application landlordId differs or is missing', () => {
      const apartmentLandlordById = new Map<string, string>([
        ['apt1', 'real-landlord'],
      ])
      const applications: ApplicationRecord[] = [
        {
          _id: 'app-1',
          apartmentId: 'apt1',
          landlordId: 'stale-landlord',
          tenantId: 'real-landlord',
          status: 'pending',
        },
      ]

      const result = selectSelfLeaseApplications(
        applications,
        apartmentLandlordById
      )
      expect(result.map(a => a._id)).toEqual(['app-1'])
    })
  })

  describe('selectUnpaidDepositAgreementsForContracts', () => {
    it('selects only unpaid deposit agreements linked to selected contracts', () => {
      const contracts: ContractRecord[] = [
        {
          _id: 'c1',
          contractCode: 'HD-001',
          propertyId: 'apt1',
          landlordId: 'u1',
          tenantId: 'u1',
          status: 'deposit-pending',
          rentalApplicationId: 'app1',
          depositAgreementId: 'dep1',
        },
        {
          _id: 'c2',
          contractCode: 'HD-002',
          propertyId: 'apt2',
          landlordId: 'u1',
          tenantId: 'u1',
          status: 'active',
          rentalApplicationId: 'app2',
          depositAgreementId: 'dep2',
        },
      ]
      const agreements: DepositAgreementRecord[] = [
        {
          _id: 'dep1',
          agreementCode: 'DEP-001',
          applicationId: 'app1',
          status: 'payment-pending',
        },
        {
          _id: 'dep2',
          agreementCode: 'DEP-002',
          applicationId: 'app2',
          status: 'paid',
        },
        {
          _id: 'dep3',
          agreementCode: 'DEP-003',
          applicationId: 'app-other',
          status: 'draft',
        },
      ]

      const result = selectUnpaidDepositAgreementsForContracts(
        contracts,
        agreements
      )
      expect(result.map(d => d._id)).toEqual(['dep1'])
    })
  })

  describe('shouldReleaseApartmentReservation', () => {
    it('returns true when apartment is reserved for the contract application or contractId', () => {
      const apt: ApartmentRecord = {
        _id: 'apt1',
        title: 'Can ho A',
        landlordId: 'u1',
        rentalReservation: {
          applicationId: 'app1',
          contractId: null,
        },
      }
      const contract: ContractRecord = {
        _id: 'c1',
        contractCode: 'HD-001',
        propertyId: 'apt1',
        landlordId: 'u1',
        tenantId: 'u1',
        status: 'awaiting-signature',
        rentalApplicationId: 'app1',
      }

      expect(shouldReleaseApartmentReservation(apt, contract)).toBe(true)
    })

    it('returns false when apartment is reserved for another application', () => {
      const apt: ApartmentRecord = {
        _id: 'apt1',
        title: 'Can ho A',
        landlordId: 'u1',
        rentalReservation: {
          applicationId: 'other-app',
          contractId: null,
        },
      }
      const contract: ContractRecord = {
        _id: 'c1',
        contractCode: 'HD-001',
        propertyId: 'apt1',
        landlordId: 'u1',
        tenantId: 'u1',
        status: 'awaiting-signature',
        rentalApplicationId: 'app1',
      }

      expect(shouldReleaseApartmentReservation(apt, contract)).toBe(false)
    })
  })

  describe('buildRollbackSnapshot', () => {
    it('builds a complete rollback snapshot preserving previous fields', () => {
      const contracts: ContractRecord[] = [
        {
          _id: 'c1',
          contractCode: 'HD-001',
          propertyId: 'apt1',
          landlordId: 'u1',
          tenantId: 'u1',
          status: 'awaiting-signature',
          rentalApplicationId: 'app1',
          cancelledAt: null,
          terminationReasonCode: null,
        },
      ]
      const agreements: DepositAgreementRecord[] = [
        {
          _id: 'dep1',
          agreementCode: 'DEP-001',
          applicationId: 'app1',
          status: 'accepted',
        },
      ]
      const applications: ApplicationRecord[] = [
        {
          _id: 'app-pending',
          apartmentId: 'apt1',
          landlordId: 'u1',
          tenantId: 'u1',
          status: 'pending',
          reasonCode: null,
        },
        {
          _id: 'app-accepted',
          apartmentId: 'apt1',
          landlordId: 'u1',
          tenantId: 'u1',
          status: 'accepted',
          reasonCode: 'OK',
        },
      ]
      const apartments: ApartmentRecord[] = [
        {
          _id: 'apt1',
          title: 'Can ho A',
          landlordId: 'u1',
          rentalReservation: {
            applicationId: 'app1',
            contractId: null,
          },
        },
      ]

      const snapshot = buildRollbackSnapshot({
        dbName: 'th_proptech_staging',
        generatedAt: '2026-12-13T07:30:00.000Z',
        contracts,
        depositAgreements: agreements,
        applications,
        apartments,
      })

      expect(snapshot).toEqual({
        version: 1,
        generatedAt: '2026-12-13T07:30:00.000Z',
        dbName: 'th_proptech_staging',
        reasonCode: SELF_LEASE_CLEANUP_REASON_CODE,
        contracts: [
          {
            _id: 'c1',
            contractCode: 'HD-001',
            propertyId: 'apt1',
            rentalApplicationId: 'app1',
            previousStatus: 'awaiting-signature',
            previousCancelledAt: null,
            previousTerminationReasonCode: null,
          },
        ],
        depositAgreements: [
          {
            _id: 'dep1',
            agreementCode: 'DEP-001',
            applicationId: 'app1',
            previousStatus: 'accepted',
          },
        ],
        applications: [
          {
            _id: 'app-pending',
            apartmentId: 'apt1',
            previousStatus: 'pending',
            previousReasonCode: null,
          },
        ],
        apartmentReservations: [
          {
            apartmentId: 'apt1',
            applicationId: 'app1',
            contractId: null,
          },
        ],
      })
    })
  })

  describe('parseCliArgs & assertConfirmDbMatches', () => {
    it('defaults to dry-run mode', () => {
      expect(parseCliArgs([])).toEqual({
        mode: 'dry-run',
        confirmDb: undefined,
        fromFile: undefined,
      })
    })

    it('requires --confirm-db for --apply', () => {
      expect(() => parseCliArgs(['--apply'])).toThrow(/--confirm-db/)
      expect(parseCliArgs(['--apply', '--confirm-db=staging_db'])).toEqual({
        mode: 'apply',
        confirmDb: 'staging_db',
        fromFile: undefined,
      })
    })

    it('requires --from for --rollback', () => {
      expect(() => parseCliArgs(['--rollback'])).toThrow(/--from/)
      expect(
        parseCliArgs(['--rollback', '--from=cleanup-self-lease-123.json'])
      ).toEqual({
        mode: 'rollback',
        confirmDb: undefined,
        fromFile: 'cleanup-self-lease-123.json',
      })
    })

    it('rejects combining --apply and --rollback', () => {
      expect(() =>
        parseCliArgs([
          '--apply',
          '--rollback',
          '--confirm-db=db',
          '--from=file.json',
        ])
      ).toThrow()
    })

    it('validates connected dbName against --confirm-db', () => {
      expect(() => assertConfirmDbMatches('wrong_db', 'actual_db')).toThrow(
        /actual_db/
      )
      expect(() =>
        assertConfirmDbMatches('actual_db', 'actual_db')
      ).not.toThrow()
    })
  })
})
