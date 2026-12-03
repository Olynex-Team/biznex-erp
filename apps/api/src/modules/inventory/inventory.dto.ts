import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Min,
  ValidateNested,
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
  @IsNumber()
  @Min(0.01)
  quantity: number;

  @ApiPropertyOptional({ example: 10, description: 'Optional pack count (e.g. 10 full 4x8 sheets × 32 sqft)' })
  @IsOptional()
  @IsNumber()
  @Min(0.01)
  purchasePacks?: number;

  @ApiProperty({ example: 440, description: 'Historical batch unit cost in BDT (per base unit)' })
  @IsNumber()
  @Min(0)
  unitCostBdt: number;

  @ApiPropertyOptional({ example: 38400, description: 'Optional lump-sum invoice cost in BDT; auto-divides by total base qty' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  totalPurchaseCostBdt?: number;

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
  @IsNumber()
  @Min(0.01)
  quantity: number;

  @ApiProperty({ example: 'Damaged during monsoon storage' })
  @IsString()
  reason: string;
}

export class CreateWarehouseDto {
  @ApiProperty({ example: 'Dhaka Hub Warehouse' })
  @IsString()
  @Length(2, 80)
  name: string;

  @ApiProperty({ example: 'DHK-WH2' })
  @IsString()
  @Length(2, 24)
  code: string;

  @ApiPropertyOptional({ example: 'Mirpur-10, Dhaka' })
  @IsOptional()
  @IsString()
  address?: string;
}

export class TransferStockDto {
  @ApiProperty()
  @IsUUID()
  fromWarehouseId: string;

  @ApiProperty()
  @IsUUID()
  toWarehouseId: string;

  @ApiProperty()
  @IsUUID()
  variantId: string;

  @ApiProperty({ example: 10 })
  @IsInt()
  @Min(1)
  quantity: number;

  @ApiPropertyOptional({ example: 'Replenish Dhaka hub for weekend dispatch' })
  @IsOptional()
  @IsString()
  note?: string;
}

export class CycleCountItemDto {
  @ApiProperty()
  @IsUUID()
  variantId: string;

  @ApiProperty({ example: 42 })
  @IsInt()
  @Min(0)
  countedQuantity: number;
}

export class CycleCountAuditDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @ApiProperty({ example: 'Monthly physical stock count November' })
  @IsString()
  reason: string;

  @ApiProperty({ type: [CycleCountItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CycleCountItemDto)
  counts: CycleCountItemDto[];
}
