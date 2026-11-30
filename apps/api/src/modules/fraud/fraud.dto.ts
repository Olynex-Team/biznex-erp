import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, IsUUID, Length } from 'class-validator';

export enum FraudSeverityDto {
  WARNING = 'WARNING',
  BLOCKED = 'BLOCKED',
}

export class CreateFraudBlacklistDto {
  @ApiProperty({ example: '01712345678' })
  @IsString()
  phone: string;

  @ApiPropertyOptional({
    description: 'Omit or null to add to Mother Dashboard Global Blacklist (Super Admin only)',
  })
  @IsOptional()
  @IsUUID()
  businessId?: string;

  @ApiPropertyOptional({ example: '103.112.45.22' })
  @IsOptional()
  @IsString()
  ipAddress?: string;

  @ApiPropertyOptional({ example: 'Fake Customer' })
  @IsOptional()
  @IsString()
  customerName?: string;

  @ApiProperty({ example: 'Repeatedly refused COD parcel 3 times across Steadfast & Pathao' })
  @IsString()
  @Length(3, 500)
  reason: string;

  @ApiPropertyOptional({ enum: FraudSeverityDto, default: FraudSeverityDto.BLOCKED })
  @IsOptional()
  @IsEnum(FraudSeverityDto)
  severity?: FraudSeverityDto;
}
