import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import { Roles } from '../../../common/decorators/roles.decorator'
import { RolesGuard } from '../../../common/guards/roles.guard'
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard'
import type { UserPayload } from '../../auth/interfaces/auth.interface'
import {
  CreateListingEditRequestDto,
  ListingEditRequestQueryDto,
  MyListingEditRequestsQueryDto,
  ResolveListingEditRequestDto,
} from '../dto/listing-edit-request.dto'
import type { ListingEditRequest } from '../schemas/listing-edit-request.schema'
import {
  ListingEditRequestsService,
  type ListingEditRequestListResult,
} from '../services/listing-edit-requests.service'

function userIdOf(user: UserPayload): string {
  if (!user._id) throw new UnauthorizedException()
  return user._id
}

/** Yêu cầu chỉnh sửa tin đang hiển thị: chủ nhà gửi, nhân viên xử lý. */
@ApiTags('listing-edit-requests')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('listing-edit-requests')
export class ListingEditRequestsController {
  constructor(private readonly service: ListingEditRequestsService) {}

  @Post()
  @Roles('landlord')
  @ApiOperation({ summary: 'Chủ nhà gửi yêu cầu chỉnh sửa tin đang hiển thị' })
  create(
    @Body() dto: CreateListingEditRequestDto,
    @CurrentUser() user: UserPayload
  ): Promise<ListingEditRequest> {
    return this.service.create(userIdOf(user), dto)
  }

  @Get('my')
  @Roles('landlord')
  @ApiOperation({ summary: 'Yêu cầu chỉnh sửa của tôi' })
  listMine(
    @Query() query: MyListingEditRequestsQueryDto,
    @CurrentUser() user: UserPayload
  ): Promise<ListingEditRequest[]> {
    return this.service.listMine(userIdOf(user), query.apartmentId)
  }

  @Get('queue')
  @Roles('staff', 'admin')
  @ApiOperation({ summary: 'Hàng đợi yêu cầu chỉnh sửa tin (cũ nhất trước)' })
  queue(
    @Query() query: ListingEditRequestQueryDto
  ): Promise<ListingEditRequestListResult> {
    return this.service.queue(query)
  }

  @Patch(':id/resolve')
  @Roles('staff', 'admin')
  @ApiOperation({ summary: 'Nhân viên đóng yêu cầu: đã sửa hoặc từ chối' })
  resolve(
    @Param('id') id: string,
    @Body() dto: ResolveListingEditRequestDto,
    @CurrentUser() user: UserPayload
  ): Promise<ListingEditRequest> {
    return this.service.resolve(id, userIdOf(user), dto)
  }
}
