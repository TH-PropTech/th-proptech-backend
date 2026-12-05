import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common'
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger'
import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import { Roles } from '../../../common/decorators/roles.decorator'
import { RolesGuard } from '../../../common/guards/roles.guard'
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard'
import type { UserPayload } from '../../auth/interfaces/auth.interface'
import {
  CreateMaintenanceRequestDto,
  MaintenanceRequestDto,
  ResolveMaintenanceRequestDto,
} from '../dto/contract-maintenance.dto'
import {
  ContractMaintenanceService,
  type MaintenanceActor,
} from '../services/contract-maintenance.service'

@ApiTags('contract-maintenance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('contracts/:contractId/maintenance-requests')
export class ContractMaintenanceController {
  constructor(private readonly service: ContractMaintenanceService) {}

  @Get()
  @Roles('admin', 'staff', 'landlord', 'tenant')
  @ApiOperation({ summary: 'Danh sách yêu cầu bảo trì của hợp đồng' })
  @ApiOkResponse({ type: [MaintenanceRequestDto] })
  list(
    @Param('contractId') contractId: string,
    @CurrentUser() user: UserPayload
  ): Promise<MaintenanceRequestDto[]> {
    return this.service.list(contractId, actorOf(user))
  }

  @Post()
  @Roles('tenant')
  @ApiOperation({ summary: 'Khách thuê gửi yêu cầu bảo trì (hợp đồng active)' })
  @ApiCreatedResponse({ type: MaintenanceRequestDto })
  create(
    @Param('contractId') contractId: string,
    @Body() dto: CreateMaintenanceRequestDto,
    @CurrentUser() user: UserPayload
  ): Promise<MaintenanceRequestDto> {
    return this.service.create(contractId, dto, actorOf(user))
  }

  @Patch(':requestId/resolve')
  @Roles('landlord')
  @ApiOperation({ summary: 'Chủ nhà đánh dấu yêu cầu bảo trì đã xử lý' })
  @ApiOkResponse({ type: MaintenanceRequestDto })
  resolve(
    @Param('contractId') contractId: string,
    @Param('requestId') requestId: string,
    @Body() dto: ResolveMaintenanceRequestDto,
    @CurrentUser() user: UserPayload
  ): Promise<MaintenanceRequestDto> {
    return this.service.resolve(contractId, requestId, dto, actorOf(user))
  }
}

function actorOf(user: UserPayload): MaintenanceActor {
  return {
    userId: user._id ?? '',
    isStaff:
      user.roles?.some(role => ['staff', 'admin'].includes(role)) ?? false,
  }
}
