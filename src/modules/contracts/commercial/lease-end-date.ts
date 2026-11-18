/** Ngày kết thúc thuê = ngày bắt đầu cộng số tháng thuê; dùng chung cho lúc khóa nội dung và bản xem trước. */
export function computeLeaseEndDate(
  startDate: Date | string,
  durationMonths: number
): Date {
  const end = new Date(startDate)
  end.setMonth(end.getMonth() + durationMonths)
  return end
}
