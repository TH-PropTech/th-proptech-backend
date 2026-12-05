import type {
  ConsensusEvaluation,
  PeerEvaluation,
} from '../../fabric/services/fabric.service'

/** Kết quả từ chaincode verifyContract. `onChainSemanticHash` chỉ có ở chaincode mới. */
export interface ChainVerifyResult {
  valid: boolean
  reason: 'MATCH' | 'HASH_MISMATCH' | 'SEMANTIC_HASH_MISMATCH' | 'NOT_FOUND'
  onChainHash?: string
  onChainSemanticHash?: string | null
  txId?: string
  recordedAt?: string
}

export type OnChainPeerResult = {
  peer: string
  result?: ChainVerifyResult
  error?: string
}

export type OnChainLayerResolution = {
  onChain: ChainVerifyResult | null
  onChainPeers: OnChainPeerResult[]
  verificationStatus: 'valid' | 'invalid' | 'unavailable'
  layer: {
    status: 'valid' | 'mismatch' | 'unavailable'
    hash: string | null
    reason?: string
  }
}

function toPeerResult(evaluation: PeerEvaluation): OnChainPeerResult {
  if (evaluation.error !== undefined) {
    return { peer: evaluation.peer, error: evaluation.error }
  }
  try {
    const raw = evaluation.result
    return {
      peer: evaluation.peer,
      result: (typeof raw === 'string'
        ? JSON.parse(raw)
        : raw) as ChainVerifyResult,
    }
  } catch (error) {
    return {
      peer: evaluation.peer,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

/**
 * Multi-peer D3: gộp kết quả Lớp 3. Một peer lỗi → unavailable; hai peer lệch → mismatch
 * `PEER_DIVERGENCE` nhưng verificationStatus `unavailable` (không biết peer nào đúng) — không bao giờ valid.
 */
export function resolveOnChainLayer(
  consensus: ConsensusEvaluation,
  currentHash: string
): OnChainLayerResolution {
  const onChainPeers = [consensus.primary, consensus.secondary]
    .filter((item): item is PeerEvaluation => item !== undefined)
    .map(toPeerResult)
  const onChain = onChainPeers[0]?.result ?? null
  const failed = onChainPeers.find(item => item.error !== undefined)
  if (failed) {
    return {
      onChain,
      onChainPeers,
      verificationStatus: 'unavailable',
      layer: {
        status: 'unavailable',
        hash: null,
        reason: `${failed.peer}: ${failed.error ?? ''}`,
      },
    }
  }
  if (!consensus.agreed) {
    return {
      onChain,
      onChainPeers,
      verificationStatus: 'unavailable',
      layer: {
        status: 'mismatch',
        hash: onChain?.onChainHash ?? null,
        reason: 'PEER_DIVERGENCE',
      },
    }
  }
  if (onChain?.valid === true) {
    return {
      onChain,
      onChainPeers,
      verificationStatus: 'valid',
      layer: { status: 'valid', hash: onChain.onChainHash ?? currentHash },
    }
  }
  return {
    onChain,
    onChainPeers,
    verificationStatus: 'invalid',
    layer: {
      status: 'mismatch',
      hash: onChain?.onChainHash ?? null,
      reason: onChain?.reason ?? 'HASH_MISMATCH',
    },
  }
}
