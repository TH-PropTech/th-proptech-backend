import { createHash } from 'node:crypto'
import { plainAddPlaceholder } from '@signpdf/placeholder-plain'
import { SUBFILTER_ETSI_CADES_DETACHED, findByteRange } from '@signpdf/utils'
import forge from 'node-forge'
import {
  appendVisibleSignature,
  hasSignatureFields,
  type VisibleSignatureInput,
} from './signature-fields'

/** Thông tin chữ ký theo quy định NEAC (hiển thị trong thuộc tính chữ ký của PDF). */
export type PadesSignatureMeta = {
  reason: string
  location: string
  contactInfo: string
  /** Đơn vị tạo chữ ký (creator/name trong từ điển chữ ký). */
  creator: string
}

export type PreparedPades = {
  /** PDF đã có placeholder và /ByteRange thật, sẵn sàng nhúng CMS. */
  pdf: Buffer
  /** SHA-256 (hex) của vùng byte-range, đưa vào messageDigest của CMS. */
  contentDigestHex: string
  /** Hex SHA-256 của signedAttributes DER — đây là giá trị gửi SmartCA để ký. */
  signedAttrsDigestHex: string
  signingTime: Date
}

const SIGNATURE_BYTES = 12288

type Gap = { start: number; end: number }

/** Thêm placeholder chữ ký (ETSI.CAdES.detached) vào PDF canonical; không đổi bytes gốc. */
export function addSignaturePlaceholder(
  pdf: Buffer,
  meta: PadesSignatureMeta,
  signingTime: Date = new Date()
): Buffer {
  return Buffer.from(
    plainAddPlaceholder({
      pdfBuffer: pdf,
      reason: meta.reason,
      contactInfo: meta.contactInfo,
      name: meta.creator,
      location: meta.location,
      signingTime,
      signatureLength: SIGNATURE_BYTES,
      subFilter: SUBFILTER_ETSI_CADES_DETACHED,
    })
  )
}

function locateContentsGap(pdf: Buffer): Gap {
  // Chữ ký đang xử lý luôn là chữ ký nối thêm sau cùng (các chữ ký trước đã có /ByteRange thật).
  const from = pdf.lastIndexOf('/ByteRange')
  const contents = pdf.indexOf('/Contents', from)
  const start = pdf.indexOf('<', contents)
  const end = pdf.indexOf('>', start) + 1
  if (contents < 0 || start < 0 || end <= start) {
    throw new Error('PADES_CONTENTS_NOT_FOUND')
  }
  return { start, end }
}

function writeByteRange(pdf: Buffer, gap: Gap): Buffer {
  const { byteRangePlaceholder } = findByteRange(pdf)
  if (!byteRangePlaceholder) throw new Error('PADES_BYTERANGE_NOT_FOUND')
  let next = `/ByteRange [0 ${gap.start} ${gap.end} ${pdf.length - gap.end}]`
  if (next.length > byteRangePlaceholder.length) {
    throw new Error('PADES_BYTERANGE_TOO_LONG')
  }
  next = next.padEnd(byteRangePlaceholder.length, ' ')
  const at = pdf.indexOf(byteRangePlaceholder)
  return Buffer.concat([
    pdf.subarray(0, at),
    Buffer.from(next, 'latin1'),
    pdf.subarray(at + byteRangePlaceholder.length),
  ])
}

function hashRange(pdf: Buffer, gap: Gap): string {
  return createHash('sha256')
    .update(pdf.subarray(0, gap.start))
    .update(pdf.subarray(gap.end))
    .digest('hex')
}

/** Các byte được ký: toàn bộ tệp trừ vùng /Contents (đúng theo /ByteRange). */
function rangeBytes(pdf: Buffer, gap: Gap): Buffer {
  return Buffer.concat([pdf.subarray(0, gap.start), pdf.subarray(gap.end)])
}

type SignerKey = { sign: (md: forge.md.MessageDigest) => string }

