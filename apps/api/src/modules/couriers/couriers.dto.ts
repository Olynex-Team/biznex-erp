import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';

export enum CourierProviderDto {
  STEADFAST = 'STEADFAST',
  PATHAO = 'PATHAO',
  REDX = 'REDX',
  MANUAL = 'MANUAL',
}

export class DispatchOrderDto {
  @ApiProperty({ enum: CourierProviderDto, default: CourierProviderDto.STEADFAST })
  @IsEnum(CourierProviderDto)
  provider: CourierProviderDto;

  @ApiPropertyOptional({ example: 100, description: 'Expected delivery fee in BDT (used if courier API omits fee)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  estimatedDeliveryFeeBdt?: number;

  @ApiPropertyOptional({ example: 100, description: 'COD fee in basis points (100 = 1.00%)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  codFeeBps?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class BulkDispatchOrdersDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @IsUUID('all', { each: true })
  orderIds: string[];

  @ApiProperty({ enum: CourierProviderDto, default: CourierProviderDto.STEADFAST })
  @IsEnum(CourierProviderDto)
  provider: CourierProviderDto;

  @ApiPropertyOptional({ example: 100 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  estimatedDeliveryFeeBdt?: number;

  @ApiPropertyOptional({ example: 100 })
  @IsOptional()
  @IsInt()
  @Min(0)
  codFeeBps?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class ConfirmAndDispatchOrderDto {
  @ApiPropertyOptional({ enum: CourierProviderDto })
  @IsOptional()
  @IsEnum(CourierProviderDto)
  provider?: CourierProviderDto;

  @ApiPropertyOptional({ example: 100 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  estimatedDeliveryFeeBdt?: number;

  @ApiPropertyOptional({ example: 100 })
  @IsOptional()
  @IsInt()
  @Min(0)
  codFeeBps?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  skipCourierBooking?: boolean;
}

export class BatchFraudCheckDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @IsString({ each: true })
  phones: string[];

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  force?: boolean;
}

export class ImportCodCsvDto {
  @ApiProperty({ enum: CourierProviderDto })
  @IsEnum(CourierProviderDto)
  provider: CourierProviderDto;

  @ApiProperty({ example: 'SF-PAYOUT-2026-11-30' })
  @IsString()
  referenceCode: string;

  @ApiProperty({ description: 'Raw CSV text exported from Steadfast / Pathao / RedX payout portal' })
  @IsString()
  csvText: string;

  @ApiPropertyOptional({ example: '1010' })
  @IsOptional()
  @IsString()
  settledAccountCode?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  dryRun?: boolean;
}

export class ReturnInspectionItemDecisionDto {
  @ApiProperty()
  @IsUUID()
  orderItemId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  variantId?: string;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(0)
  restockableQty: number;

  @ApiProperty({ example: 0 })
  @IsInt()
  @Min(0)
  damagedQty: number;

  @ApiProperty({ example: 0 })
  @IsInt()
  @Min(0)
  wastageQty: number;
}

export class CompleteReturnInspectionDto {
  @ApiProperty({ type: [ReturnInspectionItemDecisionDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ReturnInspectionItemDecisionDto)
  decisions: ReturnInspectionItemDecisionDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  inspectionNote?: string;
}

export class SettleCodPayoutDto {
  @ApiProperty({ enum: CourierProviderDto })
  @IsEnum(CourierProviderDto)
  provider: CourierProviderDto;

  @ApiProperty({ example: 'SF-PAYOUT-2026-11-30' })
  @IsString()
  referenceCode: string;

  @ApiProperty({ type: [String], description: 'Shipment IDs or Consignment IDs settled in this courier payout' })
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  shipmentIdentifiers: string[];

  @ApiProperty({ example: 42500, description: 'Actual net BDT received in Bank/Cash' })
  @IsNumber()
  @Min(0)
  netReceivedBdt: number;

  @ApiPropertyOptional({ example: '1010', description: '1010 Bank Accounts or 1000 Cash in Hand' })
  @IsOptional()
  @IsString()
  settledAccountCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}
