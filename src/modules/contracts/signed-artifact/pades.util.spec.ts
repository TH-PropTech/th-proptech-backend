import { createHash } from 'node:crypto'
import forge from 'node-forge'
import PDFDocument from 'pdfkit'
import {
  embedPadesSignature,
  preparePadesSigning,
  verifyPadesSignatures,
  verifyProviderSignature,
  type PadesSignatureMeta,
} from './pades.util'
import {
  makeCa,
  makeSigner,
  signHash as signWith,
  type TestIdentity,
} from '../../../../test/fixtures/pades-pki'

const meta: PadesSignatureMeta = {
  reason: 'Ký hợp đồng thuê căn hộ',
  location: 'TP. Hồ Chí Minh',
  contactInfo: 'support@th-proptech.vn',
  creator: 'TH-PropTech',
}

function makePdf(): Promise<Buffer> {
  return new Promise(resolve => {
    const doc = new PDFDocument({ compress: false })
    const chunks: Buffer[] = []
    doc.on('data', (chunk: Buffer) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.text('Hop dong thue can ho')
    doc.end()
  })
}

function makeIdentity(): {
  privateKey: forge.pki.rsa.PrivateKey
  certPem: string
} {
  const keys = forge.pki.rsa.generateKeyPair(2048)
  const cert = forge.pki.createCertificate()
  cert.publicKey = keys.publicKey
  cert.serialNumber = '01'
  cert.validity.notBefore = new Date(Date.now() - 86_400_000)
  cert.validity.notAfter = new Date(Date.now() + 86_400_000)
  const attrs = [{ name: 'commonName', value: 'Test Signer' }]
  cert.setSubject(attrs)
  cert.setIssuer(attrs)
  cert.sign(keys.privateKey, forge.md.sha256.create())
  return {
    privateKey: keys.privateKey,
    certPem: forge.pki.certificateToPem(cert),
  }
}

/** Giả lập SmartCA: ký RSA PKCS#1 v1.5 trên hash đã cho. */
function signHash(
  privateKey: forge.pki.rsa.PrivateKey,
  hashHex: string
): string {
  const md = {
    algorithm: 'sha256',
    digest: (): forge.util.ByteStringBuffer =>
      forge.util.createBuffer(forge.util.hexToBytes(hashHex)),
  }
  return forge.util.encode64(
    privateKey.sign(md as unknown as forge.md.MessageDigest)
  )
}

describe('PAdES signing helpers', () => {
  it('embeds a CMS whose signature verifies and whose digest matches the byte range', async () => {
    const canonical = await makePdf()
    const { privateKey, certPem } = makeIdentity()

    const prepared = preparePadesSigning(canonical, meta, certPem)
    const signed = embedPadesSignature(
      prepared,
      signHash(privateKey, prepared.signedAttrsDigestHex),
      certPem
    )

    const text = signed.toString('latin1')
    const match = /\/ByteRange \[(\d+) (\d+) (\d+) (\d+)\s*\]/.exec(text)
    if (!match) throw new Error('ByteRange missing')
    const [a, b, c, d] = match.slice(1, 5).map(Number) as [
      number,
      number,
      number,
      number,
    ]
    expect(a).toBe(0)
    expect(c + d).toBe(signed.length)

    // Digest vùng byte-range của file cuối phải khớp messageDigest đã ký.
    const finalDigest = createHash('sha256')
      .update(signed.subarray(0, b))
      .update(signed.subarray(c))
      .digest('hex')
    expect(finalDigest).toBe(prepared.contentDigestHex)
    // Không phải mã băm của chuỗi rỗng (lỗi cũ: node-forge ghi đè messageDigest).
    expect(prepared.contentDigestHex).not.toBe(
      createHash('sha256').update('').digest('hex')
    )

    // Trích CMS từ /Contents và kiểm chữ ký trên signedAttributes.
    const hex = text.slice(b + 1, c - 1).replace(/0+$/, '')
    const der = forge.util.hexToBytes(hex.length % 2 ? `${hex}0` : hex)
    const msg = forge.pkcs7.messageFromAsn1(forge.asn1.fromDer(der))
    const signerInfo = (
      msg as unknown as {
        rawCapture: {
          signature: string
          authenticatedAttributes: forge.asn1.Asn1[]
          digest: string
        }
      }
    ).rawCapture
    // messageDigest trong CMS phải bằng SHA-256 của vùng /ByteRange.
    const messageDigestAttr = signerInfo.authenticatedAttributes
      .map(a => a.value as forge.asn1.Asn1[])
      .find(
        v =>
          forge.asn1.derToOid(v[0]?.value as string) ===
          forge.pki.oids['messageDigest']
      )
    const attrValue = (messageDigestAttr?.[1]?.value as forge.asn1.Asn1[])[0]
      ?.value as string
    expect(forge.util.bytesToHex(attrValue)).toBe(finalDigest)
    const attrsSet = forge.asn1.create(
      forge.asn1.Class.UNIVERSAL,
      forge.asn1.Type.SET,
      true,
      signerInfo.authenticatedAttributes
    )
    const attrsDigest = forge.md.sha256
      .create()
      .update(forge.asn1.toDer(attrsSet).getBytes())
      .digest()
    expect(attrsDigest.toHex()).toBe(prepared.signedAttrsDigestHex)
    const cert = forge.pki.certificateFromPem(certPem)
    expect(
      (cert.publicKey as forge.pki.rsa.PublicKey).verify(
        attrsDigest.getBytes(),
        signerInfo.signature
      )
    ).toBe(true)
  })

  it('does not modify the canonical bytes passed in', async () => {
    const canonical = await makePdf()
    const before = createHash('sha256').update(canonical).digest('hex')
    const { certPem } = makeIdentity()

    preparePadesSigning(canonical, meta, certPem)

    expect(createHash('sha256').update(canonical).digest('hex')).toBe(before)
  })

  it('writes reason, location, contact info and creator into the signature dictionary', async () => {
    const canonical = await makePdf()
    const { certPem } = makeIdentity()

    const { pdf } = preparePadesSigning(canonical, meta, certPem)
    const text = pdf.toString('latin1')

    expect(text).toContain('/Reason')
    expect(text).toContain('/Location')
    expect(text).toContain('/ContactInfo')
    expect(text).toContain('ETSI.CAdES.detached')
  })
})

describe('verifyPadesSignatures', () => {
  let ca: TestIdentity
  let landlord: TestIdentity
  let tenant: TestIdentity
  let canonical: Buffer
  let signed: Buffer
  let lastSignatureB64: string

  function signOnce(
    pdf: Buffer,
    signer: TestIdentity
  ): { pdf: Buffer; signatureB64: string } {
    const prepared = preparePadesSigning(pdf, meta, signer.certPem, [
      ca.certPem,
    ])
    const signatureB64 = signWith(
      signer.privateKey,
      prepared.signedAttrsDigestHex
    )
    return {
      pdf: embedPadesSignature(prepared, signatureB64, signer.certPem, [
        ca.certPem,
      ]),
      signatureB64,
    }
  }

  beforeAll(async () => {
    ca = makeCa()
    landlord = makeSigner(ca, '0a', 'Landlord')
    tenant = makeSigner(ca, '0b', 'Tống Phan Kim Thạch')
    canonical = await makePdf()
    const first = signOnce(canonical, landlord)
    const second = signOnce(first.pdf, tenant)
    signed = second.pdf
    lastSignatureB64 = second.signatureB64
  })

  it('accepts two valid incremental signatures from a trusted CA', () => {
    const result = verifyPadesSignatures(signed, {
      trustedCaPems: [ca.certPem],
      expectedSerials: ['0A', '000b'],
    })

    expect(result.status).toBe('valid')
    expect(result.signatures).toHaveLength(2)
    expect(result.signatures.map(s => s.valid)).toEqual([true, true])
    expect(result.signatures.map(s => s.signerSerial)).toEqual(['a', 'b'])
    expect(result.signatures.map(s => s.signerSubjectCN)).toEqual([
      'Landlord',
      'Tống Phan Kim Thạch',
    ])
    expect(result.signatures[0]?.signingTime).toEqual(expect.any(String))
  })

  it('reports PADES_DIGEST_MISMATCH when one signed byte changes', () => {
    const tampered = Buffer.from(signed)
    tampered[20] = tampered[20] === 0x41 ? 0x42 : 0x41

    const result = verifyPadesSignatures(tampered, {
      trustedCaPems: [ca.certPem],
    })

    expect(result.status).toBe('invalid')
    expect(result.signatures.map(s => s.errorCode)).toEqual([
      'PADES_DIGEST_MISMATCH',
      'PADES_DIGEST_MISMATCH',
    ])
  })

  it('reports PADES_BYTERANGE_INVALID when bytes are appended after the last signature', () => {
    const tampered = Buffer.concat([signed, Buffer.from('% unsigned')])

    const result = verifyPadesSignatures(tampered, {
      trustedCaPems: [ca.certPem],
    })

    expect(result.status).toBe('invalid')
    expect(result.signatures[1]?.errorCode).toBe('PADES_BYTERANGE_INVALID')
  })

  it('rejects a tampered /Contents signature value', () => {
    const text = signed.toString('latin1')
    const sigHex = Buffer.from(lastSignatureB64, 'base64')
      .toString('hex')
      .toUpperCase()
    const at = text.indexOf(sigHex) + 10
    expect(at).toBeGreaterThan(10)
    const tampered = Buffer.from(signed)
    tampered[at] = tampered[at] === 0x30 ? 0x31 : 0x30

    const result = verifyPadesSignatures(tampered, {
      trustedCaPems: [ca.certPem],
    })

    expect(result.status).toBe('invalid')
    expect(['PADES_SIGNATURE_INVALID', 'PADES_PARSE_FAILED']).toContain(
      result.signatures[1]?.errorCode
    )
  })

  it('reports PADES_CHAIN_UNTRUSTED for a CA outside the trust list', () => {
    const result = verifyPadesSignatures(signed, {
      trustedCaPems: [makeCa('Other CA').certPem],
    })

    expect(result.status).toBe('invalid')
    expect(result.signatures.map(s => s.errorCode)).toEqual([
      'PADES_CHAIN_UNTRUSTED',
      'PADES_CHAIN_UNTRUSTED',
    ])
  })

  it('fails closed with PADES_CHAIN_UNTRUSTED when no CA is configured', () => {
    const result = verifyPadesSignatures(signed, { trustedCaPems: [] })

    expect(result.status).toBe('invalid')
    expect(result.signatures[0]?.errorCode).toBe('PADES_CHAIN_UNTRUSTED')
  })

  it('reports PADES_NO_SIGNATURE and not-available for an unsigned PDF', () => {
    const result = verifyPadesSignatures(canonical, {
      trustedCaPems: [ca.certPem],
    })

    expect(result.status).toBe('not-available')
    expect(result.errorCode).toBe('PADES_NO_SIGNATURE')
    expect(result.signatures).toEqual([])
  })

  it('reports PADES_CERT_SERIAL_MISMATCH when the signer serial is not expected', () => {
    const result = verifyPadesSignatures(signed, {
      trustedCaPems: [ca.certPem],
      expectedSerials: ['0a'],
    })

    expect(result.status).toBe('invalid')
    expect(result.signatures.map(s => s.errorCode)).toEqual([
      undefined,
      'PADES_CERT_SERIAL_MISMATCH',
    ])
  })
})

describe('verifyProviderSignature', () => {
  it('accepts the SmartCA signature over signedAttrs and rejects forged or untrusted ones', async () => {
    const ca = makeCa()
    const signer = makeSigner(ca, '0c', 'Signer')
    const prepared = preparePadesSigning(await makePdf(), meta, signer.certPem)
    const input = {
      signedAttrsDigestHex: prepared.signedAttrsDigestHex,
      signerPem: signer.certPem,
      chainPem: [ca.certPem],
      trustedCaPems: [ca.certPem],
    }

    expect(
      verifyProviderSignature({
        ...input,
        signatureBase64: signWith(
          signer.privateKey,
          prepared.signedAttrsDigestHex
        ),
      })
    ).toBeNull()
    expect(
      verifyProviderSignature({
        ...input,
        signatureBase64: signWith(ca.privateKey, prepared.signedAttrsDigestHex),
      })
    ).toBe('PADES_SIGNATURE_INVALID')
    expect(
      verifyProviderSignature({
        ...input,
        trustedCaPems: [makeCa('Other').certPem],
        signatureBase64: signWith(
          signer.privateKey,
          prepared.signedAttrsDigestHex
        ),
      })
    ).toBe('PADES_CHAIN_UNTRUSTED')
  })
})