function buildCms(input: {
  contentDigestHex: string
  /** Byte vùng /ByteRange. node-forge tự tính messageDigest từ chính nội dung này. */
  signedContent: Buffer
  signingTime: Date
  signerPem: string
  chainPem: string[]
  key: SignerKey
}): forge.pkcs7.PkcsSignedData {
  const p7 = forge.pkcs7.createSignedData()
  const signer = forge.pki.certificateFromPem(input.signerPem)
  // node-forge ghi đè thuộc tính messageDigest bằng mã băm của p7.content,
  // nên p7.content phải là các byte của vùng /ByteRange (không được để rỗng).
  p7.content = forge.util.createBuffer(input.signedContent.toString('binary'))
  p7.addCertificate(signer)
  for (const pem of input.chainPem) {
    p7.addCertificate(forge.pki.certificateFromPem(pem))
  }
  p7.addSigner({
    key: input.key as unknown as forge.pki.rsa.PrivateKey,
    certificate: signer,
    digestAlgorithm: forge.pki.oids['sha256'] as string,
    authenticatedAttributes: [
      {
        type: forge.pki.oids['contentType'] as string,
        value: forge.pki.oids['data'],
      },
      {
        type: forge.pki.oids['messageDigest'] as string,
        value: forge.util.createBuffer(
          forge.util.hexToBytes(input.contentDigestHex)
        ) as unknown as string,
      },
      {
        type: forge.pki.oids['signingTime'] as string,
        value: input.signingTime as unknown as string,
      },
    ],
  })
  p7.sign({ detached: true })

  // Chốt chặn: messageDigest trong CMS phải đúng bằng SHA-256 vùng /ByteRange.
  const attrs = (
    (p7 as unknown as { signers: unknown[] }).signers[0] as {
      authenticatedAttributes: { type: string; value: unknown }[]
    }
  ).authenticatedAttributes
  const digestAttr = attrs.find(
    a => a.type === (forge.pki.oids['messageDigest'] as string)
  )
  const value = digestAttr?.value
  const actualHex =
    typeof value === 'string'
      ? forge.util.bytesToHex(value)
      : (value as forge.util.ByteStringBuffer | undefined)?.toHex()
  if (actualHex !== input.contentDigestHex) {
    throw new Error('PADES_MESSAGE_DIGEST_MISMATCH')
  }
  return p7
}

/**
 * Bước 1: tạo placeholder, chốt /ByteRange, tính digest nội dung và digest của
 * signedAttributes. `signedAttrsDigestHex` là giá trị SmartCA phải ký.
 */
export function preparePadesSigning(
  canonicalPdf: Buffer,
  meta: PadesSignatureMeta,
  signerPem: string,
  chainPem: string[] = [],
  signingTime: Date = new Date(),
  visible?: Pick<
    VisibleSignatureInput,
    'role' | 'signerName' | 'certificateSerial'
  >
): PreparedPades {
  // Có trường chữ ký (bản nền đã dựng): nối chữ ký hiển thị đúng ô; ngược lại dùng chữ ký ẩn như trước.
  const withPlaceholder =
    visible && hasSignatureFields(canonicalPdf)
      ? appendVisibleSignature(canonicalPdf, { ...visible, signingTime, meta })
      : addSignaturePlaceholder(canonicalPdf, meta, signingTime)
  const gap = locateContentsGap(withPlaceholder)
  const pdf = writeByteRange(withPlaceholder, gap)
  const contentDigestHex = hashRange(pdf, gap)

  let captured = ''
  buildCms({
    contentDigestHex,
    signedContent: rangeBytes(pdf, gap),
    signingTime,
    signerPem,
    chainPem,
    key: {
      sign: md => {
        captured = md.digest().toHex()
        return ''
      },
    },
  })
  if (!captured) throw new Error('PADES_SIGNED_ATTRS_DIGEST_FAILED')
  return { pdf, contentDigestHex, signedAttrsDigestHex: captured, signingTime }
}

/**
 * Bước 2: dựng CMS detached từ chữ ký SmartCA (base64, RSA PKCS#1 v1.5 trên
 * signedAttrsDigest) rồi nhúng vào /Contents. Không đổi /ByteRange.
 */
export function embedPadesSignature(
  prepared: PreparedPades,
  signatureBase64: string,
  signerPem: string,
  chainPem: string[] = []
): Buffer {
  const signatureBytes = Buffer.from(signatureBase64, 'base64').toString(
    'binary'
  )
  const gap = locateContentsGap(prepared.pdf)
  const p7 = buildCms({
    contentDigestHex: prepared.contentDigestHex,
    signedContent: rangeBytes(prepared.pdf, gap),
    signingTime: prepared.signingTime,
    signerPem,
    chainPem,
    key: { sign: () => signatureBytes },
  })
  const cmsHex = Buffer.from(forge.asn1.toDer(p7.toAsn1()).getBytes(), 'binary')
    .toString('hex')
    .toUpperCase()

  const reserved = gap.end - gap.start - 2
  if (cmsHex.length > reserved) throw new Error('PADES_SIGNATURE_TOO_LARGE')
  const body = Buffer.from(cmsHex.padEnd(reserved, '0'), 'ascii')
  return Buffer.concat([
    prepared.pdf.subarray(0, gap.start + 1),
    body,
    prepared.pdf.subarray(gap.end - 1),
  ])
}

