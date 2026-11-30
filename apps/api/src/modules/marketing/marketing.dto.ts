import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';

export enum AdPlatformDto {
  META = 'META',
  TIKTOK = 'TIKTOK',
  GOOGLE = 'GOOGLE',
  INFLUENCER = 'INFLUENCER',
  BOOST = 'BOOST',
  OTHER = 'OTHER',
}

export class CreateAdSpendDto {
  @ApiProperty({ example: '2026-11-30' })
  @IsDateString()
  spendDate: string;

  @ApiProperty({ enum: AdPlatformDto, default: AdPlatformDto.META })
  @IsEnum(AdPlatformDto)
  platform: AdPlatformDto;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  productId?: string;

  @ApiPropertyOptional({ example: 'Winter Nirani Video Campaign' })
  @IsOptional()
  @IsString()
  campaignName?: string;

  @ApiPropertyOptional({ example: 50, description: 'Optional USD spend amount' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  usdAmount?: number;

  @ApiPropertyOptional({ example: 125.5, description: 'Actual bank/card BDT per USD rate' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  exchangeRateBdtPerUsd?: number;

  @ApiPropertyOptional({ example: 6275, description: 'Direct BDT spend (calculated automatically if USD x rate provided)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  bdtAmount?: number;

  @ApiPropertyOptional({ example: '1010', default: '1010' })
  @IsOptional()
  @IsString()
  paymentAccountCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}
