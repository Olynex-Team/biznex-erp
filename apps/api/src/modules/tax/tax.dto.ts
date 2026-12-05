import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class IssueMushakFromOrderDto {
  @ApiPropertyOptional({ example: '001234567-0102' })
  @IsOptional()
  @IsString()
  buyerBin?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  buyerAddress?: string;

  @ApiPropertyOptional({ example: 'Dhaka Metro Ta-11-4520' })
  @IsOptional()
  @IsString()
  vehicleNumber?: string;

  @ApiPropertyOptional({ example: 15 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  vatRatePct?: number;

  @ApiPropertyOptional({ enum: ['INCLUSIVE', 'EXCLUSIVE'] })
  @IsOptional()
  @IsIn(['INCLUSIVE', 'EXCLUSIVE'])
  vatMode?: 'INCLUSIVE' | 'EXCLUSIVE';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class ManualMushakLineDto {
  @ApiProperty({ example: 'MS Sheet 1.2mm Laser Cut Plate' })
  @IsString()
  description: string;

  @ApiPropertyOptional({ example: '7208.51.00' })
  @IsOptional()
  @IsString()
  hsCode?: string;

  @ApiPropertyOptional({ example: 'sqft' })
  @IsOptional()
  @IsString()
  unit?: string;

  @ApiProperty({ example: 10 })
  @IsNumber()
  @Min(1)
  quantity: number;

  @ApiProperty({ example: 12000, description: 'Line total in BDT (inclusive or exclusive per vatMode)' })
  @IsNumber()
  @Min(0.01)
  lineAmountBdt: number;

  @ApiPropertyOptional({ example: 15 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  vatRatePct?: number;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  sdRatePct?: number;
}

export class CreateManualMushakDto {
  @ApiProperty({ example: 'ABC Steel Engineering Ltd.' })
  @IsString()
  buyerName: string;

  @ApiPropertyOptional({ example: '01711000000' })
  @IsOptional()
  @IsString()
  buyerPhone?: string;

  @ApiPropertyOptional({ example: '002345678-0201' })
  @IsOptional()
  @IsString()
  buyerBin?: string;

  @ApiPropertyOptional({ example: 'Tejgaon Industrial Area, Dhaka' })
  @IsOptional()
  @IsString()
  buyerAddress?: string;

  @ApiPropertyOptional({ example: 'Dhaka Metro Da-12-9011' })
  @IsOptional()
  @IsString()
  vehicleNumber?: string;

  @ApiPropertyOptional({ enum: ['INCLUSIVE', 'EXCLUSIVE'], default: 'EXCLUSIVE' })
  @IsOptional()
  @IsIn(['INCLUSIVE', 'EXCLUSIVE'])
  vatMode?: 'INCLUSIVE' | 'EXCLUSIVE';

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  postToLedger?: boolean;

  @ApiPropertyOptional({ example: '1110', description: '1110 Receivable | 1010 Bank | 1000 Cash | 1020 MFS' })
  @IsOptional()
  @IsString()
  settlementAccountCode?: string;

  @ApiPropertyOptional({ example: '4020', description: '4020 B2B Sales | 4050 Laser Cutting | 4015 Sheet Sales | 4010 Showroom' })
  @IsOptional()
  @IsString()
  revenueAccountCode?: string;

  @ApiProperty({ type: [ManualMushakLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ManualMushakLineDto)
  items: ManualMushakLineDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class RecordVatTreasuryPaymentDto {
  @ApiProperty({ example: '2026-12' })
  @IsString()
  @Matches(/^\d{4}-\d{2}$/, { message: 'periodMonth must be YYYY-MM' })
  periodMonth: string;

  @ApiProperty({ example: 'ECH-2026-8849201', description: 'NBR e-Challan / Sonali Bank Treasury Reference' })
  @IsString()
  challanCode: string;

  @ApiPropertyOptional({ example: '2026-12-14' })
  @IsOptional()
  @IsString()
  paymentDate?: string;

  @ApiProperty({ example: 18500 })
  @IsNumber()
  @Min(0.01)
  amountBdt: number;

  @ApiPropertyOptional({ example: '1010', description: '1010 Bank | 1000 Cash | 1020 MFS' })
  @IsOptional()
  @IsString()
  paymentAccountCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class VoidMushakDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reason?: string;
}