// ── Xác minh chữ ký PAdES (hàm thuần, không phụ thuộc NestJS/DB/mạng) ──

export type PadesErrorCode =
  | 'PADES_BYTERANGE_INVALID'
  | 'PADES_DIGEST_MISMATCH'
  | 'PADES_SIGNATURE_INVALID'
  | 'PADES_CHAIN_UNTRUSTED'
  | 'PADES_CERT_SERIAL_MISMATCH'
  | 'PADES_NO_SIGNATURE'
  | 'PADES_PARSE_FAILED'

export type PadesSignatureCheck = {
  index: number
  signerSerial: string | null
  signerSubjectCN: string | null
  signingTime: string | null
  valid: boolean
  errorCode?: PadesErrorCode
}

export type PadesVerificationResult = {
  status: 'valid' | 'invalid' | 'not-available'
  errorCode?: PadesErrorCode
  signatures: PadesSignatureCheck[]
}

export type VerifyPadesOptions = {
  /** CA gốc/trung gian tin cậy (PEM). Rỗng = không tin ai (fail closed). */
  trustedCaPems: string[]
  /** Serial chứng thư người ký được chấp nhận (hex, không phân biệt hoa thường/0 đầu). */
  expectedSerials?: string[]
  /** Thời điểm kiểm hiệu lực chứng thư; mặc định là signingTime trong CMS. */
  at?: Date
}

type ByteRange = [number, number, number, number]

type ParsedCms = {
  signer: forge.pki.Certificate
  pool: forge.pki.Certificate[]
  signedAttrs: forge.asn1.Asn1[]
  signature: string
  messageDigestHex: string | null
  signingTime: Date | null
}

class PadesError extends Error {
  constructor(readonly code: PadesErrorCode) {
    super(code)
  }
}

/** Hex thường, bỏ 0 đầu: '000A' và '0a' là cùng một serial. */
export function normalizeSerial(serial: string): string {
  return serial.toLowerCase().replace(/^0+(?=.)/, '')
}

function findByteRanges(pdf: Buffer): ByteRange[] {
  const pattern = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g
  return [...pdf.toString('latin1').matchAll(pattern)].map(
    match => match.slice(1, 5).map(Number) as ByteRange
  )
}

/** Vùng [b, c) phải đúng là `<hex>` của /Contents; trả bytes CMS (còn padding 0). */
function readContents(pdf: Buffer, [a, b, c, d]: ByteRange): string {
  const inside = a === 0 && b < c && c + d <= pdf.length
  const gap = inside ? pdf.subarray(b, c).toString('latin1') : ''
  if (!/^<[0-9A-Fa-f]*>$/.test(gap) || gap.length % 2 !== 0) {
    throw new PadesError('PADES_BYTERANGE_INVALID')
  }
  return forge.util.hexToBytes(gap.slice(1, -1))
}

/** Cắt DER đúng độ dài khai báo ở header, bỏ phần padding 0 phía sau. */
function trimDer(bytes: string): string {
  const first = bytes.charCodeAt(1)
  if (first < 0x80) return bytes.slice(0, 2 + first)
  const lengthBytes = first & 0x7f
  let length = 0
  for (let i = 0; i < lengthBytes; i += 1) {
    length = length * 256 + bytes.charCodeAt(2 + i)
  }
  return bytes.slice(0, 2 + lengthBytes + length)
}

function attrValue(
  attrs: forge.asn1.Asn1[],
  oid: string
): forge.asn1.Asn1 | undefined {
  const attr = attrs
    .map(item => item.value as forge.asn1.Asn1[])
    .find(parts => forge.asn1.derToOid(parts[0]?.value as string) === oid)
  return (attr?.[1]?.value as forge.asn1.Asn1[] | undefined)?.[0]
}

type SignerCapture = {
  serial: string
  signedAttrs: forge.asn1.Asn1[]
  signature: string
  digestAlgorithm: string
}

