import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { Apartment } from './schemas/apartment.schema'
import { ReviewCase } from './schemas/review-case.schema'
import { SavedSearchRecord } from './schemas/saved-search-record.schema'
import { FavoriteApartment } from './schemas/favorite-apartment.schema'
import { DesignRequest } from './schemas/design-request.schema'
import { ListingEditRequest } from './schemas/listing-edit-request.schema'
import { ListingEditRequestsService } from './services/listing-edit-requests.service'
import { ListingEditRequestsController } from './controllers/listing-edit-requests.controller'
import { DesignRequestsService } from './services/design-requests.service'
import { DesignRequestsController } from './controllers/design-requests.controller'
import { ActivityLog } from '../activity-log/schemas/activity-log.schema'
import { SystemConfig } from './schemas/system-config.schema'
import { User } from '../users/schemas/user.schema'
import { ApartmentsService } from './services/apartments.service'
import { ApartmentsQueryService } from './services/apartments-query.service'
import { ApartmentDesignsService } from './services/apartment-designs.service'
import { ApartmentDesignsController } from './controllers/apartment-designs.controller'
import { ListingQualityService } from './services/listing-quality.service'
import { ApartmentMediaUploadService } from './services/apartment-media-upload.service'
import { ListingFreshnessService } from './services/listing-freshness.service'
import { SavedSearchesService } from './services/saved-searches.service'
import { FavoritesService } from './services/favorites.service'
import { PriceBenchmarkService } from './insights/services/price-benchmark.service'
import { ApartmentInsightsService } from './insights/services/apartment-insights.service'
import { ApartmentInsightsController } from './insights/controllers/apartment-insights.controller'
import { Contract } from '../contracts/schemas/contract.schema'
import { SafetyReportsService } from './insights/services/safety-reports.service'
import { RecommendationsService } from './recommendations/services/recommendations.service'
import { RecommendationSignalService } from './recommendations/services/recommendation-signal.service'
import { RecommendationConfigService } from './recommendations/services/recommendation-config.service'
import { NaiveBayesEngine } from './recommendations/engine/naive-bayes.engine'
import { ApartmentsController } from './controllers/apartments.controller'
import { SavedSearchesController } from './controllers/saved-searches.controller'
import { FavoritesController } from './controllers/favorites.controller'
import { PriceBenchmarkController } from './insights/controllers/price-benchmark.controller'
import { SafetyReportsController } from './insights/controllers/safety-reports.controller'
import { RecommendationsController } from './recommendations/controllers/recommendations.controller'
import { NotificationsModule } from '../notifications/notifications.module'
import { MoveOutHandover } from '../rental/schemas/move-out-handover.schema'
import { ApartmentReviewsService } from './services/apartment-reviews.service'
import { ApartmentReviewsController } from './controllers/apartment-reviews.controller'

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Apartment,
      Contract,
      User,
      ReviewCase,
      SavedSearchRecord,
      FavoriteApartment,
      DesignRequest,
      ListingEditRequest,
      ActivityLog,
      SystemConfig,
      MoveOutHandover,
    ]),
    NotificationsModule,
  ],
  providers: [
    ApartmentsService,
    ApartmentReviewsService,
    ApartmentsQueryService,
    ListingQualityService,
    ApartmentDesignsService,
    DesignRequestsService,
    ListingEditRequestsService,
    ApartmentMediaUploadService,
    ListingFreshnessService,
    SavedSearchesService,
    FavoritesService,
    PriceBenchmarkService,
    ApartmentInsightsService,
    SafetyReportsService,
    RecommendationsService,
    RecommendationSignalService,
    NaiveBayesEngine,
    RecommendationConfigService,
  ],
  controllers: [
    ApartmentsController,
    ApartmentReviewsController,
    ApartmentDesignsController,
    DesignRequestsController,
    ListingEditRequestsController,
    SavedSearchesController,
    FavoritesController,
    PriceBenchmarkController,
    ApartmentInsightsController,
    SafetyReportsController,
    RecommendationsController,
  ],
  exports: [
    TypeOrmModule,
    ApartmentsService,
    ApartmentDesignsService,
    ListingFreshnessService,
    SavedSearchesService,
    FavoritesService,
    PriceBenchmarkService,
    ApartmentInsightsService,
    SafetyReportsService,
    RecommendationsService,
    RecommendationSignalService,
    NaiveBayesEngine,
    RecommendationConfigService,
  ],
})
export class PropertiesModule {}
