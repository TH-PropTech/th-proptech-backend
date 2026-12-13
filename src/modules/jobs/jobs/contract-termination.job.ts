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
import { isTerminableContract } from '../../contracts/utils/terminable-contract'
import {
  notifyMoveOutOverdue,
  notifyTerminationEffective,
  waiveRentAfter,
} from '../../contracts/utils/termination-effective'
import { MoveOutHandover } from '../../rental/schemas/move-out-handover.schema'
import { MoveInSettlement } from '../../rental/schemas/move-in-settlement.schema'
import { isTerminatedBeforeMoveIn } from '../../rental/utils/move-out.util'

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
    @Optional() private readonly notificationsService?: NotificationsService,
    @Optional()
    @InjectRepository(MoveOutHandover)
    private readonly moveOutRepo?: Repository<MoveOutHandover>,
    @Optional()
    @InjectRepository(MoveInSettlement)
    private readonly moveInRepo?: Repository<MoveInSettlement>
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

    await this.notifyMoveOutOverdue(today)
    return processedCount
  }

  /**
   * Hạn trả nhà là ngày hiệu lực. Qua ngày đó mà chưa có biên bản trả nhà và khách chưa
   * báo đã trả nhà thì báo hai bên một lần; không tự mở lại căn.
   */
  private async notifyMoveOutOverdue(today: Date): Promise<void> {
    if (!this.moveOutRepo) return
    // shortcut: quét mọi yêu cầu effective chưa báo rồi lọc trong bộ nhớ; thêm index nếu số yêu cầu lớn.
    const effective = await this.requestRepo.find({
      // `null` khớp cả bản ghi chưa có field này (yêu cầu cũ).
      where: { status: 'effective', moveOutOverdueNotifiedAt: null } as never,
    })
    for (const request of effective) {
      if (
        request.moveOutOverdueNotifiedAt ||
        startOfDayVietnam(request.effectiveDate).getTime() >= today.getTime()
      )
        continue
      try {
        await this.notifyOneOverdue(request)
      } catch (err) {
        this.logger.error(
          `Move-out overdue notice failed for request ${request._id.toHexString()}: ${String(err)}`
        )
      }
    }
  }

  private async notifyOneOverdue(
    request: ContractTerminationRequest
  ): Promise<void> {
    if (!ObjectId.isValid(request.contractId)) return
    const contract = await this.contractRepo.findOne({
      where: { _id: new ObjectId(request.contractId) },
    })
    if (
      !contract ||
      contract.status !== 'terminated' ||
      contract.terminationRequestId !== request._id.toHexString() ||
      contract.moveOutReturnNotice
    )
      return
    const contractId = request.contractId
    if (await this.moveOutRepo?.findOne({ where: { contractId } })) return
    const moveIn = await this.moveInRepo?.findOne({ where: { contractId } })
    if (isTerminatedBeforeMoveIn(contract.status, moveIn)) return
    await notifyMoveOutOverdue(this.notificationsService, request, contract)
    request.moveOutOverdueNotifiedAt = new Date()
    await this.requestRepo.save(request)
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
    if (isTerminableContract(contract)) {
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
    await waiveRentAfter(
      this.paymentRepo,
      request.contractId,
      request.effectiveDate
    )

    // 3. Chuyển request sang effective
    request.status = 'effective'
    await this.requestRepo.save(request)

    // 4. Gửi thông báo cho hai bên
    await notifyTerminationEffective(
      this.notificationsService,
      request,
      contract
    )
    return true
  }
}
