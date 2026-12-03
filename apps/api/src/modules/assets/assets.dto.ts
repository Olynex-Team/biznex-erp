import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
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

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}
