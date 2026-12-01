import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  UseGuards,
  Res,
  HttpStatus,
  HttpCode,
} from '@nestjs/common'
import { Response } from 'express'
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiProduces,
} from '@nestjs/swagger'
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard'
import { RolesGuard } from '../../../common/guards/roles.guard'
import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { UserPayload } from '../../auth/interfaces/auth.interface'
import { ContractTerminationService } from '../services/contract-termination.service'
import {
  AcceptTerminationDto,
  CreateTerminationRequestDto,
  ObjectionTerminationDto,
  RejectTerminationDto,
  TerminationGroundDto,
} from '../dto/contract-termination.dto'
import { ContractTerminationRequest } from '../schemas/contract-termination-request.schema'

@ApiTags('contract-termination')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('contracts/:id')
export class ContractTerminationController {
  constructor(
    private readonly terminationService: ContractTerminationService
  ) {}

  @Get('termination-grounds')
  @ApiOperation({
    summary: 'Lấy danh mục căn cứ chấm dứt hợp đồng theo vai người gọi',
  })
  @ApiOkResponse({ type: [TerminationGroundDto] })
  @ApiForbiddenResponse({ description: 'CONTRACT_TERMINATION_ACCESS_DENIED' })
  @ApiNotFoundResponse({ description: 'CONTRACT_NOT_FOUND' })
  async getGrounds(
    @Param('id') id: string,
    @CurrentUser() user: UserPayload
  ): Promise<TerminationGroundDto[]> {
    const actorId = this.extractActorId(user)
    const isStaff = this.isStaffUser(user)
    return this.terminationService.getGrounds(id, actorId, isStaff)
  }

  @Get('termination-requests')
  @ApiOperation({
    summary: 'Lấy danh sách các yêu cầu chấm dứt của hợp đồng (mới nhất trước)',
  })
  @ApiOkResponse({ type: [ContractTerminationRequest] })
  @ApiForbiddenResponse({ description: 'CONTRACT_TERMINATION_ACCESS_DENIED' })
  @ApiNotFoundResponse({ description: 'CONTRACT_NOT_FOUND' })
  async getRequests(
    @Param('id') id: string,
    @CurrentUser() user: UserPayload
  ): Promise<ContractTerminationRequest[]> {
    const actorId = this.extractActorId(user)
    const isStaff = this.isStaffUser(user)
    return this.terminationService.getRequests(id, actorId, isStaff)
  }

  @Post('termination-requests')
  @ApiOperation({
    summary:
      'Tạo đề nghị thỏa thuận hoặc thông báo đơn phương chấm dứt hợp đồng',
  })
  @ApiCreatedResponse({ type: ContractTerminationRequest })
  @ApiBadRequestResponse({
    description:
      'TERMINATION_GROUND_NOT_ALLOWED_FOR_ROLE | TERMINATION_NOTICE_TOO_SHORT | TERMINATION_EFFECTIVE_DATE_INVALID',
  })
  @ApiConflictResponse({
    description:
      'CONTRACT_TERMINATION_REQUIRES_ACTIVE | CONTRACT_TERMINATION_ALREADY_OPEN',
  })
  @ApiForbiddenResponse({ description: 'CONTRACT_TERMINATION_ACCESS_DENIED' })
  @ApiNotFoundResponse({ description: 'CONTRACT_NOT_FOUND' })
  async createRequest(
    @Param('id') id: string,
    @Body() dto: CreateTerminationRequestDto,
    @CurrentUser() user: UserPayload
  ): Promise<ContractTerminationRequest> {
    const actorId = this.extractActorId(user)
    const isStaff = this.isStaffUser(user)
    return this.terminationService.create(id, dto, actorId, isStaff)
  }

