import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Min,
} from 'class-validator';
import { FixedAssetCategory } from '@biznex/database';

export class CreateFixedAssetDto {
  @ApiProperty({ example: 'CO2 Laser Cutter 130W' })
  @IsString()
  name: string;

  @ApiPropertyOptional({ example: 'AST-LASER-01' })
  @IsOptional()
  @IsString()
  assetCode?: string;

  @ApiPropertyOptional({ enum: FixedAssetCategory, default: FixedAssetCategory.MACHINERY })
  @IsOptional()
  @IsEnum(FixedAssetCategory)
  category?: FixedAssetCategory;

  @ApiProperty({ example: '2026-11-01' })
  @IsDateString()
  purchaseDate: string;

  @ApiProperty({ example: 350000 })
  @IsNumber()
  @Min(1)
  purchaseCostBdt: number;

  @ApiPropertyOptional({ default: 0, example: 20000 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  salvageValueBdt?: number;

  @ApiPropertyOptional({ default: 60, description: 'Useful life in months (e.g., 60 = 5 years)' })
  @IsOptional()
  @IsInt()
  @Min(1)
  usefulLifeMonths?: number;

  @ApiPropertyOptional({
    default: '1010',
    description: '1010 Bank | 1000 Cash | 2000 Supplier AP | 3000 Owner Capital',
  })
  @IsOptional()
  @IsString()
  paymentAccountCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;

  @ApiPropertyOptional({ example: 'https://r2.example.com/receipts/laser-invoice.pdf' })
  @IsOptional()
  @IsString()
  attachmentUrl?: string;
}

export class RunDepreciationDto {
  @ApiProperty({ example: '2026-11', description: 'Period month YYYY-MM' })
  @IsString()
  @Matches(/^\d{4}-\d{2}$/, { message: 'periodMonth must be YYYY-MM' })
  periodMonth: string;
}

export class AllocateCapexRecoveryDto {
  @ApiProperty({ example: '2026-12', description: 'Period month YYYY-MM' })
  @IsString()
  @Matches(/^\d{4}-\d{2}$/, { message: 'periodMonth must be YYYY-MM' })
  periodMonth: string;

  @ApiPropertyOptional({ description: 'Optional manual override reserve amount in BDT' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  overrideAmountBdt?: number;

  @ApiPropertyOptional({
    default: false,
    description: 'Also transfer cash into 1030 CAPEX Sinking Fund Reserve (Dr 1030 / Cr sourceAccountCode)',
  })
  @IsOptional()
  @IsBoolean()
  transferCashToReserve?: boolean;

  @ApiPropertyOptional({ default: '1010', description: 'Source cash/bank account when transferring to 1030' })
  @IsOptional()
  @IsString()
  sourceAccountCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class DisposeFixedAssetDto {
  @ApiPropertyOptional({ example: '2026-12-05' })
  @IsOptional()
  @IsDateString()
  disposalDate?: string;

  @ApiProperty({ example: 120000, description: 'Sale/scrap proceeds received in BDT (0 if written off)' })
  @IsNumber()
  @Min(0)
  proceedsBdt: number;

  @ApiPropertyOptional({ default: '1010', description: '1000 Cash | 1010 Bank | 1020 MFS' })
  @IsOptional()
  @IsString()
  paymentAccountCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class CreateAssetMaintenanceDto {
  @ApiPropertyOptional({ example: '2026-12-05' })
  @IsOptional()
  @IsDateString()
  maintenanceDate?: string;

  @ApiProperty({ example: 'Replaced Fiber Laser Focusing Lens & Ceramic Ring' })
  @IsString()
  description: string;

  @ApiProperty({ example: 8500 })
  @IsNumber()
  @Min(0)
  costBdt: number;

  @ApiPropertyOptional({ example: 'Dhaka Laser Parts Supply' })
  @IsOptional()
  @IsString()
  vendorName?: string;

  @ApiPropertyOptional({ default: '1000', description: '1000 Cash | 1010 Bank | 1020 MFS | 2000 AP' })
  @IsOptional()
  @IsString()
  paymentAccountCode?: string;
}
