import { createHash, timingSafeEqual } from 'node:crypto'

const MIN_KEY_LENGTH = 24

/**
 * Cổng ẩn cho tester: endpoint POST /contracts/:id/tester-sign chỉ mở khi
 * TESTER_SIGN_KEY được đặt (>= 24 ký tự) và request gửi đúng khoá qua header
 * `x-tester-key`. Không đặt biến → luôn đóng, kể cả ở production.
 */
export function isTesterSignKeyValid(
  provided: string | undefined,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  const expected = env['TESTER_SIGN_KEY']
  if (!expected || expected.length < MIN_KEY_LENGTH || !provided) return false
  const digest = (value: string): Buffer =>
    createHash('sha256').update(value).digest()
  return timingSafeEqual(digest(provided), digest(expected))
}
