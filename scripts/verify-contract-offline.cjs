#!/usr/bin/env node
/**
 * Xác minh hợp đồng OFFLINE (change independent-contract-verification, D1/D2).
 * Chạy hoàn toàn tại máy người dùng: KHÔNG gọi backend, KHÔNG mở kết nối mạng nào.
 *
 *   pnpm build   # một lần: script dùng lõi verify đã build trong dist/
 *   node scripts/verify-contract-offline.cjs --pdf hop-dong-da-ky.pdf --ca vnpt-ca.pem
 *   node scripts/verify-contract-offline.cjs --package ./evidence-HD001-r2 --ca root.pem --ca sub.pem [--json]
 *   node scripts/verify-contract-offline.cjs --self-test
 *
 * - `--pdf <tệp>`: PDF đã ký PAdES. Bỏ qua thì lấy `contract/contract-signed-r*.pdf` mới nhất trong gói.
 * - `--package <thư mục>`: gói bằng chứng đã giải nén (Expand-Archive / unzip).
 * - `--ca <pem>`: CA tin cậy (lặp được; một tệp có thể chứa nhiều chứng thư). Không có CA → mọi
 *   chữ ký bị từ chối PADES_CHAIN_UNTRUSTED (fail closed).
 * - `--json`: in kết quả máy đọc được.
 * Mỗi bước: valid | invalid | not-available. Mã thoát: 0 = không có bước invalid, 1 = có bước
 * invalid, 2 = sai tham số / chưa build.
 * Giới hạn: bước sổ cái chỉ in hash để đối chiếu thủ công (chưa có peer độc lập với nhà vận hành).
 */
'use strict'

const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const DIST_PADES = path.join(
  __dirname,
  '..',
  'dist',
  'modules',
  'contracts',
  'signed-artifact',
  'pades.util.js'
)

class UsageError extends Error {}

function loadPades() {
  if (!fs.existsSync(DIST_PADES)) {
    throw new UsageError(
      `Chưa build lõi xác minh: thiếu ${DIST_PADES}. Chạy "pnpm build" trong thư mục backend rồi thử lại.`
    )
  }
  return require(DIST_PADES)
}

function parseArgs(argv) {
  const opts = { ca: [], json: false, selfTest: false, pdf: null, pkg: null }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const value = () => {
      const next = argv[++i]
      if (!next || next.startsWith('--'))
        throw new UsageError(`Thiếu giá trị cho ${arg}`)
      return next
    }
    if (arg === '--pdf') opts.pdf = value()
    else if (arg === '--package') opts.pkg = value()
    else if (arg === '--ca') opts.ca.push(value())
    else if (arg === '--json') opts.json = true
    else if (arg === '--self-test') opts.selfTest = true
    else throw new UsageError(`Tham số không hợp lệ: ${arg}`)
  }
  if (!opts.selfTest && !opts.pdf && !opts.pkg) {
    throw new UsageError('Cần --pdf <tệp> và/hoặc --package <thư mục>')
  }
  return opts
}

const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex')

/** Tách mọi chứng thư PEM trong các tệp CA. */
function readCaPems(files) {
  return files.flatMap(file => {
    const text = fs.readFileSync(file, 'utf8')
    const pems = text.match(
      /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g
    )
    if (!pems) throw new UsageError(`Không có chứng thư PEM trong ${file}`)
    return pems
  })
}

/** Đường dẫn trong manifest → tệp trong thư mục gói; chặn thoát ra ngoài thư mục. */
function insidePackage(dir, relative) {
  const root = path.resolve(dir)
  const full = path.resolve(root, relative)
  return full.startsWith(root + path.sep) ? full : null
}

function checkPackage(dir) {
  const manifestPath = path.join(dir, 'manifest.json')
  if (!fs.existsSync(manifestPath)) {
    return {
      status: 'invalid',
      error: 'MANIFEST_MISSING',
      files: [],
      manifest: null,
    }
  }
  let manifest
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  } catch {
    return {
      status: 'invalid',
      error: 'MANIFEST_UNREADABLE',
      files: [],
      manifest: null,
    }
  }
  const files = (manifest.entries ?? []).map(entry => {
    const full = insidePackage(dir, String(entry.path))
    const base = {
      path: entry.path,
      category: entry.category,
      expectedSha256: entry.sha256,
    }
    if (!full) return { ...base, status: 'invalid', error: 'PATH_OUTSIDE' }
    if (!fs.existsSync(full))
      return { ...base, status: 'invalid', error: 'FILE_MISSING' }
    const bytes = fs.readFileSync(full)
    const actual = sha256(bytes)
    const ok = actual === entry.sha256 && bytes.length === entry.byteLength
    return {
      ...base,
      actualSha256: actual,
      status: ok ? 'valid' : 'invalid',
      ...(ok ? {} : { error: 'HASH_MISMATCH' }),
    }
  })
  return {
    status: files.every(f => f.status === 'valid') ? 'valid' : 'invalid',
    files,
    manifest,
  }
}

