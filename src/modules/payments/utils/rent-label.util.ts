/** Nhãn kỳ tiền thuê hiển thị cho người dùng: `Tiền thuê tháng MM/YYYY`. */
export function rentPeriodLabel(periodKey?: string | null): string {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(periodKey?.trim() ?? '')
  return match ? `Tiền thuê tháng ${match[2]}/${match[1]}` : 'Tiền thuê'
}
