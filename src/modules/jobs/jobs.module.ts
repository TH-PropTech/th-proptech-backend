import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { PropertiesModule } from '../properties/properties.module'
import { RentalModule } from '../rental/rental.module'
import { ContractsModule } from '../contracts/contracts.module'
import { PaymentsModule } from '../payments/payments.module'
import { BaseJob } from './base-job'
import { JobsController } from './controllers/jobs.controller'
import {
  MoveInHandoverDeadlineJob,
  MoveInSettlementOverdueJob,
} from './jobs/move-in-settlement.job'
import {
  RentalOpsApplyDueAmendmentsJob,
  RentalOpsExpireAttemptsJob,
  RentalOpsExpireDepositAgreementsJob,
  RentalOpsMarkSettlementsOverdueJob,
  RentalOpsProcessMoveOutDeadlinesJob,
  RentalOpsProcessPaymentRemindersJob,
  RentalOpsAssessLatePenaltiesJob,
} from './jobs/rental-ops.job'
import { ContractTerminationJob } from './jobs/contract-termination.job'
import { SmartCaPendingSessionsJob } from './jobs/smartca-pending-sessions.job'
import { SystemConfig } from '../properties/schemas/system-config.schema'
import { ActivityLog } from '../activity-log/schemas/activity-log.schema'
import { Contract } from '../contracts/schemas/contract.schema'
import { ContractTerminationRequest } from '../contracts/schemas/contract-termination-request.schema'
import { MoveOutHandover } from '../rental/schemas/move-out-handover.schema'
import { MoveInSettlement } from '../rental/schemas/move-in-settlement.schema'
import { Payment } from '../payments/schemas/payment.schema'
import { JOBS, JobManagerService } from './services/job-manager.service'

const JOB_CLASSES = [
  MoveInSettlementOverdueJob,
  MoveInHandoverDeadlineJob,
  RentalOpsExpireAttemptsJob,
  RentalOpsExpireDepositAgreementsJob,
  RentalOpsProcessPaymentRemindersJob,
  RentalOpsAssessLatePenaltiesJob,
  RentalOpsMarkSettlementsOverdueJob,
  RentalOpsApplyDueAmendmentsJob,
  RentalOpsProcessMoveOutDeadlinesJob,
  ContractTerminationJob,
  SmartCaPendingSessionsJob,
]

/**
 * Vận hành: gom mọi tác vụ theo lịch. Chỉ import một chiều các module domain
 * để lấy service; không module domain nào import JobsModule.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      SystemConfig,
      ActivityLog,
      Contract,
      ContractTerminationRequest,
      Payment,
      MoveOutHandover,
      MoveInSettlement,
    ]),
    PropertiesModule,
    RentalModule,
    ContractsModule,
    PaymentsModule,
  ],
  controllers: [JobsController],
  providers: [
    ...JOB_CLASSES,
    {
      provide: JOBS,
      useFactory: (...jobs: BaseJob[]): BaseJob[] => jobs,
      inject: JOB_CLASSES,
    },
    JobManagerService,
  ],
  exports: [JobManagerService],
})
export class JobsModule {}