/** PDF đã ký mới nhất trong gói (revision lớn nhất). */
function signedPdfInPackage(dir) {
  const folder = path.join(dir, 'contract')
  if (!fs.existsSync(folder)) return null
  const best = fs
    .readdirSync(folder)
    .map(name => ({ name, m: /^contract-signed-r(\d+)\.pdf$/.exec(name) }))
    .filter(item => item.m)
    .sort((a, b) => Number(b.m[1]) - Number(a.m[1]))[0]
  return best ? path.join(folder, best.name) : null
}

function verify(opts, pades) {
  const trustedCaPems = readCaPems(opts.ca)
  const pkg = opts.pkg ? checkPackage(opts.pkg) : null
  const pdfPath = opts.pdf ?? (opts.pkg ? signedPdfInPackage(opts.pkg) : null)

  let pdf = { path: null }
  let signatures = { status: 'not-available', signatures: [] }
  if (pdfPath) {
    const bytes = fs.readFileSync(pdfPath)
    pdf = {
      path: pdfPath,
      sha256: sha256(bytes),
      byteLength: bytes.length,
    }
    signatures = pades.verifyPadesSignatures(bytes, { trustedCaPems })
  }

  const manifest = pkg?.manifest
  const canonical = manifest?.entries?.find(e => e.category === 'contract')
  const ledger = {
    status: 'not-available',
    contractId: manifest?.contract?.id ?? null,
    contractCode: manifest?.contract?.contractCode ?? null,
    contractHash: canonical?.sha256 ?? null,
    note: 'Không tự đối chiếu sổ cái: tra contractHash theo contractId trên sổ cái và so sánh thủ công. Chỉ độc lập với nhà vận hành khi đọc từ peer/Explorer do bên khác vận hành.',
  }

  // Đọc PDF/tính hash không phải bước xác minh; kết luận chỉ dựa trên chữ ký và gói.
  const steps = [signatures.status, pkg?.status ?? 'not-available']
  return {
    tool: 'verify-contract-offline',
    checkedAt: new Date().toISOString(),
    trustedCaCount: trustedCaPems.length,
    pdf,
    signatures: {
      status: signatures.status,
      errorCode: signatures.errorCode ?? null,
      validCount: signatures.signatures.filter(s => s.valid).length,
      items: signatures.signatures,
    },
    package: pkg
      ? {
          status: pkg.status,
          error: pkg.error ?? null,
          packageHash: manifest?.packageHash ?? null,
          files: pkg.files,
        }
      : { status: 'not-available' },
    ledger,
    status: steps.includes('invalid')
      ? 'invalid'
      : steps.every(s => s === 'not-available')
        ? 'not-available'
        : 'valid',
  }
}

function printHuman(result) {
  const out = line => process.stdout.write(`${line}\n`)
  out(`PDF đã ký: ${result.pdf.path ?? '(không có)'}`)
  if (result.pdf.sha256) out(`  SHA-256: ${result.pdf.sha256}`)
  out(
    `Chữ ký PAdES: ${result.signatures.status} (${result.signatures.validCount}/${result.signatures.items.length} hợp lệ, ${result.trustedCaCount} CA tin cậy)`
  )
  for (const sig of result.signatures.items) {
    out(
      `  #${sig.index + 1} ${sig.signerSubjectCN ?? '?'} serial=${sig.signerSerial ?? '?'} ${sig.valid ? 'valid' : `invalid ${sig.errorCode}`}`
    )
  }
  out(`Gói bằng chứng: ${result.package.status}`)
  for (const file of result.package.files ?? []) {
    if (file.status !== 'valid') out(`  LỆCH ${file.path}: ${file.error}`)
  }
  out('Sổ cái (đối chiếu thủ công):')
  out(`  contractId:   ${result.ledger.contractId ?? '(cần gói bằng chứng)'}`)
  out(`  contractHash: ${result.ledger.contractHash ?? '(cần gói bằng chứng)'}`)
  out(`  ${result.ledger.note}`)
  out(`KẾT LUẬN: ${result.status}`)
}

// ── Tự kiểm: sinh CA + PDF ký 2 lần, kiểm hợp lệ / sửa 1 byte / tệp gói lệch manifest ──

function issueCert(forge, { serial, cn, isCa, issuer }) {
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
  })
  const key = forge.pki.privateKeyFromPem(
    privateKey.export({ type: 'pkcs1', format: 'pem' }).toString()
  )
  const cert = forge.pki.createCertificate()
  cert.publicKey = forge.pki.setRsaPublicKey(key.n, key.e)
  cert.serialNumber = serial
  cert.validity.notBefore = new Date(Date.now() - 86_400_000)
  cert.validity.notAfter = new Date(Date.now() + 86_400_000)
  cert.setSubject([{ name: 'commonName', value: cn }])
  cert.setIssuer(
    issuer
      ? issuer.cert.subject.attributes
      : [{ name: 'commonName', value: cn }]
  )
  cert.setExtensions([
    { name: 'basicConstraints', cA: isCa },
    isCa
      ? { name: 'keyUsage', keyCertSign: true, cRLSign: true }
      : { name: 'keyUsage', digitalSignature: true, nonRepudiation: true },
  ])
  cert.sign(issuer ? issuer.key : key, forge.md.sha256.create())
  return { key, cert, pem: forge.pki.certificateToPem(cert) }
}

