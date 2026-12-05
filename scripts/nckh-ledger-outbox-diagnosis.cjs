/**
 * nckh-ledger-outbox-diagnosis.cjs
 * Phân loại nguyên nhân sự kiện `ledger_outbox` chưa `confirmed` (CHỈ ĐỌC: find, không ghi, không gọi Fabric).
 *
 * Cách dùng:
 *   MONGODB_URI=<uri> node scripts/nckh-ledger-outbox-diagnosis.cjs --out <file.json> [--reset-at 2026-11-14T00:00:00Z]
 *   node scripts/nckh-ledger-outbox-diagnosis.cjs --self-test
 *
 * Đầu ra chỉ gồm id, eventType, aggregateType, status, errorCode, attempts, mã ERR_ chaincode,
 * nhóm và nguồn phân loại — không có payload hay toàn văn lastError.
 */

'use strict'

const fs = require('fs')
const path = require('path')
const assert = require('assert')

const GROUPS = [
  'dependency',
  'ledger-reset',
  'chaincode-permanent',
  'transient-exhausted',
  'unknown',
]

// Mirror LedgerOutboxService.classifyChaincodeError: các errorCode terminal.
const TERMINAL_CODES = new Set([
  'TERMINAL_CONFLICT',
  'TERMINAL_SCHEMA',
  'FABRIC_CHAINCODE_FORBIDDEN',
  'TERMINAL_COMMIT_REJECTED',
])
// Mirror fabric-gateway-utils.ts classifyFabricError (BUSINESS_CODE thắng CONNECTION_MESSAGE).
const BUSINESS_CODE = /\bERR_([A-Z][A-Z_]*):/
const CONNECTION_MESSAGE =
  /\b(UNAVAILABLE|DEADLINE_EXCEEDED|ECONNREFUSED|ECONNRESET|ENOTFOUND|EHOSTUNREACH|ETIMEDOUT)\b|handshake|certificate|\bTLS\b|\bSSL\b|x509|no endorsement plan|failed to select|discovery/i
const COMMIT_RETRYABLE_MARKER = 'FABRIC_COMMIT_RETRYABLE:'
// Lỗi endorse không kèm mã ERR_ (chi tiết chaincode nằm trong "attached details", không được lưu).
const ENDORSE_FAILED = /failed to endorse/i

function chaincodeErr(lastError) {
  const code = BUSINESS_CODE.exec(lastError || '')?.[1]
  return code ? `ERR_${code}` : null
}

function eventKey(e) {
  return `${e.aggregateType}:${e.aggregateId}:${e.eventType}`
}

function contractIdOf(e) {
  return (
    e.contractId ||
    e.payload?.metadata?.contractId ||
    (e.aggregateType === 'contract' ? e.aggregateId : null)
  )
}

/** Cha của sự kiện: phụ thuộc đã khai báo, hoặc (nếu không có) `contract.activated` của hợp đồng gốc. */
function parentKeysOf(e) {
  const declared = [
    ...(e.dependencyKey ? [e.dependencyKey] : []),
    ...(Array.isArray(e.dependencyKeys) ? e.dependencyKeys : []),
  ]
  if (declared.length > 0) return [...new Set(declared)]
  const contractId = contractIdOf(e)
  if (!contractId || e.eventType === 'contract.activated') return []
  return [`contract:${contractId}:contract.activated`]
}

/**
 * Hàm thuần: nhóm nguyên nhân cho một sự kiện chưa confirmed (design D2, theo thứ tự ưu tiên).
 * ctx.parents: Map key -> { status, confirmedAt } ; ctx.missingOnLedger: Set key ; ctx.resetAt: Date
 */
