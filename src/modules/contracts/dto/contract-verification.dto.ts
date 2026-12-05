import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

const LAYER_STATUSES = ['valid', 'mismatch', 'not-recorded', 'unavailable']
const PADES_ERROR_CODES = [
  'PADES_BYTERANGE_INVALID',
  'PADES_DIGEST_MISMATCH',
  'PADES_SIGNATURE_INVALID',
  'PADES_CHAIN_UNTRUSTED',
  'PADES_CERT_SERIAL_MISMATCH',
  'PADES_NO_SIGNATURE',
  'PADES_PARSE_FAILED',
]

export class IntegrityLayerDto {
  @ApiProperty({ enum: LAYER_STATUSES })
  status!: 'valid' | 'mismatch' | 'not-recorded' | 'unavailable'

  @ApiProperty({ type: String, nullable: true })
  hash!: string | null

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      'Lớp offChain: SEMANTIC_HASH_MISMATCH (payload canonical dựng lại ≠ contentLockedHash), CONTRACT_HASH_MISMATCH, LEGACY_NO_SEMANTIC_HASH (hợp đồng neo artifact chưa có contentLockedHash) hoặc mã lỗi khi không dựng lại được. Lớp onChain: HASH_MISMATCH, SEMANTIC_HASH_MISMATCH, NOT_FOUND, PEER_DIVERGENCE (hai peer trả khác nhau) hoặc "<peer>: <lỗi>" khi một peer không truy vấn được.',
  })
  reason?: string | null
}

export class IntegrityLayersDto {
  @ApiProperty({
    type: IntegrityLayerDto,
    description:
      'Lớp 1: hash(payload canonical dựng lại từ MongoDB) so với contentLockedHash.',
  })
  offChain!: IntegrityLayerDto

  @ApiProperty({ type: IntegrityLayerDto })
  artifact!: IntegrityLayerDto

  @ApiProperty({ type: IntegrityLayerDto })
  onChain!: IntegrityLayerDto
}

export class PadesSignatureCheckDto {
  @ApiProperty({ description: 'Thứ tự chữ ký trong PDF (ký nối tiếp).' })
  index!: number

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Serial chứng thư người ký (hex thường, bỏ 0 đầu).',
  })
  signerSerial!: string | null

  @ApiProperty({ type: String, nullable: true })
  signerSubjectCN!: string | null

  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  signingTime!: string | null

  @ApiProperty()
  valid!: boolean

  @ApiPropertyOptional({ enum: PADES_ERROR_CODES })
  errorCode?: string
}

export class OnChainPeerResultDto {
  @ApiProperty({ example: 'peer0.org1.example.com' })
  peer!: string

  @ApiPropertyOptional({
    type: Object,
    description: 'Phản hồi verifyContract của peer này (vắng khi lỗi).',
  })
  result?: unknown

  @ApiPropertyOptional({
    description: 'Lỗi truy vấn peer (vắng khi thành công).',
  })
  error?: string
}

export class ContractVerificationDto {
  @ApiProperty({ type: Boolean, nullable: true })
  isValid!: boolean | null

  @ApiProperty({
    enum: ['valid', 'invalid', 'not-recorded', 'unavailable'],
    description:
      'Chỉ `valid` khi 3 lớp hash khớp và signatureIntegrity không phải `invalid`. Hai peer lệch nhau (PEER_DIVERGENCE) hoặc một peer lỗi → `unavailable`.',
  })
  verificationStatus!: 'valid' | 'invalid' | 'not-recorded' | 'unavailable'

  @ApiProperty()
  currentHash!: string

  @ApiProperty({ type: String, nullable: true })
  storedHash!: string | null

  @ApiProperty({ type: String, nullable: true })
  blockchainAddress!: string | null

  @ApiProperty({
    type: Object,
    nullable: true,
    description: 'Phản hồi verifyContract của peer chính.',
  })
  onChain!: unknown

  @ApiProperty({
    type: [OnChainPeerResultDto],
    description:
      'Phản hồi từng peer đã hỏi ở Lớp 3 (peer chính trước); rỗng khi không truy vấn sổ cái.',
  })
  onChainPeers!: OnChainPeerResultDto[]

  @ApiProperty({
    description:
      'Số peer đã hỏi ở Lớp 3: 0 khi không truy vấn, 1 khi chưa cấu hình peer thứ hai, 2 khi có.',
  })
  peersQueried!: number

  @ApiProperty({ type: String, nullable: true })
  semanticHash!: string | null

  @ApiProperty({ type: String, nullable: true })
  artifactHash!: string | null

  @ApiProperty({ type: IntegrityLayersDto })
  layers!: IntegrityLayersDto

  @ApiProperty({
    enum: ['valid', 'invalid', 'not-available'],
    description:
      'Kết quả xác minh mật mã PAdES của PDF đã ký mới nhất; `not-available` khi không có PDF PAdES.',
  })
  signatureIntegrity!: 'valid' | 'invalid' | 'not-available'

  @ApiProperty({ type: [PadesSignatureCheckDto] })
  padesSignatures!: PadesSignatureCheckDto[]

  @ApiProperty({ enum: ['valid', 'invalid', 'not-available'] })
  amendmentChainIntegrity!: 'valid' | 'invalid' | 'not-available'
}
