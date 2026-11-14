import { Injectable, Optional } from '@nestjs/common'
import { CronExpression } from '@nestjs/schedule'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { mongoIn } from '../../../common/utils/mongo-in'
import { ObjectId } from 'mongodb'
import { BaseJob } from '../base-job'
import { Contract } from '../../contracts/schemas/contract.schema'
import { ContractTerminationRequest } from '../../contracts/schemas/contract-termination-request.schema'
import { ContractsService } from '../../contracts/services/contracts.service'
import { Payment } from '../../payments/schemas/payment.schema'
import { NotificationsService } from '../../notifications/services/notifications.service'
import { startOfDayVietnam } from '../../contracts/utils/termination-dates'

@Injectable()
export class ContractTerminationJob extends BaseJob {
  readonly name = 'contract-termination-effective'
  readonly description =
    'Chấm dứt các hợp đồng có yêu cầu hoặc thông báo đến ngày hiệu lực (hằng ngày 01:00)'
  readonly cron = CronExpression.EVERY_DAY_AT_1AM

  constructor(
    @InjectRepository(Contract)
    private readonly contractRepo: Repository<Contract>,
    @InjectRepository(ContractTerminationRequest)
    private readonly requestRepo: Repository<ContractTerminationRequest>,
    @InjectRepository(Payment)
    private readonly paymentRepo: Repository<Payment>,
    private readonly contractsService: ContractsService,
    @Optional() private readonly notificationsService?: NotificationsService
  ) {
    super()
  }

  async run(now = new Date()): Promise<number> {
    const today = startOfDayVietnam(now)
    const pendingRequests = await this.requestRepo.find({
      where: {
        status: mongoIn(['accepted', 'delivered']),
      },
    })

    let processedCount = 0

    for (const request of pendingRequests) {
      if (
        startOfDayVietnam(request.effectiveDate).getTime() > today.getTime()
      ) {
        continue
      }

      // Lỗi của một yêu cầu không được chặn các yêu cầu còn lại
      try {
        if (await this.processRequest(request)) processedCount++
      } catch (err) {
        this.logger.error(
          `Termination job failed for request ${request._id.toHexString()}: ${String(err)}`
        )
      }
    }

    return processedCount
  }

  /** Trả về true khi yêu cầu được áp dụng (chuyển `effective`). */
  private async processRequest(
    request: ContractTerminationRequest
  ): Promise<boolean> {
    if (!ObjectId.isValid(request.contractId)) return false
    const contract = await this.contractRepo.findOne({
      where: { _id: new ObjectId(request.contractId) },
    })
    if (!contract) return false

    const requestIdStr = request._id.toHexString()

    // 1. Chấm dứt hợp đồng (idempotent, không nhả căn)
    if (contract.status === 'active') {
      await this.contractsService.applyTermination(contract, {
        actorId: request.initiatorId,
        reasonCode: request.groundCode,
        reason: request.reason,
        idempotencyKey: `termination-job:${requestIdStr}`,
        terminationRequestId: requestIdStr,
        effectiveAt: request.effectiveDate,
      })
    } else if (
      contract.status !== 'terminated' ||
      contract.terminationRequestId !== requestIdStr
    ) {
      // Hợp đồng đã kết thúc theo đường khác (staff chấm dứt, hoàn tất...): yêu cầu không còn hiệu lực
      request.status = 'cancelled'
      await this.requestRepo.save(request)
      return false
    }

    // 2. Chuyển các kỳ tiền thuê unpaid có dueDate > effectiveDate sang waived
    const unpaidPayments = await this.paymentRepo.find({
      where: {
        contractId: request.contractId,
        status: 'unpaid',
      },
    })

    for (const payment of unpaidPayments) {
      if (
        payment.dueDate &&
        new Date(payment.dueDate).getTime() >
          new Date(request.effectiveDate).getTime()
      ) {
        payment.status = 'waived'
        await this.paymentRepo.save(payment)
      }
    }

    // 3. Chuyển request sang effective
    request.status = 'effective'
    await this.requestRepo.save(request)

    // 4. Gửi thông báo cho hai bên
    await this.notifyBoth(request, contract, requestIdStr)
    return true
  }

  private async notifyBoth(
    request: ContractTerminationRequest,
    contract: Contract,
    requestIdStr: string
  ): Promise<void> {
    if (!this.notificationsService) return
    for (const recipientId of [request.initiatorId, request.counterpartyId]) {
      try {
        await this.notificationsService.createNotification(
          recipientId,
          'Hợp đồng đã chấm dứt hiệu lực',
          `Hợp đồng ${contract.contractCode || ''} đã chính thức chấm dứt hiệu lực vào ngày ${request.effectiveDate.toLocaleDateString('vi-VN')}. Vui lòng phối hợp thực hiện biên bản trả nhà và quyết toán cọc.`,
          'CONTRACT_TERMINATION_EFFECTIVE',
          { contractId: request.contractId, requestId: requestIdStr }
        )
      } catch (err) {
        this.logger.warn(`Could not send notification: ${String(err)}`)
      }
    }
  }
}
