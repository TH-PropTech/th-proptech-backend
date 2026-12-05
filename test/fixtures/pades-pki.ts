import { generateKeyPairSync } from 'node:crypto'
import forge from 'node-forge'

/** PKI thử nghiệm: một CA tự cấp và chứng thư người ký do CA đó cấp (RSA 2048). */
export type TestIdentity = {
  privateKey: forge.pki.rsa.PrivateKey
  cert: forge.pki.Certificate
  certPem: string
}

const DAY_MS = 86_400_000

function rsaKeys(): {
  privateKey: forge.pki.rsa.PrivateKey
  publicKey: forge.pki.rsa.PublicKey
} {
  // Node sinh khóa nhanh hơn node-forge thuần JS rất nhiều.
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pem = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString()
  const forgeKey = forge.pki.privateKeyFromPem(pem)
  return {
    privateKey: forgeKey,
    publicKey: forge.pki.setRsaPublicKey(forgeKey.n, forgeKey.e),
  }
}

function issue(input: {
  serial: string
  commonName: string
  isCa: boolean
  issuer?: TestIdentity
}): TestIdentity {
  const keys = rsaKeys()
  const cert = forge.pki.createCertificate()
  cert.publicKey = keys.publicKey
  cert.serialNumber = input.serial
  cert.validity.notBefore = new Date(Date.now() - DAY_MS)
  cert.validity.notAfter = new Date(Date.now() + DAY_MS)
  // Chứng thư VNPT SmartCA mã hóa CN bằng UTF8String (tên có dấu tiếng Việt).
  const subject = [
    {
      name: 'commonName',
      value: input.commonName,
      valueTagClass: forge.asn1.Type.UTF8,
    },
  ] as unknown as forge.pki.CertificateField[]
  cert.setSubject(subject)
  cert.setIssuer(input.issuer ? input.issuer.cert.subject.attributes : subject)
  cert.setExtensions([
    { name: 'basicConstraints', cA: input.isCa },
    input.isCa
      ? { name: 'keyUsage', keyCertSign: true, cRLSign: true }
      : { name: 'keyUsage', digitalSignature: true, nonRepudiation: true },
  ])
  cert.sign(
    input.issuer?.privateKey ?? keys.privateKey,
    forge.md.sha256.create()
  )
  return {
    privateKey: keys.privateKey,
    cert,
    certPem: forge.pki.certificateToPem(cert),
  }
}

export function makeCa(commonName = 'Test Root CA'): TestIdentity {
  return issue({ serial: '01', commonName, isCa: true })
}

export function makeSigner(
  ca: TestIdentity,
  serial: string,
  commonName: string
): TestIdentity {
  return issue({ serial, commonName, isCa: false, issuer: ca })
}

/** Giả lập SmartCA: ký RSA PKCS#1 v1.5 trên hash đã cho, trả base64. */
export function signHash(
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