function classifyEvent(e, ctx) {
  const errCode = chaincodeErr(e.lastError)
  const createdAt = e.createdAt ? new Date(e.createdAt) : null
  const parents = parentKeysOf(e).map(key => ({
    key,
    row: ctx.parents.get(key) || null,
  }))
  const confirmedBefore = (row, at) =>
    row?.status === 'confirmed' &&
    row.confirmedAt &&
    (!at || new Date(row.confirmedAt) <= at)

  // 1. dependency
  if (
    e.errorCode === 'DEPENDENCY_PENDING' ||
    e.errorCode === 'DEPENDENCY_FAILED'
  ) {
    return { group: 'dependency', source: `errorCode:${e.errorCode}` }
  }
  const notFoundLike =
    errCode === 'ERR_NOT_FOUND' ||
    (!errCode && ENDORSE_FAILED.test(e.lastError || ''))
  if (notFoundLike) {
    const unconfirmedParent = parents.find(
      p => !confirmedBefore(p.row, createdAt)
    )
    if (unconfirmedParent) {
      const via = errCode ? 'ERR_NOT_FOUND' : 'heuristic:endorse-failed'
      return {
        group: 'dependency',
        source: unconfirmedParent.row
          ? `${via}:parent-unconfirmed-at-create`
          : `${via}:parent-missing`,
      }
    }
  }

  // 2. ledger-reset
  if (ctx.missingOnLedger.has(eventKey(e))) {
    return { group: 'ledger-reset', source: 'reconciliation-finding' }
  }
  if (errCode === 'ERR_NOT_FOUND') {
    const lostParent = parents.find(
      p => p.row?.status === 'confirmed' && ctx.missingOnLedger.has(p.key)
    )
    if (lostParent) {
      return { group: 'ledger-reset', source: 'reconciliation-finding:parent' }
    }
    const preResetParent = parents.find(p =>
      confirmedBefore(p.row, ctx.resetAt)
    )
    if (preResetParent) {
      return {
        group: 'ledger-reset',
        source: 'heuristic:parent-confirmed-before-reset',
      }
    }
    if (createdAt && createdAt < ctx.resetAt && parents.length > 0) {
      return { group: 'ledger-reset', source: 'heuristic:created-before-reset' }
    }
  }

  // 3. chaincode-permanent
  if (TERMINAL_CODES.has(e.errorCode)) {
    return { group: 'chaincode-permanent', source: `errorCode:${e.errorCode}` }
  }

  // 4. transient-exhausted
  if (e.errorCode === 'ATTEMPTS_EXHAUSTED') {
    const msg = e.lastError || ''
    if (
      !errCode &&
      (CONNECTION_MESSAGE.test(msg) || msg.includes(COMMIT_RETRYABLE_MARKER))
    ) {
      return { group: 'transient-exhausted', source: 'connection-error' }
    }
  }

  // 5. unknown
  if (e.errorCode === 'SUPERSEDED') {
    // Bước chấm dứt cũ đã được xếp lại thành hàng `contract-termination` (migrateLegacyTerminationEvents).
    const replacement = ctx.parents.get(
      `contract-termination:${e.payload?.metadata?.requestId}:${e.eventType}`
    )
    return {
      group: 'unknown',
      source: `superseded:replacement-${replacement?.status ?? 'missing'}`,
    }
  }
  if (e.status === 'pending' || e.status === 'processing') {
    return { group: 'unknown', source: `in-flight:${e.status}` }
  }
  return {
    group: 'unknown',
    source: errCode ? `unclassified:${errCode}` : 'unclassified',
  }
}

function bump(obj, ...keys) {
  let node = obj
  for (const k of keys.slice(0, -1)) node = node[k] ??= {}
  const last = keys[keys.length - 1]
  node[last] = (node[last] ?? 0) + 1
}

function buildReport(events, findings, resetAt) {
  const parents = new Map(events.map(e => [eventKey(e), e]))
  const missingOnLedger = new Set(
    findings
      .filter(f => f.category === 'missing_ledger_evidence')
      .filter(f => f.status === 'open' || f.status === 'repair-pending')
      .map(f => `${f.aggregateType}:${f.aggregateId}:${f.eventType}`)
  )
  const ctx = { parents, missingOnLedger, resetAt }

  const byStatus = {}
  const matrix = {}
  const byGroup = Object.fromEntries(GROUPS.map(g => [g, 0]))
  const unconfirmed = []
  for (const e of events) {
    bump(byStatus, e.status)
    bump(matrix, e.status, e.errorCode ?? 'null', e.eventType)
    if (e.status === 'confirmed') continue
    const { group, source } = classifyEvent(e, ctx)
    byGroup[group] += 1
    unconfirmed.push({
      id: String(e._id),
      aggregateType: e.aggregateType,
      aggregateId: e.aggregateId,
      eventType: e.eventType,
      status: e.status,
      errorCode: e.errorCode ?? null,
      chaincodeErr: chaincodeErr(e.lastError),
      attempts: e.attempts ?? 0,
      createdAt: e.createdAt ?? null,
      group,
      source,
    })
  }
  const confirmedButMissingOnLedger = events.filter(
    e => e.status === 'confirmed' && missingOnLedger.has(eventKey(e))
  ).length

  return {
    generatedAt: new Date().toISOString(),
    resetAt: resetAt.toISOString(),
    total: events.length,
    unconfirmedTotal: unconfirmed.length,
    byStatus,
    byGroup,
    confirmedButMissingOnLedger,
    openMissingLedgerFindings: missingOnLedger.size,
    matrix,
    unconfirmed,
  }
}

