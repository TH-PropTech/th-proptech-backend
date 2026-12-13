import {
  Controller,
  Post,
  Get,
  Put,
  Body,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common'
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger'
import { RecommendationsService } from '../services/recommendations.service'
import { RecommendationConfigService } from '../services/recommendation-config.service'
import { RecommendDto } from '../dto/recommend.dto'
import { FeedbackDto } from '../dto/feedback.dto'
import { UpdateEngineConfigDto } from '../dto/update-engine-config.dto'
import {
  MY_RECOMMENDATIONS_DEFAULT_LIMIT,
  MyRecommendationsQueryDto,
  PersonalRecommendationsDto,
} from '../dto/my-recommendations.dto'
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard'
import { RolesGuard } from '../../../../common/guards/roles.guard'
import { Public } from '../../../../common/decorators/public.decorator'
import { Roles } from '../../../../common/decorators/roles.decorator'
import { CurrentUser } from '../../../../common/decorators/current-user.decorator'
import {
  RecommendationResult,
  FeedbackResponse,
  SyncResponse,
  RecommendationLocation,
  PersonalRecommendations,
} from '../interfaces/recommendation.interface'
import type { RecommendationConfigView } from '../../mappers/recommendation-config.mapper'

@ApiTags('Recommendations')
@Controller('recommendations')
export class RecommendationsController {
  constructor(
    private readonly recommendationsService: RecommendationsService,
    private readonly configService: RecommendationConfigService
  ) {}

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Gợi ý căn hộ theo nhu cầu thuê đã lưu của người dùng',
  })
  @ApiResponse({ status: 200, type: PersonalRecommendationsDto })
  @ApiResponse({ status: 400, description: 'limit ngoài khoảng 1..12' })
  async myRecommendations(
    @CurrentUser('id') userId: string,
    @Query() query: MyRecommendationsQueryDto
  ): Promise<PersonalRecommendations> {
    return this.recommendationsService.recommendForUser(
      String(userId),
      query.limit ?? MY_RECOMMENDATIONS_DEFAULT_LIMIT
    )
  }

  @Post('recommend')
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Lấy danh sách gợi ý căn hộ dựa trên khảo sát (deprecated: dùng GET /recommendations/me)',
    deprecated: true,
  })
  @ApiResponse({
    status: 200,
    description: 'Trả về top 5 căn hộ gợi ý kèm match score',
  })
  async recommend(@Body() dto: RecommendDto): Promise<RecommendationResult[]> {
    return this.recommendationsService.recommend(dto)
  }

  @Get('locations')
  @Public()
  @ApiOperation({
    summary: 'Danh sách Tỉnh/Thành và Phường đang có căn hộ trống cho khảo sát',
  })
  @ApiResponse({ status: 200, description: 'Trả về Tỉnh/Thành kèm Phường' })
  async locations(): Promise<RecommendationLocation[]> {
    return this.recommendationsService.getLocations()
  }

  @Post('feedback')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Gửi phản hồi yêu thích/không thích căn hộ (deprecated: hệ thống tự học từ yêu thích, đặt lịch, nộp hồ sơ)',
    deprecated: true,
  })
  @ApiResponse({
    status: 200,
    description: 'Ghi nhận phản hồi thành công và cập nhật mô hình',
  })
  async feedback(@Body() dto: FeedbackDto): Promise<FeedbackResponse> {
    return this.recommendationsService.feedback(dto)
  }

  @Post('sync')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Đồng bộ danh sách căn hộ thực tế và huấn luyện lại mô hình',
  })
  @ApiResponse({ status: 200, description: 'Đồng bộ thành công' })
  async sync(): Promise<SyncResponse> {
    return this.recommendationsService.sync()
  }

  @Get('engine-config')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Lấy cấu hình chiến lược AI engine hiện tại (Staff+)',
  })
  @ApiResponse({
    status: 200,
    description: 'Trả về config chiến lược gợi ý toàn hệ thống',
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  async getEngineConfig(): Promise<RecommendationConfigView> {
    return this.configService.getConfig()
  }

  @Put('engine-config')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Cập nhật cấu hình AI engine và retrain model ngay lập tức (Admin only)',
  })
  @ApiResponse({
    status: 200,
    description: 'Config đã được lưu và model đã retrain',
  })
  @ApiResponse({
    status: 400,
    description: 'strategy must be one of: hybrid, map, weighted, map-weighted',
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  async updateEngineConfig(
    @Body() dto: UpdateEngineConfigDto,
    @CurrentUser('email') adminEmail: string
  ): Promise<RecommendationConfigView> {
    const saved = await this.configService.updateConfig(
      dto,
      adminEmail ?? 'admin'
    )
    // Retrain immediately so all subsequent recommendations use the new strategy
    // TODO(production): Move to background job if dataset exceeds 100k records
    await this.recommendationsService.retrainModel()
    return saved
  }
}
