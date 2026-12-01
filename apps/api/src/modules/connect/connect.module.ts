import { Module } from '@nestjs/common';
import { CouponsModule } from '../coupons/coupons.module';
import { CouriersModule } from '../couriers/couriers.module';
import { OrdersModule } from '../orders/orders.module';
import { ConnectController } from './connect.controller';
import { WebsiteApiKeyGuard } from './connect.guard';

@Module({
  imports: [OrdersModule, CouponsModule, CouriersModule],
  controllers: [ConnectController],
  providers: [WebsiteApiKeyGuard],
})
export class ConnectModule {}
