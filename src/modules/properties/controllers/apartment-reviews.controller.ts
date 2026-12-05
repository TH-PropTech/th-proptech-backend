import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common'
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger'
import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import { Public } from '../../../common/decorators/public.decorator'
import { Roles } from '../../../common/decorators/roles.decorator'
import { RolesGuard } from '../../../common/guards/roles.guard'
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard'
import type { UserPayload } from '../../auth/interfaces/auth.interface'
import {
  ApartmentReviewDto,
  ApartmentReviewListDto,
  CreateApartmentReviewDto,
} from '../dto/apartment-review.dto'
import { ApartmentReviewsService } from '../services/apartment-reviews.service'

@ApiTags('apartment-reviews')
@Controller()
export class ApartmentReviewsController {
  constructor(private readonly reviews: ApartmentReviewsService) {}

  @Public()
  @Get('apartments/:apartmentId/reviews')
  @ApiOperation({
    summary: 'Đánh giá công khai của căn hộ kèm điểm trung bình',
  })
  @ApiOkResponse({ type: ApartmentReviewListDto })
  list(
    @Param('apartmentId') apartmentId: string
  ): Promise<ApartmentReviewListDto> {
    return this.reviews.listForApartment(apartmentId)
  }

  @Get('contracts/:contractId/review')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('tenant', 'landlord')
  @ApiOperation({ summary: 'Đánh giá đã gửi của hợp đồng (null nếu chưa có)' })
  @ApiOkResponse({ type: ApartmentReviewDto })
  findForContract(
    @Param('contractId') contractId: string,
    @CurrentUser() user: UserPayload
  ): Promise<ApartmentReviewDto | null> {
    return this.reviews.findForContract(contractId, user._id ?? '')
  }

  @Post('contracts/:contractId/review')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('tenant')
  @ApiOperation({
    summary: 'Khách thuê đánh giá căn hộ sau khi hợp đồng kết thúc',
  })
  @ApiCreatedResponse({ type: ApartmentReviewDto })
  create(
    @Param('contractId') contractId: string,
    @Body() dto: CreateApartmentReviewDto,
    @CurrentUser() user: UserPayload
  ): Promise<ApartmentReviewDto> {
    return this.reviews.create(contractId, dto, user._id ?? '')
  }
}
