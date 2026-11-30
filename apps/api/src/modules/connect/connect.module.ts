import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module';
import { ConnectController } from './connect.controller';
import { WebsiteApiKeyGuard } from './connect.guard';

@Module({
  imports: [OrdersModule],
  controllers: [ConnectController],
  providers: [WebsiteApiKeyGuard],
})
export class ConnectModule {}
