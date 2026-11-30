import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';

export class ReceiveStockDto {
  @ApiProperty()
  @IsUUID()
  variantId: string;

  @ApiPropertyOptional({ description: 'Defaults to business primary warehouse' })
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @ApiProperty({ example: 100 })
  @IsInt()
  @Min(1)
  quantity: number;

  @ApiProperty({ example: 440, description: 'Historical batch unit cost in BDT' })
  @IsNumber()
  @Min(0)
  unitCostBdt: number;

  @ApiPropertyOptional({ example: 'BATCH-2026-11A' })
  @IsOptional()
  @IsString()
  batchCode?: string;

  @ApiPropertyOptional({ example: 'PURCHASE', description: 'PURCHASE | OPENING | PRODUCTION' })
  @IsOptional()
  @IsString()
  sourceType?: string;

  @ApiPropertyOptional({
    example: '2000',
    description: 'Credit account code for auto double-entry: 1000 Cash, 1010 Bank, 2000 Supplier Payable, 3000 Opening Capital',
  })
  @IsOptional()
  @IsString()
  creditAccountCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  expiresAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export enum StockAdjustmentActionDto {
  ADJUSTMENT_ADD = 'ADJUSTMENT_ADD',
  ADJUSTMENT_SUB = 'ADJUSTMENT_SUB',
  DAMAGE_EXPIRY = 'DAMAGE_EXPIRY',
}

export class AdjustStockDto {
  @ApiProperty()
  @IsUUID()
  variantId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @ApiProperty({ enum: StockAdjustmentActionDto })
  @IsEnum(StockAdjustmentActionDto)
  action: StockAdjustmentActionDto;

  @ApiProperty({ example: 5 })
  @IsInt()
  @Min(1)
  quantity: number;

  @ApiProperty({ example: 'Damaged during monsoon storage' })
  @IsString()
  reason: string;
}
