const VIETNAM_TIME_ZONE = 'Asia/Ho_Chi_Minh'
export const MIN_TERMINATION_NOTICE_DAYS = 30

/**
 * Trả về chuỗi ngày YYYY-MM-DD theo múi giờ Việt Nam
 */
export function formatVietnamDate(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: VIETNAM_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

/**
 * Chuyển một Date thành Date bắt đầu ngày (00:00:00.000) theo ngày dương lịch tại Việt Nam
 */
export function startOfDayVietnam(date: Date | string): Date {
  const d = typeof date === 'string' ? new Date(date) : date
  const ymd = formatVietnamDate(d)
  const parts = ymd.split('-').map(Number)
  const year = parts[0] ?? 1970
  const month = parts[1] ?? 1
  const day = parts[2] ?? 1
  return new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0))
}

/**
 * Cộng số ngày theo lịch Việt Nam
 */
export function addDaysVietnam(date: Date | string, days: number): Date {
  const start = startOfDayVietnam(date)
  const result = new Date(start.getTime())
  result.setUTCDate(result.getUTCDate() + days)
  return result
}

/**
 * Tính số ngày báo trước tối thiểu áp dụng theo Luật Nhà ở 2023 Điều 172 khoản 4
 * max(contract.terminationNoticeDays, 30)
 */
export function calculateNoticeDaysApplied(
  contractNoticeDays?: number | null
): number {
  const days = Number(contractNoticeDays)
  if (Number.isFinite(days) && days > MIN_TERMINATION_NOTICE_DAYS) {
    return days
  }
  return MIN_TERMINATION_NOTICE_DAYS
}

/**
 * Tính ngày hiệu lực sớm nhất cho thông báo đơn phương
 */
export function calculateEarliestEffectiveDate(
  deliveredAt: Date | string,
  contractNoticeDays?: number | null
): Date {
  const noticeDays = calculateNoticeDaysApplied(contractNoticeDays)
  return addDaysVietnam(deliveredAt, noticeDays)
}

export interface TerminationDateValidationResult {
  valid: boolean
  earliestEffectiveDate?: Date
  errorCode?:
    | 'TERMINATION_NOTICE_TOO_SHORT'
    | 'TERMINATION_EFFECTIVE_DATE_INVALID'
    | 'TERMINATION_EFFECTIVE_DATE_IN_PAST'
    | 'TERMINATION_EFFECTIVE_DATE_AFTER_END'
    | 'TERMINATION_CONTRACT_ENDS_BEFORE_NOTICE'
  message?: string
}

/**
 * Kiểm tra tính hợp lệ của ngày hiệu lực chấm dứt hợp đồng (Design D3)
 */
export function validateTerminationEffectiveDate(input: {
  mode: 'agreement' | 'unilateral'
  effectiveDate: Date | string
  deliveredAt?: Date | string
  contractNoticeDays?: number | null
  contractEndDate?: Date | string | null
}): TerminationDateValidationResult {
  const effectiveDay = startOfDayVietnam(input.effectiveDate)
  const today = startOfDayVietnam(input.deliveredAt ?? new Date())

  if (input.mode === 'agreement') {
    // agreement: today <= effectiveDate <= contract.endDate
    if (effectiveDay.getTime() < today.getTime()) {
      return {
        valid: false,
        errorCode: 'TERMINATION_EFFECTIVE_DATE_IN_PAST',
        message: 'Ngày hiệu lực thỏa thuận chấm dứt không được ở trong quá khứ',
      }
    }

    if (input.contractEndDate) {
      const endDay = startOfDayVietnam(input.contractEndDate)
      if (effectiveDay.getTime() > endDay.getTime()) {
        return {
          valid: false,
          errorCode: 'TERMINATION_EFFECTIVE_DATE_INVALID',
          message:
            'Ngày hiệu lực thỏa thuận chấm dứt không được muộn hơn ngày kết thúc hợp đồng',
        }
      }
    }

    return { valid: true }
  }

  // unilateral: effectiveDate >= startOfDay(deliveredAt) + max(noticeDays, 30)
  const earliestDate = calculateEarliestEffectiveDate(
    today,
    input.contractNoticeDays
  )

  if (input.contractEndDate) {
    // Đơn phương chấm dứt TRƯỚC hạn: hiệu lực sau ngày hết hạn thì vô nghĩa, hợp đồng
    // đã tự kết thúc theo thời hạn.
    const endDay = startOfDayVietnam(input.contractEndDate)
    if (earliestDate.getTime() > endDay.getTime()) {
      return {
        valid: false,
        errorCode: 'TERMINATION_CONTRACT_ENDS_BEFORE_NOTICE',
        message: `Hợp đồng hết hạn ngày ${formatVietnamDate(endDay)}, trước khi đủ thời hạn báo trước. Không cần đơn phương chấm dứt: hợp đồng sẽ tự kết thúc khi hết hạn.`,
      }
    }
    if (effectiveDay.getTime() > endDay.getTime()) {
      return {
        valid: false,
        errorCode: 'TERMINATION_EFFECTIVE_DATE_AFTER_END',
        earliestEffectiveDate: earliestDate,
        message: `Ngày hiệu lực không được sau ngày hết hạn hợp đồng (${formatVietnamDate(endDay)}).`,
      }
    }
  }

  if (effectiveDay.getTime() < earliestDate.getTime()) {
    return {
      valid: false,
      errorCode: 'TERMINATION_NOTICE_TOO_SHORT',
      earliestEffectiveDate: earliestDate,
      message: `Thời hạn báo trước quá ngắn. Ngày hiệu lực sớm nhất là ${formatVietnamDate(earliestDate)}`,
    }
  }

  return { valid: true, earliestEffectiveDate: earliestDate }
}