function selfTest() {
  const resetAt = new Date('2026-11-14T00:00:00Z')
  const cid = 'c1'
  const parentKey = `contract:${cid}:contract.activated`
  const ctx = (parentRow, missing = []) => ({
    parents: new Map(parentRow ? [[parentKey, parentRow]] : []),
    missingOnLedger: new Set(missing),
    resetAt,
  })
  const ev = over => ({
    aggregateType: 'contract-termination',
    aggregateId: 'r1',
    eventType: 'contract.termination-agreed',
    contractId: cid,
    status: 'failed',
    attempts: 5,
    createdAt: new Date('2026-11-20T00:00:00Z'),
    ...over,
  })

  // dependency: hết lượt vì ERR_NOT_FOUND khi hợp đồng chưa lên sổ cái
  assert.strictEqual(
    classifyEvent(
      ev({
        errorCode: 'ATTEMPTS_EXHAUSTED',
        lastError: 'ERR_NOT_FOUND: CONTRACT_c1',
      }),
      ctx({ status: 'pending' })
    ).group,
    'dependency'
  )
  assert.strictEqual(
    classifyEvent(ev({ errorCode: 'DEPENDENCY_FAILED' }), ctx(null)).group,
    'dependency'
  )
  // dependency (heuristic): endorse thất bại không mã ERR_, hợp đồng chưa từng kích hoạt
  assert.deepStrictEqual(
    classifyEvent(
      ev({
        errorCode: 'ATTEMPTS_EXHAUSTED',
        lastError:
          'Fabric transaction failed: 10 ABORTED: failed to endorse transaction',
      }),
      ctx(null)
    ),
    { group: 'dependency', source: 'heuristic:endorse-failed:parent-missing' }
  )
  // ledger-reset: cha đã confirmed trước mốc reset, nay ERR_NOT_FOUND
  assert.deepStrictEqual(
    classifyEvent(
      ev({
        errorCode: 'ATTEMPTS_EXHAUSTED',
        lastError: 'ERR_NOT_FOUND: CONTRACT_c1',
      }),
      ctx({
        status: 'confirmed',
        confirmedAt: new Date('2026-11-01T00:00:00Z'),
      })
    ),
    { group: 'ledger-reset', source: 'heuristic:parent-confirmed-before-reset' }
  )
  // ledger-reset: finding đối soát ưu tiên hơn heuristic
  assert.deepStrictEqual(
    classifyEvent(
      ev({ errorCode: 'TERMINAL_CONFLICT', lastError: 'ERR_CONFLICT: x' }),
      ctx(null, ['contract-termination:r1:contract.termination-agreed'])
    ),
    { group: 'ledger-reset', source: 'reconciliation-finding' }
  )
  // chaincode-permanent
  assert.strictEqual(
    classifyEvent(
      ev({ errorCode: 'TERMINAL_SCHEMA', lastError: 'ERR_SCHEMA: bad' }),
      ctx({
        status: 'confirmed',
        confirmedAt: new Date('2026-11-15T00:00:00Z'),
      })
    ).group,
    'chaincode-permanent'
  )
  // transient-exhausted
  assert.strictEqual(
    classifyEvent(
      ev({
        errorCode: 'ATTEMPTS_EXHAUSTED',
        lastError: '14 UNAVAILABLE: connect ECONNREFUSED',
      }),
      ctx({
        status: 'confirmed',
        confirmedAt: new Date('2026-11-15T00:00:00Z'),
      })
    ).group,
    'transient-exhausted'
  )
  // ERR_ code thắng từ khoá kết nối (như classifyFabricError) → không phải transient
  assert.strictEqual(
    classifyEvent(
      ev({
        errorCode: 'ATTEMPTS_EXHAUSTED',
        lastError: 'ERR_DEPENDENCY: TLS parent',
      }),
      ctx({
        status: 'confirmed',
        confirmedAt: new Date('2026-11-15T00:00:00Z'),
      })
    ).group,
    'unknown'
  )
  // unknown
  assert.strictEqual(
    classifyEvent(
      ev({
        errorCode: 'ATTEMPTS_EXHAUSTED',
        lastError: 'LEDGER_SUBMISSION_FAILED',
      }),
      ctx({
        status: 'confirmed',
        confirmedAt: new Date('2026-11-15T00:00:00Z'),
      })
    ).group,
    'unknown'
  )
  // unknown: bước cũ đã được thay bằng hàng contract-termination
  assert.deepStrictEqual(
    classifyEvent(
      ev({
        aggregateType: 'contract',
        aggregateId: cid,
        errorCode: 'SUPERSEDED',
        payload: { metadata: { requestId: 'r1' } },
      }),
      {
        ...ctx(null),
        parents: new Map([
          [
            'contract-termination:r1:contract.termination-agreed',
            { status: 'confirmed' },
          ],
        ]),
      }
    ),
    { group: 'unknown', source: 'superseded:replacement-confirmed' }
  )
  // báo cáo: confirmed không được phân loại, mỗi sự kiện chưa confirmed đúng một nhóm
  const report = buildReport(
    [
      {
        _id: 'p',
        aggregateType: 'contract',
        aggregateId: cid,
        eventType: 'contract.activated',
        status: 'confirmed',
        confirmedAt: new Date('2026-11-15T00:00:00Z'),
      },
      {
        _id: 'x',
        ...ev({ errorCode: 'TERMINAL_SCHEMA', lastError: 'ERR_SCHEMA: bad' }),
      },
    ],
    [],
    resetAt
  )
  assert.strictEqual(report.total, 2)
  assert.strictEqual(report.unconfirmedTotal, 1)
  assert.strictEqual(report.byGroup['chaincode-permanent'], 1)
  assert.ok(!('lastError' in report.unconfirmed[0]))
  console.log('self-test OK')
}

