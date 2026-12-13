import { Logger } from '@nestjs/common'
import type { Repository } from 'typeorm'
import type { Payment } from '../../payments/schemas/payment.schema'
import type { NotificationsService } from '../../notifications/services/notifications.service'
import type { Contract } from '../schemas/contract.schema'
import type { ContractTerminationRequest } from '../schemas/contract-termination-request.schema'

const logger = new Logger('TerminationEffective')

/**
 * Chấm dứt có hiệu lực: các kỳ tiền thuê `unpaid` có hạn sau ngày hiệu lực chuyển `waived`
 * (kỳ hạn trước hoặc đúng ngày hiệu lực vẫn phải trả). Dùng chung cho job hằng ngày và
 * cho thỏa thuận chấm dứt có hiệu lực ngay khi bên kia đồng ý.
 */
export async function waiveRentAfter(
  paymentRepository: Repository<Payment>,
  contractId: string,
  effectiveDate: Date
): Promise<void> {
  const unpaidPayments = await paymentRepository.find({
    where: { contractId, status: 'unpaid' },
  })
  for (const payment of unpaidPayments) {
    if (
      payment.dueDate &&
      new Date(payment.dueDate).getTime() > new Date(effectiveDate).getTime()
    ) {
      payment.status = 'waived'
      await paymentRepository.save(payment)
    }
  }
}

/** Báo cả hai bên hợp đồng đã chính thức chấm dứt hiệu lực. */
export async function notifyTerminationEffective(
  notificationsService: NotificationsService | undefined,
  request: ContractTerminationRequest,
  contract: Contract
): Promise<void> {
  if (!notificationsService) return
  const requestId = request._id.toHexString()
  for (const recipientId of [request.initiatorId, request.counterpartyId]) {
    try {
      await notificationsService.createNotification(
        recipientId,
        'Hợp đồng đã chấm dứt hiệu lực',
        `Hợp đồng ${contract.contractCode || ''} đã chính thức chấm dứt hiệu lực vào ngày ${request.effectiveDate.toLocaleDateString('vi-VN')}. Vui lòng phối hợp thực hiện biên bản trả nhà và quyết toán cọc.`,
        'CONTRACT_TERMINATION_EFFECTIVE',
        { contractId: request.contractId, requestId }
      )
    } catch (err) {
      logger.warn(`Could not send notification: ${String(err)}`)
    }
  }
}

/** Báo hai bên quá hạn trả nhà (Điều 9 khoản 7): khách phải trả tiền thuê cho thời gian chậm trả. */
export async function notifyMoveOutOverdue(
  notificationsService: NotificationsService | undefined,
  request: ContractTerminationRequest,
  contract: Contract
): Promise<void> {
  if (!notificationsService) return
  const effective = new Date(request.effectiveDate).toLocaleDateString(
    'vi-VN',
    { timeZone: 'Asia/Ho_Chi_Minh' }
  )
  for (const recipientId of [contract.tenantId, contract.landlordId]) {
    try {
      await notificationsService.createNotification(
        recipientId,
        'Quá hạn trả nhà',
        `Hợp đồng ${contract.contractCode || ''} đã chấm dứt từ ngày ${effective} nhưng chưa có biên bản trả nhà. Khách thuê phải trả tiền thuê cho thời gian chậm trả nhà; khoản này được khấu trừ qua bảng khấu trừ cọc.`,
        'CONTRACT_TERMINATION_EFFECTIVE',
        { contractId: request.contractId, requestId: request._id.toHexString() }
      )
    } catch (err) {
      logger.warn(`Could not send notification: ${String(err)}`)
    }
  }
}
