import { ObjectId } from 'mongodb'
import { ContractsService } from './contracts.service'
import type { Contract } from '../schemas/contract.schema'
import type { ConsensusEvaluation } from '../../fabric/services/fabric.service'

describe('ContractsService verifyIntegrity multi-peer layer 3', () => {
  const semanticHash = 'e'.repeat(64)
  const match = { valid: true, reason: 'MATCH', onChainHash: 'matching-hash' }
  const org1 = 'peer0.org1.example.com'
  const org2 = 'peer0.org2.example.com'

  function build(
    consensus: ConsensusEvaluation,
    contentLockedHash: string | null = semanticHash,
    advertisesSemantic = true
  ): {
    service: ContractsService
    evaluateTransactionConsensus: jest.Mock
    contract: Contract
  } {
    const contract = {
      _id: new ObjectId('507f1f77bcf86cd799439011'),
      contractHash: 'matching-hash',
      contentLockedHash,
      blockchainAddress: 'tx-1',
      ledgerStatus: 'confirmed',
      appliedPolicies: {},
    } as unknown as Contract
    const service = Object.create(
      ContractsService.prototype
    ) as ContractsService
    jest.spyOn(service, 'findOne').mockResolvedValue(contract)
    Reflect.set(service, 'buildContractHash', () => 'matching-hash')
    // Lớp 1 có test riêng; ở đây chỉ kiểm Lớp 3.
    Reflect.set(service, 'verifyOffChainLayer', () =>
      Promise.resolve({ status: 'valid', hash: contentLockedHash })
    )
    Reflect.set(service, 'logger', { warn: jest.fn() })
    const evaluateTransactionConsensus = jest.fn().mockResolvedValue(consensus)
    Reflect.set(service, 'fabricService', {
      evaluateTransactionConsensus,
      supportsChaincodeAction: (action: string) =>
        advertisesSemantic && action === 'verifyContractSemantic',
    })
    return { service, evaluateTransactionConsensus, contract }
  }

  it('calls verifyContractSemantic with contentLockedHash when the chaincode advertises it', async () => {
    const { service, evaluateTransactionConsensus, contract } = build({
      primary: { peer: org1, result: match },
      agreed: true,
      peersQueried: 1,
    })

    await service.verifyIntegrity(contract._id.toHexString())

    expect(evaluateTransactionConsensus).toHaveBeenCalledWith(
      'verifyContractSemantic',
      [contract._id.toHexString(), 'matching-hash', semanticHash]
    )
  })

  it('calls verifyContract with exactly 2 args when the chaincode lacks verifyContractSemantic', async () => {
    const { service, evaluateTransactionConsensus, contract } = build(
      { primary: { peer: org1, result: match }, agreed: true, peersQueried: 1 },
      semanticHash,
      false
    )

    await service.verifyIntegrity(contract._id.toHexString())

    expect(evaluateTransactionConsensus).toHaveBeenCalledWith(
      'verifyContract',
      [contract._id.toHexString(), 'matching-hash']
    )
  })

  it('omits semanticHash for a contract without a 64-hex contentLockedHash', async () => {
    const { service, evaluateTransactionConsensus, contract } = build(
      { primary: { peer: org1, result: match }, agreed: true, peersQueried: 1 },
      null
    )

    const result = await service.verifyIntegrity(contract._id.toHexString())

    expect(evaluateTransactionConsensus).toHaveBeenCalledWith(
      'verifyContract',
      [contract._id.toHexString(), 'matching-hash']
    )
    expect(result.verificationStatus).toBe('valid')
    expect(result.peersQueried).toBe(1)
    expect(result.onChainPeers).toEqual([{ peer: org1, result: match }])
  })

  it('is valid when both peers agree on a valid record', async () => {
    const { service, contract } = build({
      primary: { peer: org1, result: match },
      secondary: { peer: org2, result: match },
      agreed: true,
      peersQueried: 2,
    })

    const result = await service.verifyIntegrity(contract._id.toHexString())

    expect(result.verificationStatus).toBe('valid')
    expect(result.isValid).toBe(true)
    expect(result.layers.onChain).toEqual({
      status: 'valid',
      hash: 'matching-hash',
    })
    expect(result.peersQueried).toBe(2)
    expect(result.onChainPeers).toEqual([
      { peer: org1, result: match },
      { peer: org2, result: match },
    ])
  })

  it('never reports valid when the peers diverge (PEER_DIVERGENCE)', async () => {
    const tampered = { ...match, onChainHash: 'f'.repeat(64) }
    const { service, contract } = build({
      primary: { peer: org1, result: tampered },
      secondary: { peer: org2, result: match },
      agreed: false,
      peersQueried: 2,
    })

    const result = await service.verifyIntegrity(contract._id.toHexString())

    expect(result.verificationStatus).toBe('unavailable')
    expect(result.isValid).toBeNull()
    expect(result.layers.onChain).toMatchObject({
      status: 'mismatch',
      reason: 'PEER_DIVERGENCE',
    })
    expect(result.onChainPeers).toHaveLength(2)
  })

  it('is unavailable and names the failing peer when one peer cannot be queried', async () => {
    const { service, contract } = build({
      primary: { peer: org1, result: match },
      secondary: { peer: org2, error: 'Fabric query failed: 14 UNAVAILABLE' },
      agreed: false,
      peersQueried: 2,
    })

    const result = await service.verifyIntegrity(contract._id.toHexString())

    expect(result.verificationStatus).toBe('unavailable')
    expect(result.isValid).toBeNull()
    expect(result.layers.onChain.status).toBe('unavailable')
    expect(result.layers.onChain.reason).toContain(org2)
    expect(result.onChainPeers[1]).toEqual({
      peer: org2,
      error: 'Fabric query failed: 14 UNAVAILABLE',
    })
  })

  it('is invalid when the chaincode reports SEMANTIC_HASH_MISMATCH on both peers', async () => {
    const semanticMismatch = {
      ...match,
      valid: false,
      reason: 'SEMANTIC_HASH_MISMATCH',
    }
    const { service, contract } = build({
      primary: { peer: org1, result: semanticMismatch },
      secondary: { peer: org2, result: semanticMismatch },
      agreed: true,
      peersQueried: 2,
    })

    const result = await service.verifyIntegrity(contract._id.toHexString())

    expect(result.verificationStatus).toBe('invalid')
    expect(result.isValid).toBe(false)
    expect(result.layers.onChain).toMatchObject({
      status: 'mismatch',
      reason: 'SEMANTIC_HASH_MISMATCH',
    })
  })
})