function makePdf() {
  const PDFDocument = require('pdfkit')
  return new Promise(resolve => {
    const doc = new PDFDocument({ compress: false })
    const chunks = []
    doc.on('data', chunk => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.text('Hop dong thue - self-test')
    doc.end()
  })
}

async function selfTest(pades, json) {
  const forge = require('node-forge')
  const ca = issueCert(forge, { serial: '01', cn: 'Self-test CA', isCa: true })
  const meta = {
    reason: 'self-test',
    location: 'VN',
    contactInfo: 'n/a',
    creator: 'self-test',
  }
  const signOnce = (pdf, signer) => {
    const prepared = pades.preparePadesSigning(pdf, meta, signer.pem, [ca.pem])
    const md = {
      algorithm: 'sha256',
      digest: () =>
        forge.util.createBuffer(
          forge.util.hexToBytes(prepared.signedAttrsDigestHex)
        ),
    }
    const signature = forge.util.encode64(signer.key.sign(md))
    return pades.embedPadesSignature(prepared, signature, signer.pem, [ca.pem])
  }
  const landlord = issueCert(forge, {
    serial: '0a',
    cn: 'Landlord',
    isCa: false,
    issuer: ca,
  })
  const tenant = issueCert(forge, {
    serial: '0b',
    cn: 'Tenant',
    isCa: false,
    issuer: ca,
  })
  const canonical = await makePdf()
  const signed = signOnce(signOnce(canonical, landlord), tenant)

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-offline-'))
  try {
    const write = (name, bytes) => {
      const full = path.join(dir, name)
      fs.mkdirSync(path.dirname(full), { recursive: true })
      fs.writeFileSync(full, bytes)
      return full
    }
    const caFile = write('ca.pem', ca.pem)
    const pkgDir = path.join(dir, 'package')
    const files = [
      ['contract/contract-r1.pdf', 'contract', canonical],
      ['contract/contract-signed-r2.pdf', 'signed-pdf', signed],
    ]
    for (const [name, , bytes] of files)
      write(path.join('package', name), bytes)
    write(
      'package/manifest.json',
      JSON.stringify({
        contract: { id: 'self-test-contract', contractCode: 'SELFTEST' },
        entries: files.map(([name, category, bytes]) => ({
          path: name,
          category,
          mediaType: 'application/pdf',
          byteLength: bytes.length,
          sha256: sha256(bytes),
        })),
      })
    )
    const tampered = Buffer.from(signed)
    tampered[20] ^= 0x01
    const tamperedFile = write('tampered.pdf', tampered)

    const cases = [
      {
        name: 'PDF ký 2 lần + gói khớp manifest → valid',
        run: () => verify({ pkg: pkgDir, pdf: null, ca: [caFile] }, pades),
        expect: r =>
          r.status === 'valid' &&
          r.signatures.validCount === 2 &&
          r.package.status === 'valid',
      },
      {
        name: 'PDF bị sửa 1 byte → chữ ký invalid',
        run: () =>
          verify({ pdf: tamperedFile, pkg: null, ca: [caFile] }, pades),
        expect: r =>
          r.status === 'invalid' && r.signatures.status === 'invalid',
      },
      {
        name: 'Tệp trong gói bị thay → chỉ ra đường dẫn lệch',
        run: () => {
          fs.appendFileSync(path.join(pkgDir, 'contract/contract-r1.pdf'), 'x')
          return verify({ pkg: pkgDir, pdf: null, ca: [caFile] }, pades)
        },
        expect: r =>
          r.status === 'invalid' &&
          r.package.files.some(
            f => f.path === 'contract/contract-r1.pdf' && f.status === 'invalid'
          ),
      },
    ]
    const results = cases.map(c => ({ name: c.name, pass: c.expect(c.run()) }))
    if (json) process.stdout.write(`${JSON.stringify(results, null, 2)}\n`)
    else
      for (const r of results)
        process.stdout.write(`${r.pass ? 'PASS' : 'FAIL'} ${r.name}\n`)
    return results.every(r => r.pass) ? 0 : 1
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  const pades = loadPades()
  if (opts.selfTest) return selfTest(pades, opts.json)
  const result = verify(opts, pades)
  if (opts.json) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  else printHuman(result)
  return result.status === 'invalid' ? 1 : 0
}

main().then(
  code => process.exit(code),
  error => {
    process.stderr.write(`${error.message}\n`)
    process.exit(error instanceof UsageError ? 2 : 1)
  }
)
