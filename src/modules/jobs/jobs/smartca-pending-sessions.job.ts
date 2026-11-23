import { Injectable } from '@nestjs/common'
import { CronExpression } from '@nestjs/schedule'
import { SmartCaSigningService } from '../../contracts/services/smartca-signing.service'
import { BaseJob } from '../base-job'

/**
 * Ghi nhận chữ ký SmartCA đã duyệt trên app VNPT kể cả khi người ký đã đóng màn
 * hình ký và webhook không tới; quá hạn thì đóng phiên.
 */
@Injectable()
export class SmartCaPendingSessionsJob extends BaseJob {
  readonly name = 'smartca-pending-sessions'
  readonly description =
    'Đối soát phiên ký SmartCA đang chờ với VNPT (mỗi phút)'
  readonly cron = CronExpression.EVERY_MINUTE

  constructor(private readonly service: SmartCaSigningService) {
    super()
  }

  run(): Promise<number> {
    return this.service.reconcilePendingSessions()
  }
}
