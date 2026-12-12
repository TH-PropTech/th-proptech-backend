import {
  BadRequestException,
  Controller,
  Body,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common'
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import { Roles } from '../../../common/decorators/roles.decorator'
import { RolesGuard } from '../../../common/guards/roles.guard'
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard'
import type { UserPayload } from '../../auth/interfaces/auth.interface'
import { Payment } from '../schemas/payment.schema'
import { PaymentsService, type PaymentView } from '../services/payments.service'
import { WaivePenaltyDto } from '../dto/waive-penalty.dto'

const MAX_CONTRACT_IDS = 50

@ApiTags('payments')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get()
  @Roles('tenant', 'landlord', 'staff', 'admin')
  @ApiQuery({ name: 'contractId', required: false })
  @ApiQuery({
    name: 'contractIds',
    required: false,
    description: `CSV, tối đa ${MAX_CONTRACT_IDS} id. 400 CONTRACT_IDS_TOO_MANY khi vượt; 403 PAYMENT_ACCESS_DENIED khi có hợp đồng không thuộc người gọi.`,
  })
  getByContract(
    @Query('contractId') contractId: string | undefined,
    @Query('contractIds') contractIds: string | undefined,
    @CurrentUser() user: UserPayload
  ): Promise<PaymentView[]> {
    if (!user?._id) throw new BadRequestException('CONTRACT_ID_REQUIRED')
    const isStaff =
      user.roles?.some(role => ['staff', 'admin'].includes(role)) ?? false
    if (contractId) {
      return this.paymentsService.getByContract(contractId, user._id, isStaff)
    }
    const ids = [
      ...new Set(
        (typeof contractIds === 'string' ? contractIds : '')
          .split(',')
          .map(id => id.trim())
          .filter(Boolean)
      ),
    ]
    if (ids.length === 0) throw new BadRequestException('CONTRACT_ID_REQUIRED')
    if (ids.length > MAX_CONTRACT_IDS) {
      throw new BadRequestException('CONTRACT_IDS_TOO_MANY')
    }
    return this.paymentsService.getByContracts(ids, user._id, isStaff)
  }

  @Get('overdue')
  @Roles('staff', 'admin')
  getOverdue(): Promise<Payment[]> {
    return this.paymentsService.getOverdue()
  }

  @Post('overdue/process')
  @Roles('staff', 'admin')
  async processOverdue(): Promise<{ overdue: number; reminders: number }> {
    return this.paymentsService.processReminders()
  }

  @Post(':id/confirm')
  @Roles('staff', 'admin')
  confirm(
    @Param('id') paymentId: string,
    @CurrentUser('id') actorId: string
  ): Promise<Payment> {
    return this.paymentsService.confirmPayment(paymentId, actorId, true)
  }

  @Post(':id/waive-penalty')
  // Quyền được kiểm bằng @Roles('landlord') và đối chiếu chủ nhà của hợp đồng trong service.
  @Roles('landlord')
  waivePenalty(
    @Param('id') paymentId: string,
    @Body() body: WaivePenaltyDto,
    @CurrentUser('id') landlordId: string
  ): Promise<Payment> {
    return this.paymentsService.waivePenalty(paymentId, landlordId, body.reason)
  }

  @Post(':id/waive')
  @Roles('admin')
  waive(
    @Param('id') paymentId: string,
    @Body() body: { reason: string },
    @CurrentUser('id') actorId: string
  ): Promise<Payment> {
    return this.paymentsService.waivePlatformFee(
      paymentId,
      actorId,
      body.reason
    )
  }
}
