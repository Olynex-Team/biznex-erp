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
