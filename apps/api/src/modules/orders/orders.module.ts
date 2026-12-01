import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { LedgerModule } from '../ledger/ledger.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { OrdersController } from './orders.controller';
import { UnifiedOrdersController } from './unified-orders.controller';
import { OrdersService } from './orders.service';

@Module({
  imports: [InventoryModule, LedgerModule, NotificationsModule],
  controllers: [OrdersController, UnifiedOrdersController],
  providers: [OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
