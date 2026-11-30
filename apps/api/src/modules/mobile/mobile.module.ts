import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { MotherModule } from '../mother/mother.module';
import { MobileController } from './mobile.controller';
import { MobileService } from './mobile.service';

@Module({
  imports: [InventoryModule, MotherModule],
  controllers: [MobileController],
  providers: [MobileService],
})
export class MobileModule {}
