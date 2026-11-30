import { Module } from '@nestjs/common';
import { MotherController } from './mother.controller';
import { MotherService } from './mother.service';

@Module({
  controllers: [MotherController],
  providers: [MotherService],
  exports: [MotherService],
})
export class MotherModule {}