function captureSigner(contentsBytes: string): {
  capture: SignerCapture
  certificates: forge.pki.Certificate[]
} {
  // ponytail: node-forge chỉ đọc chứng thư RSA; chứng thư ECDSA rơi vào PADES_PARSE_FAILED.
  // Khi VNPT cấp ECDSA thì đọc chứng thư bằng X509Certificate + crypto.verify của Node.
  const msg = forge.pkcs7.messageFromAsn1(
    forge.asn1.fromDer(trimDer(contentsBytes))
  ) as unknown as {
    certificates: forge.pki.Certificate[]
    rawCapture: {
      serial: string
      authenticatedAttributes?: forge.asn1.Asn1[]
      signature: string
      digestAlgorithm: string
    }
  }
  const raw = msg.rawCapture
  return {
    capture: {
      serial: forge.util.bytesToHex(raw.serial),
      signedAttrs: raw.authenticatedAttributes ?? [],
      signature: raw.signature,
      digestAlgorithm: forge.asn1.derToOid(raw.digestAlgorithm),
    },
    certificates: msg.certificates,
  }
}

function parseCms(contentsBytes: string): ParsedCms {
  let parsed: ReturnType<typeof captureSigner>
  try {
    parsed = captureSigner(contentsBytes)
  } catch {
    throw new PadesError('PADES_PARSE_FAILED')
  }
  const { capture, certificates } = parsed
  const serial = normalizeSerial(capture.serial)
  const signer = certificates.find(
    cert => normalizeSerial(cert.serialNumber) === serial
  )
  if (!signer || capture.digestAlgorithm !== forge.pki.oids['sha256']) {
    throw new PadesError('PADES_PARSE_FAILED')
  }
  const digest = attrValue(
    capture.signedAttrs,
    forge.pki.oids['messageDigest'] as string
  )
  const time = attrValue(
    capture.signedAttrs,
    forge.pki.oids['signingTime'] as string
  )
  return {
    signer,
    pool: certificates.filter(cert => cert !== signer),
    signedAttrs: capture.signedAttrs,
    signature: capture.signature,
    messageDigestHex: digest
      ? forge.util.bytesToHex(digest.value as string)
      : null,
    signingTime: time ? forge.asn1.utcTimeToDate(time.value as string) : null,
  }
}

function signedAttrsDigest(attrs: forge.asn1.Asn1[]): string {
  const set = forge.asn1.create(
    forge.asn1.Class.UNIVERSAL,
    forge.asn1.Type.SET,
    true,
    attrs
  )
  return forge.md.sha256
    .create()
    .update(forge.asn1.toDer(set).getBytes())
    .digest()
    .getBytes()
}

/** RSA PKCS#1 v1.5 trên digest SHA-256 (bytes). Sai padding/khóa → false. */
function verifyRsaDigest(
  cert: forge.pki.Certificate,
  digestBytes: string,
  signatureBytes: string
): boolean {
  try {
    return (cert.publicKey as forge.pki.rsa.PublicKey).verify(
      digestBytes,
      signatureBytes
    )
  } catch {
    return false
  }
}

/**
 * Dựng chuỗi leaf → trung gian (lấy từ CMS/provider) → CA tin cậy. Chứng thư
 * trung gian chỉ là ứng viên; gốc phải nằm trong `trustedCaPems`.
 */
function isChainTrusted(
  leaf: forge.pki.Certificate,
  pool: forge.pki.Certificate[],
  trustedCaPems: string[],
  at: Date
): boolean {
  if (trustedCaPems.length === 0) return false
  try {
    const store = forge.pki.createCaStore(trustedCaPems)
    const chain = [leaf]
    let current = leaf
    while (!store.getIssuer(current)) {
      const parent = pool.find(
        cert => !chain.includes(cert) && cert.isIssuer(current)
      )
      if (!parent) break
      chain.push(parent)
      current = parent
    }
    return forge.pki.verifyCertificateChain(store, chain, {
      validityCheckDate: at,
    })
  } catch {
    return false
  }
}

function signerSubjectCN(cert: forge.pki.Certificate): string | null {
  const field = cert.subject.getField('CN') as {
    value?: unknown
    valueTagClass?: number
  } | null
  if (typeof field?.value !== 'string') return null
  // node-forge trả UTF8String dưới dạng chuỗi byte thô; tên tiếng Việt cần giải mã.
  if (field.valueTagClass !== Number(forge.asn1.Type.UTF8)) return field.value
  try {
    return forge.util.decodeUtf8(field.value)
  } catch {
    return field.value
  }
}

