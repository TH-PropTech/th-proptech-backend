import { ObjectId } from 'mongodb'
import { LedgerProjectionService } from './ledger-projection.service'
import { LedgerOutbox } from '../schemas/ledger-outbox.schema'

describe('LedgerProjectionService', () => {
  let service: LedgerProjectionService
  let contractRepo: {
    findOne: jest.Mock
    save: jest.Mock
  }
  let depositRepo: {
    findOne: jest.Mock
    save: jest.Mock
  }
  let paymentRepo: {
    findOne: jest.Mock
    save: jest.Mock
  }

  beforeEach(() => {
    contractRepo = {
      findOne: jest.fn(),
      save: jest.fn(doc => Promise.resolve(doc)),
    }
    depositRepo = {
      findOne: jest.fn(),
      save: jest.fn(doc => Promise.resolve(doc)),
    }
    paymentRepo = {
      findOne: jest.fn(),
      save: jest.fn(doc => Promise.resolve(doc)),
    }
    service = new LedgerProjectionService(
      contractRepo as never,
      depositRepo as never,
      paymentRepo as never
    )
  })

  it('projects contract activation confirmation to Contract entity', async () => {
    const contractId = new ObjectId()
    const contract = {
      _id: contractId,
      blockchainAddress: null,
      ledgerStatus: null,
      ledgerNetworkMode: null,
      ledgerRecordedAt: null,
    }
    contractRepo.findOne.mockResolvedValue(contract)

    const event = {
      _id: new ObjectId(),
      aggregateType: 'contract',
      aggregateId: contractId.toHexString(),
      eventType: 'contract.activated',
    } as LedgerOutbox

    await service.projectResult(event, {
      txHash: 'fabric-tx-contract-1',
      blockNumber: null,
      networkMode: 'fabric',
    })

    expect(contractRepo.findOne).toHaveBeenCalledWith({
      where: { _id: contractId },
    })
    expect(contractRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        blockchainAddress: 'fabric-tx-contract-1',
        ledgerStatus: 'confirmed',
        ledgerNetworkMode: 'fabric',
      })
    )
  })

  it('projects deposit paid confirmation to DepositAgreement entity', async () => {
    const depositId = new ObjectId()
    const deposit = {
      _id: depositId,
      depositLedgerTxId: null,
      ledgerStatus: null,
      ledgerRecordedAt: null,
    }
    depositRepo.findOne.mockResolvedValue(deposit)

    const event = {
      _id: new ObjectId(),
      aggregateType: 'deposit',
      aggregateId: depositId.toHexString(),
      eventType: 'deposit.paid',
    } as LedgerOutbox

    await service.projectResult(event, {
      txHash: 'fabric-tx-deposit-1',
      networkMode: 'fabric',
    })

    expect(depositRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        depositLedgerTxId: 'fabric-tx-deposit-1',
        ledgerStatus: 'confirmed',
      })
    )
  })

  it('projects payment paid confirmation to Payment entity', async () => {
    const paymentId = new ObjectId()
    const payment = {
      _id: paymentId,
      txHash: null,
      ledgerStatus: null,
      ledgerNetworkMode: null,
      ledgerRecordedAt: null,
    }
    paymentRepo.findOne.mockResolvedValue(payment)

    const event = {
      _id: new ObjectId(),
      aggregateType: 'payment',
      aggregateId: paymentId.toHexString(),
      eventType: 'payment.paid',
    } as LedgerOutbox

    await service.projectResult(event, {
      txHash: 'fabric-tx-payment-1',
      networkMode: 'fabric',
    })

    expect(paymentRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        txHash: 'fabric-tx-payment-1',
        ledgerStatus: 'confirmed',
        ledgerNetworkMode: 'fabric',
      })
    )
  })

  it('projects terminal failure to contract, deposit and payment read models', async () => {
    const contractId = new ObjectId()
    const depositId = new ObjectId()
    const paymentId = new ObjectId()
    const contract = { _id: contractId, ledgerStatus: 'pending' }
    const deposit = { _id: depositId, ledgerStatus: 'pending' }
    const payment = { _id: paymentId, ledgerStatus: 'pending' }
    contractRepo.findOne.mockResolvedValue(contract)
    depositRepo.findOne.mockResolvedValue(deposit)
    paymentRepo.findOne.mockResolvedValue(payment)

    await service.projectFailure({
      aggregateType: 'contract',
      aggregateId: contractId.toHexString(),
    })
    await service.projectFailure({
      aggregateType: 'deposit',
      aggregateId: depositId.toHexString(),
    })
    await service.projectFailure({
      aggregateType: 'payment',
      aggregateId: paymentId.toHexString(),
    })

    expect(contract.ledgerStatus).toBe('failed')
    expect(deposit.ledgerStatus).toBe('failed')
    expect(payment.ledgerStatus).toBe('failed')
    expect(contractRepo.save).toHaveBeenCalledWith(contract)
    expect(depositRepo.save).toHaveBeenCalledWith(deposit)
    expect(paymentRepo.save).toHaveBeenCalledWith(payment)
  })

  it('handles missing or unsupported aggregate gracefully without error', async () => {
    const event = {
      _id: new ObjectId(),
      aggregateType: 'unknown',
      aggregateId: new ObjectId().toHexString(),
      eventType: 'custom.event',
    } as LedgerOutbox

    await expect(
      service.projectResult(event, { txHash: 'tx-1' })
    ).resolves.not.toThrow()
    expect(contractRepo.save).not.toHaveBeenCalled()
  })

  it('throws error when repository save fails so outbox can retain retryable state', async () => {
    const contractId = new ObjectId()
    contractRepo.findOne.mockResolvedValue({ _id: contractId })
    contractRepo.save.mockRejectedValue(new Error('Mongo network timeout'))

    const event = {
      _id: new ObjectId(),
      aggregateType: 'contract',
      aggregateId: contractId.toHexString(),
      eventType: 'contract.activated',
    } as LedgerOutbox

    await expect(
      service.projectResult(event, {
        txHash: 'fabric-tx-fail',
        networkMode: 'fabric',
      })
    ).rejects.toThrow('Mongo network timeout')
  })

  describe('end-of-lease evidence (statement, refund, move-out handover)', () => {
    let statementRepo: { findOne: jest.Mock; save: jest.Mock }
    let handoverRepo: { findOne: jest.Mock; save: jest.Mock }
    let eolService: LedgerProjectionService
    const pending = (): {
      manifestVersion: number
      manifestHash: string
      ledgerStatus: 'pending'
      txHash: null
      blockNumber: null
      recordedAt: Date
    } => ({
      manifestVersion: 1,
      manifestHash: 'f'.repeat(64),
      ledgerStatus: 'pending' as const,
      txHash: null,
      blockNumber: null,
      recordedAt: new Date('2026-11-25T00:00:00.000Z'),
    })
    const outbox = (
      aggregateType: string,
      id: ObjectId,
      eventType: string
    ): LedgerOutbox =>
      ({
        _id: new ObjectId(),
        aggregateType,
        aggregateId: id.toHexString(),
        eventType,
      }) as LedgerOutbox

    beforeEach(() => {
      statementRepo = {
        findOne: jest.fn(),
        save: jest.fn(doc => Promise.resolve(doc)),
      }
      handoverRepo = {
        findOne: jest.fn(),
        save: jest.fn(doc => Promise.resolve(doc)),
      }
      eolService = new LedgerProjectionService(
        contractRepo as never,
        depositRepo as never,
        paymentRepo as never,
        undefined,
        undefined,
        undefined,
        statementRepo as never,
        handoverRepo as never
      )
    })

    it('confirms a deposit statement on Fabric and in simulation', async () => {
      const id = new ObjectId()
      const statement = { _id: id, evidence: pending() }
      statementRepo.findOne.mockResolvedValue(statement)
      const event = outbox(
        'deposit-statement',
        id,
        'deposit-statement.submitted'
      )

      await eolService.projectResult(event, {
        txHash: 'tx-1',
        blockNumber: 7,
        networkMode: 'fabric',
      })
      expect(statement.evidence).toMatchObject({
        ledgerStatus: 'confirmed-fabric',
        txHash: 'tx-1',
        blockNumber: 7,
      })

      await eolService.projectResult(event, {
        txHash: 'sim',
        networkMode: 'simulation',
      })
      expect(statement.evidence).toMatchObject({
        ledgerStatus: 'confirmed-simulation',
        txHash: null,
      })
      expect(statementRepo.save).toHaveBeenCalledTimes(2)
    })

    it('updates only the refund named by the eventType suffix', async () => {
      const id = new ObjectId()
      const statement = {
        _id: id,
        refunds: [
          { id: 'r-1', evidence: pending() },
          { id: 'r-2', evidence: pending() },
        ],
      }
      statementRepo.findOne.mockResolvedValue(statement)

      await eolService.projectResult(
        outbox('deposit-refund', id, 'deposit-refund.r-2'),
        {
          txHash: 'tx-r2',
          networkMode: 'fabric',
        }
      )

      expect(statement.refunds[0]!.evidence.ledgerStatus).toBe('pending')
      expect(statement.refunds[1]!.evidence).toMatchObject({
        ledgerStatus: 'confirmed-fabric',
        txHash: 'tx-r2',
      })
      expect(statementRepo.save).toHaveBeenCalledWith(statement)
    })

    it('ignores a refund id that is not on the statement or has no manifest', async () => {
      const id = new ObjectId()
      statementRepo.findOne.mockResolvedValue({
        _id: id,
        refunds: [{ id: 'r-1', evidence: null }],
      })

      await eolService.projectResult(
        outbox('deposit-refund', id, 'deposit-refund.unknown'),
        {
          txHash: 'tx',
        }
      )
      await eolService.projectResult(
        outbox('deposit-refund', id, 'deposit-refund.r-1'),
        {
          txHash: 'tx',
        }
      )

      expect(statementRepo.save).not.toHaveBeenCalled()
    })

    it('warns and skips a refund failure that has no eventType', async () => {
      const id = new ObjectId()
      const warn = jest
        .spyOn(
          (eolService as unknown as { logger: { warn: () => void } }).logger,
          'warn'
        )
        .mockImplementation(() => undefined)

      await eolService.projectFailure({
        aggregateType: 'deposit-refund',
        aggregateId: id.toHexString(),
      })

      expect(statementRepo.findOne).not.toHaveBeenCalled()
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('Cannot identify deposit refund')
      )
    })

    it('marks a refund, statement and move-out handover failed-terminal', async () => {
      const id = new ObjectId()
      const statement = {
        _id: id,
        evidence: pending(),
        refunds: [{ id: 'r-1', evidence: pending() }],
      }
      const handover = { _id: id, evidence: pending() }
      statementRepo.findOne.mockResolvedValue(statement)
      handoverRepo.findOne.mockResolvedValue(handover)

      await eolService.projectFailure(
        outbox('deposit-refund', id, 'deposit-refund.r-1')
      )
      await eolService.projectFailure(
        outbox('deposit-statement', id, 'deposit-statement.submitted')
      )
      await eolService.projectFailure(
        outbox('move-out-handover', id, 'move-out-handover.completed')
      )

      expect(statement.refunds[0]!.evidence.ledgerStatus).toBe(
        'failed-terminal'
      )
      expect(statement.evidence.ledgerStatus).toBe('failed-terminal')
      expect(handover.evidence.ledgerStatus).toBe('failed-terminal')
    })

    it('confirms a move-out handover and never invents evidence when the manifest is absent', async () => {
      const id = new ObjectId()
      const handover = { _id: id, evidence: pending() }
      handoverRepo.findOne.mockResolvedValue(handover)
      const event = outbox(
        'move-out-handover',
        id,
        'move-out-handover.completed'
      )

      await eolService.projectResult(event, {
        txHash: 'tx-h',
        networkMode: 'fabric',
      })
      expect(handover.evidence.ledgerStatus).toBe('confirmed-fabric')

      handoverRepo.save.mockClear()
      handoverRepo.findOne.mockResolvedValue({ _id: id, evidence: null })
      await eolService.projectResult(event, { txHash: 'tx-h' })
      expect(handoverRepo.save).not.toHaveBeenCalled()
    })

    it('skips an invalid ObjectId without touching the repositories', async () => {
      await eolService.projectResult(
        {
          aggregateType: 'move-out-handover',
          aggregateId: 'not-an-id',
          eventType: 'x',
        } as LedgerOutbox,
        { txHash: 'tx' }
      )
      await eolService.projectFailure({
        aggregateType: 'deposit-statement',
        aggregateId: 'bad',
      })

      expect(statementRepo.findOne).not.toHaveBeenCalled()
      expect(handoverRepo.findOne).not.toHaveBeenCalled()
    })

    it('does nothing when the optional repositories are not provided', async () => {
      const id = new ObjectId()
      await expect(
        service.projectResult(
          outbox('move-out-handover', id, 'move-out-handover.completed'),
          {
            txHash: 'tx',
          }
        )
      ).resolves.toBeUndefined()
    })
  })

  describe('late penalty evidence (aggregateType penalty)', () => {
    const penaltyId = new ObjectId()
    const penaltyEvent = {
      _id: new ObjectId(),
      aggregateType: 'penalty',
      aggregateId: penaltyId.toHexString(),
      eventType: 'penalty.assessed',
    } as LedgerOutbox
    const pendingEvidence = {
      manifestVersion: 1,
      manifestHash: 'e'.repeat(64),
      ledgerStatus: 'pending' as const,
      txHash: null,
      blockNumber: null,
      recordedAt: new Date('2026-11-25T00:00:00.000Z'),
    }

    it('projects the Fabric commit onto assessmentEvidence without touching the receipt ledgerStatus', async () => {
      const penalty = {
        _id: penaltyId,
        ledgerStatus: 'not-required',
        assessmentEvidence: { ...pendingEvidence },
      }
      paymentRepo.findOne.mockResolvedValue(penalty)

      await service.projectResult(penaltyEvent, {
        txHash: 'tx-penalty',
        blockNumber: 12,
        networkMode: 'fabric',
      })

      expect(penalty.assessmentEvidence).toMatchObject({
        manifestHash: 'e'.repeat(64),
        ledgerStatus: 'confirmed-fabric',
        txHash: 'tx-penalty',
        blockNumber: 12,
      })
      expect(penalty.ledgerStatus).toBe('not-required')
      expect(paymentRepo.save).toHaveBeenCalledWith(penalty)
    })

    it('labels simulation honestly with no transaction or block', async () => {
      const penalty = {
        _id: penaltyId,
        assessmentEvidence: { ...pendingEvidence },
      }
      paymentRepo.findOne.mockResolvedValue(penalty)

      await service.projectResult(penaltyEvent, {
        txHash: 'simulated-tx',
        networkMode: 'simulation',
      })

      expect(penalty.assessmentEvidence).toMatchObject({
        ledgerStatus: 'confirmed-simulation',
        txHash: null,
        blockNumber: null,
      })
    })

    it('marks the evidence failed-terminal on a terminal ledger failure', async () => {
      const penalty = {
        _id: penaltyId,
        assessmentEvidence: { ...pendingEvidence },
      }
      paymentRepo.findOne.mockResolvedValue(penalty)

      await service.projectFailure(penaltyEvent)

      expect(penalty.assessmentEvidence.ledgerStatus).toBe('failed-terminal')
    })

    it('does not invent evidence for a penalty without a manifest', async () => {
      paymentRepo.findOne.mockResolvedValue({ _id: penaltyId })

      await service.projectResult(penaltyEvent, { txHash: 'tx-penalty' })

      expect(paymentRepo.save).not.toHaveBeenCalled()
    })
  })
})
