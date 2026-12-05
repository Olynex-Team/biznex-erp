import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { MtoJobStatus } from '@biznex/database';

export class BomComponentInputDto {
  @ApiProperty()
  @IsString()
  componentVariantId: string;

  @ApiProperty({ example: 2.5 })
  @IsNumber()
  @Min(0.0001)
  quantityPerBatch: number;

  @ApiPropertyOptional({ default: 'pcs' })
  @IsOptional()
  @IsString()
  unitLabel?: string;

  @ApiPropertyOptional({ default: 0, description: 'Expected scrap/wastage percentage (0-100)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  scrapPct?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isPackaging?: boolean;
}

export class CreateBomDto {
  @ApiProperty()
  @IsString()
  outputVariantId: string;

  @ApiPropertyOptional({ default: 'v1.0' })
  @IsOptional()
  @IsString()
  versionCode?: string;

  @ApiProperty()
  @IsString()
  title: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  outputBatchSize?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  defaultLabourPerUnitBdt?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  defaultOverheadPerUnitBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  defaultShelfLifeDays?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;

  @ApiProperty({ type: [BomComponentInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => BomComponentInputDto)
  components: BomComponentInputDto[];
}

export class CustomConsumptionInputDto {
  @ApiProperty()
  @IsString()
  variantId: string;

  @ApiProperty()
  @IsInt()
  @Min(1)
  plannedQuantity: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isPackaging?: boolean;
}

export class CreateProductionOrderDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  bomVersionId?: string;

  @ApiProperty()
  @IsString()
  outputVariantId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  warehouseId?: string;

  @ApiProperty()
  @IsInt()
  @Min(1)
  plannedQuantity: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  assignedEmployeeId?: string;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  pieceRateBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;

  @ApiPropertyOptional({ type: [CustomConsumptionInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CustomConsumptionInputDto)
  customConsumptions?: CustomConsumptionInputDto[];
}

export class ConsumptionOverrideDto {
  @ApiProperty()
  @IsString()
  consumptionId: string;

  @ApiProperty()
  @IsInt()
  @Min(0)
  actualConsumedQty: number;
}

export class StartProductionOrderDto {
  @ApiPropertyOptional({ type: [ConsumptionOverrideDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ConsumptionOverrideDto)
  consumptions?: ConsumptionOverrideDto[];
}

export class CompleteProductionOrderDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  goodYieldQuantity: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  scrapQuantity?: number;

  @ApiPropertyOptional({ description: 'Override direct labour cost in BDT' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  directLabourBdt?: number;

  @ApiPropertyOptional({ description: 'Override factory electricity/machine overhead in BDT' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  overheadBdt?: number;

  @ApiPropertyOptional({ description: 'Optional abnormal scrap write-off in BDT (posted to 5200)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  abnormalScrapWriteOffBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  manufacturedAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  expiresAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  batchCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class CreateMtoJobDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  orderId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  variantId?: string;

  @ApiProperty()
  @IsString()
  title: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  quantity?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  specsJson?: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  artworkUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  assignedEmployeeId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  dueDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class UpdateMtoJobDto {
  @ApiPropertyOptional({ enum: MtoJobStatus })
  @IsOptional()
  @IsEnum(MtoJobStatus)
  status?: MtoJobStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  assignedEmployeeId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  artworkUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  specsJson?: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  labourCostBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  overheadCostBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class ConsumeMtoMaterialDto {
  @ApiProperty()
  @IsString()
  variantId: string;

  @ApiProperty()
  @IsInt()
  @Min(1)
  quantity: number;
}

export class QuickDailyOutputDto {
  @ApiProperty()
  @IsString()
  outputVariantId: string;

  @ApiProperty({ example: 48 })
  @IsInt()
  @Min(1)
  goodQuantity: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  scrapQuantity?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  bomVersionId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  assignedEmployeeId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class MaterialTrueUpItemDto {
  @ApiProperty()
  @IsString()
  variantId: string;

  @ApiProperty({ example: 42.5, description: 'Actual physical quantity left (in variant display unit)' })
  @IsNumber()
  @Min(0)
  physicalDisplayQty: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class MaterialTrueUpDto {
  @ApiProperty({ type: [MaterialTrueUpItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => MaterialTrueUpItemDto)
  items: MaterialTrueUpItemDto[];
}

export class CreateFabricationJobDto {
  @ApiProperty({ example: 'MS 1.2mm Decorative Gate Panel (2.5 sqft)' })
  @IsString()
  title: string;

  @ApiProperty({ enum: ['OUR_STOCK', 'CUSTOMER_SUPPLIED'], default: 'OUR_STOCK' })
  @IsString()
  materialSource: 'OUR_STOCK' | 'CUSTOMER_SUPPLIED';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  sheetVariantId?: string;

  @ApiPropertyOptional({ example: 2.5 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  areaSqFt?: number;

  @ApiPropertyOptional({ example: 2.5 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  billableAreaSqFt?: number;

  @ApiPropertyOptional({ example: '12x12 inch (x1) · 1.00 sqft billed' })
  @IsOptional()
  @IsString()
  dimensionsLabel?: string;

  @ApiPropertyOptional({ example: 550 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  materialChargeBdt?: number;

  @ApiProperty({ example: 450 })
  @IsNumber()
  @Min(0)
  cuttingChargeBdt: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  gasConsumableCostBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customerName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customerPhone?: string;

  @ApiPropertyOptional({ enum: ['CASH', 'BKASH', 'NAGAD', 'BANK', 'DUE'], default: 'CASH' })
  @IsOptional()
  @IsString()
  paymentMethod?: 'CASH' | 'BKASH' | 'NAGAD' | 'BANK' | 'DUE';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  assignedEmployeeId?: string;

  @ApiPropertyOptional({ enum: MtoJobStatus })
  @IsOptional()
  @IsEnum(MtoJobStatus)
  status?: MtoJobStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class LogScrapDto {
  @ApiProperty({ example: 'MS Sheet 1.2mm Offcuts' })
  @IsString()
  materialType: string;

  @ApiProperty({ example: 18.5 })
  @IsNumber()
  @Min(0.01)
  scrapWeightKg: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  sourceVariantId?: string;

  @ApiPropertyOptional({ example: 6.5 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  deductedDisplayQty?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class SellScrapDto {
  @ApiProperty({ example: 'MS Sheet 1.2mm Offcuts' })
  @IsString()
  materialType: string;

  @ApiProperty({ example: 500 })
  @IsNumber()
  @Min(0.01)
  weightKgSold: number;

  @ApiProperty({ example: 28000 })
  @IsNumber()
  @Min(1)
  saleAmountBdt: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  buyerName?: string;

  @ApiPropertyOptional({ default: '1000' })
  @IsOptional()
  @IsString()
  paymentAccountCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}