function checkCms(
  pdf: Buffer,
  range: ByteRange,
  cms: ParsedCms,
  options: VerifyPadesOptions
): void {
  const [, b, c] = range
  const contentDigest = createHash('sha256')
    .update(pdf.subarray(0, b))
    .update(pdf.subarray(c, range[2] + range[3]))
    .digest('hex')
  if (cms.messageDigestHex !== contentDigest) {
    throw new PadesError('PADES_DIGEST_MISMATCH')
  }
  if (
    !verifyRsaDigest(
      cms.signer,
      signedAttrsDigest(cms.signedAttrs),
      cms.signature
    )
  ) {
    throw new PadesError('PADES_SIGNATURE_INVALID')
  }
  const at = options.at ?? cms.signingTime ?? new Date()
  if (!isChainTrusted(cms.signer, cms.pool, options.trustedCaPems, at)) {
    throw new PadesError('PADES_CHAIN_UNTRUSTED')
  }
  const expected = options.expectedSerials?.map(normalizeSerial)
  if (
    expected &&
    !expected.includes(normalizeSerial(cms.signer.serialNumber))
  ) {
    throw new PadesError('PADES_CERT_SERIAL_MISMATCH')
  }
}

function checkSignature(
  pdf: Buffer,
  range: ByteRange,
  index: number,
  isLast: boolean,
  options: VerifyPadesOptions
): PadesSignatureCheck {
  const result: PadesSignatureCheck = {
    index,
    signerSerial: null,
    signerSubjectCN: null,
    signingTime: null,
    valid: false,
  }
  try {
    const contents = readContents(pdf, range)
    const cms = parseCms(contents)
    result.signerSerial = normalizeSerial(cms.signer.serialNumber)
    result.signerSubjectCN = signerSubjectCN(cms.signer)
    result.signingTime = cms.signingTime?.toISOString() ?? null
    // Chữ ký cuối phải phủ tới EOF: byte nối thêm sau đó không được ai ký.
    if (isLast && range[2] + range[3] !== pdf.length) {
      throw new PadesError('PADES_BYTERANGE_INVALID')
    }
    checkCms(pdf, range, cms, options)
    result.valid = true
  } catch (error) {
    result.errorCode =
      error instanceof PadesError ? error.code : 'PADES_PARSE_FAILED'
  }
  return result
}

/**
 * Xác minh mật mã mọi chữ ký PAdES nhúng trong PDF (ký nối tiếp: chữ ký trước
 * phủ một tiền tố của tệp, chỉ chữ ký cuối phải phủ tới EOF).
 */
export function verifyPadesSignatures(
  pdf: Buffer,
  options: VerifyPadesOptions
): PadesVerificationResult {
  const ranges = findByteRanges(pdf)
  if (ranges.length === 0) {
    return {
      status: 'not-available',
      errorCode: 'PADES_NO_SIGNATURE',
      signatures: [],
    }
  }
  const end = Math.max(...ranges.map(([, , c, d]) => c + d))
  const signatures = ranges.map((range, index) =>
    checkSignature(pdf, range, index, range[2] + range[3] === end, options)
  )
  return {
    status: signatures.every(s => s.valid) ? 'valid' : 'invalid',
    signatures,
  }
}

/**
 * Kiểm chữ ký SmartCA trả về (base64) trên digest signedAttrs đã gửi đi, trước
 * khi nhúng vào PDF. Trả null khi hợp lệ, ngược lại là mã lỗi PADES_*.
 */
export function verifyProviderSignature(input: {
  signedAttrsDigestHex: string
  signatureBase64: string
  signerPem: string
  chainPem: string[]
  trustedCaPems: string[]
  at?: Date
}): PadesErrorCode | null {
  let signer: forge.pki.Certificate
  let pool: forge.pki.Certificate[]
  try {
    signer = forge.pki.certificateFromPem(input.signerPem)
    pool = input.chainPem.map(pem => forge.pki.certificateFromPem(pem))
  } catch {
    return 'PADES_PARSE_FAILED'
  }
  const signature = Buffer.from(input.signatureBase64, 'base64').toString(
    'binary'
  )
  if (
    !verifyRsaDigest(
      signer,
      forge.util.hexToBytes(input.signedAttrsDigestHex),
      signature
    )
  ) {
    return 'PADES_SIGNATURE_INVALID'
  }
  return isChainTrusted(
    signer,
    pool,
    input.trustedCaPems,
    input.at ?? new Date()
  )
    ? null
    : 'PADES_CHAIN_UNTRUSTED'
}
