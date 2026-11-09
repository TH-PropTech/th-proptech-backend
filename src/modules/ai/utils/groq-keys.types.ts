import type { ObjectId } from 'typeorm'
import type { CheckResult } from './groq-probe'

export type GroqKeyAction = 'disable' | 'enable' | 'reset'

/** Admin-facing view of a stored key. `key` is the mask, never the raw key. */
export interface GroqKeyItem {
  _id: string
  key: string
  status: GroqKeyStatus
  cooldownUntil: number
  usageCount: number
  failCount: number
  lastUsedAt: number
  lastError?: string | undefined
  createdAt: number
  check?: CheckResult | undefined
}

export interface AddGroqKeysResult {
  added: number
  duplicated: number
}

export type GroqKeyStatus = 'active' | 'invalid' | 'disabled'

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — G-CFG2: thay bằng `SystemConfig{scope:'groq-key'}`
 * (`properties/schemas/system-config.schema.ts`, facade `utils/groq-key.repository.ts`).
 * Giữ file để migration 022 đọc collection cũ; không đăng ký trong `forFeature`.
 * Collection `groq_api_keys` không bị xóa.
 */
export class GroqApiKey {
  _id!: ObjectId

  /** AES-256-GCM ciphertext of the raw key (see groq-key-crypto.ts). */
  keyEnc!: string

  /** HMAC fingerprint of the raw key; unique, used for dedupe and lookup. */
  keyHash!: string

  /** Display mask, e.g. "gsk_abcd...wxyz". */
  keyMask!: string

  status!: GroqKeyStatus

  /** Epoch ms; 0 means ready. */
  cooldownUntil!: number

  usageCount!: number

  failCount!: number

  /** Epoch ms of the last time the key was handed out. */
  lastUsedAt!: number

  lastError?: string

  /** Epoch ms of creation; used as the FIFO order for picking keys. */
  createdAt!: number

  /** Result of the most recent probe, saved by an admin check. */
  check?: CheckResult
}