  @Post('termination-requests/:rid/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Đồng ý thỏa thuận chấm dứt hợp đồng (ký xác nhận điện tử)',
  })
  @ApiOkResponse({ type: ContractTerminationRequest })
  @ApiBadRequestResponse({
    description: 'TERMINATION_SIGNATURE_DIGEST_MISMATCH',
  })
  @ApiConflictResponse({ description: 'TERMINATION_REQUEST_NOT_PENDING' })
  @ApiForbiddenResponse({ description: 'CONTRACT_TERMINATION_ACCESS_DENIED' })
  @ApiNotFoundResponse({ description: 'TERMINATION_REQUEST_NOT_FOUND' })
  async acceptRequest(
    @Param('id') id: string,
    @Param('rid') rid: string,
    @Body() dto: AcceptTerminationDto,
    @CurrentUser() user: UserPayload
  ): Promise<ContractTerminationRequest> {
    const actorId = this.extractActorId(user)
    return this.terminationService.accept(id, rid, dto, actorId)
  }

  @Post('termination-requests/:rid/reject')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Từ chối đề nghị thỏa thuận chấm dứt hợp đồng',
  })
  @ApiOkResponse({ type: ContractTerminationRequest })
  @ApiConflictResponse({ description: 'TERMINATION_REQUEST_NOT_PENDING' })
  @ApiForbiddenResponse({ description: 'CONTRACT_TERMINATION_ACCESS_DENIED' })
  @ApiNotFoundResponse({ description: 'TERMINATION_REQUEST_NOT_FOUND' })
  async rejectRequest(
    @Param('id') id: string,
    @Param('rid') rid: string,
    @Body() dto: RejectTerminationDto,
    @CurrentUser() user: UserPayload
  ): Promise<ContractTerminationRequest> {
    const actorId = this.extractActorId(user)
    return this.terminationService.reject(id, rid, dto, actorId)
  }

  @Post('termination-requests/:rid/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Người gửi thu hồi đề nghị thỏa thuận đang chờ hoặc thông báo đơn phương chưa được phản hồi',
  })
  @ApiOkResponse({ type: ContractTerminationRequest })
  @ApiConflictResponse({ description: 'TERMINATION_REQUEST_NOT_PENDING' })
  @ApiForbiddenResponse({ description: 'CONTRACT_TERMINATION_ACCESS_DENIED' })
  @ApiNotFoundResponse({ description: 'TERMINATION_REQUEST_NOT_FOUND' })
  async cancelRequest(
    @Param('id') id: string,
    @Param('rid') rid: string,
    @CurrentUser() user: UserPayload
  ): Promise<ContractTerminationRequest> {
    const actorId = this.extractActorId(user)
    return this.terminationService.cancel(id, rid, actorId)
  }

  @Post('termination-requests/:rid/acknowledge')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Bên nhận ghi nhận "đã nhận" thông báo đơn phương',
  })
  @ApiOkResponse({ type: ContractTerminationRequest })
  @ApiConflictResponse({ description: 'TERMINATION_REQUEST_NOT_DELIVERED' })
  @ApiForbiddenResponse({ description: 'CONTRACT_TERMINATION_ACCESS_DENIED' })
  @ApiNotFoundResponse({ description: 'TERMINATION_REQUEST_NOT_FOUND' })
  async acknowledgeRequest(
    @Param('id') id: string,
    @Param('rid') rid: string,
    @CurrentUser() user: UserPayload
  ): Promise<ContractTerminationRequest> {
    const actorId = this.extractActorId(user)
    return this.terminationService.acknowledge(id, rid, actorId)
  }

  @Post('termination-requests/:rid/object')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Bên nhận phản đối thông báo đơn phương kèm lý do',
  })
  @ApiOkResponse({ type: ContractTerminationRequest })
  @ApiBadRequestResponse({ description: 'OBJECTION_NOTE_REQUIRED' })
  @ApiConflictResponse({ description: 'TERMINATION_REQUEST_NOT_DELIVERED' })
  @ApiForbiddenResponse({ description: 'CONTRACT_TERMINATION_ACCESS_DENIED' })
  @ApiNotFoundResponse({ description: 'TERMINATION_REQUEST_NOT_FOUND' })
  async objectRequest(
    @Param('id') id: string,
    @Param('rid') rid: string,
    @Body() dto: ObjectionTerminationDto,
    @CurrentUser() user: UserPayload
  ): Promise<ContractTerminationRequest> {
    const actorId = this.extractActorId(user)
    return this.terminationService.object(id, rid, dto, actorId)
  }

  @Get('termination-requests/:rid/pdf')
  @ApiOperation({
    summary: 'Tải PDF thông báo hoặc biên bản thỏa thuận chấm dứt',
  })
  @ApiProduces('application/pdf')
  @ApiOkResponse({ description: 'Tập tin PDF biên bản / thông báo chấm dứt' })
  @ApiForbiddenResponse({ description: 'CONTRACT_TERMINATION_ACCESS_DENIED' })
  @ApiNotFoundResponse({ description: 'TERMINATION_REQUEST_NOT_FOUND' })
  async getPdf(
    @Param('id') id: string,
    @Param('rid') rid: string,
    @CurrentUser() user: UserPayload,
    @Res() response: Response
  ): Promise<void> {
    const actorId = this.extractActorId(user)
    const isStaff = this.isStaffUser(user)
    const { buffer, filename } = await this.terminationService.getPdf(
      id,
      rid,
      actorId,
      isStaff
    )

    response.setHeader('Content-Type', 'application/pdf')
    response.setHeader(
      'Content-Disposition',
      `inline; filename="${encodeURIComponent(filename)}"`
    )
    response.send(buffer)
  }

  // ── Private helpers ──────────────────────────────────────────────────────────

  private extractActorId(user: UserPayload): string {
    const u = user as unknown as Record<string, unknown>
    return (user._id ?? u.sub ?? u.userId ?? u.id ?? '') as string
  }

  private isStaffUser(user: UserPayload): boolean {
    return (
      Array.isArray(user.roles) &&
      user.roles.some(role => ['admin', 'staff'].includes(role))
    )
  }
}