function parseArgs(argv) {
  const get = name => {
    const i = argv.indexOf(name)
    return i >= 0 ? argv[i + 1] : undefined
  }
  return {
    selfTest: argv.includes('--self-test'),
    out: get('--out'),
    resetAt: new Date(get('--reset-at') ?? '2026-11-14T00:00:00Z'),
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.selfTest) return selfTest()
  if (!args.out) throw new Error('Thiếu --out <file.json>')
  if (Number.isNaN(args.resetAt.getTime()))
    throw new Error('--reset-at không hợp lệ')
  const uri = process.env.MONGODB_URI || process.env.DATABASE_URL
  if (!uri) throw new Error('Thiếu biến môi trường MONGODB_URI')

  const { MongoClient } = require('mongodb')
  const client = new MongoClient(uri, { readPreference: 'secondaryPreferred' })
  await client.connect()
  try {
    const db = client.db()
    const events = await db
      .collection('ledger_outbox')
      .find(
        {},
        {
          projection: {
            aggregateType: 1,
            aggregateId: 1,
            eventType: 1,
            status: 1,
            errorCode: 1,
            attempts: 1,
            lastError: 1,
            dependencyKey: 1,
            dependencyKeys: 1,
            contractId: 1,
            'payload.metadata.contractId': 1,
            'payload.metadata.requestId': 1,
            createdAt: 1,
            confirmedAt: 1,
          },
        }
      )
      .toArray()
    const findings = await db
      .collection('ledger_reconciliation_findings')
      .find(
        {},
        {
          projection: {
            aggregateType: 1,
            aggregateId: 1,
            eventType: 1,
            category: 1,
            status: 1,
          },
        }
      )
      .toArray()
    const report = buildReport(events, findings, args.resetAt)
    fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true })
    fs.writeFileSync(args.out, JSON.stringify(report, null, 2) + '\n')
    console.log(
      JSON.stringify({
        total: report.total,
        unconfirmed: report.unconfirmedTotal,
        byStatus: report.byStatus,
        byGroup: report.byGroup,
      })
    )
  } finally {
    await client.close()
  }
}

module.exports = { classifyEvent, buildReport }

if (require.main === module) {
  main().catch(err => {
    console.error(err instanceof Error ? err.message : String(err))
    process.exit(1)
  })
}
