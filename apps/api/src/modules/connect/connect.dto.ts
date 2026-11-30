import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

class ConnectCustomerDto {
  @ApiProperty()
  @IsString()
  name: string;

  @ApiProperty()
  @IsString()
  phone: string;

  @ApiProperty()
  @IsString()
  address: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  district?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  upazila?: string;
}

class ConnectOrderItemDto {
  @ApiProperty()
  @IsString()
  externalSku: string;

  @ApiProperty()
  @IsString()
  title: string;

  @ApiProperty()
  @IsInt()
  @Min(1)
  quantity: number;

  @ApiProperty()
  @IsNumber()
  @Min(0)
  unitPriceBdt: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  variantLabel?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  mtoSpec?: Record<string, unknown>;
}

class ConnectAttributionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  utmSource?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  utmMedium?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  utmCampaign?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  utmContent?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  fbclid?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  landingPage?: string;
}

export class ConnectIngestOrderDto {
  @ApiProperty()
  @IsString()
  externalOrderId: string;

  @ApiPropertyOptional({ default: 'WEBSITE' })
  @IsOptional()
  @IsString()
  source?: 'WEBSITE' | 'LANDING_PAGE';

  @ApiProperty({ type: ConnectCustomerDto })
  @ValidateNested()
  @Type(() => ConnectCustomerDto)
  customer: ConnectCustomerDto;

  @ApiProperty({ type: [ConnectOrderItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ConnectOrderItemDto)
  items: ConnectOrderItemDto[];

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  deliveryChargeBdt?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  discountBdt?: number;

  @ApiPropertyOptional({ default: 'COD' })
  @IsOptional()
  @IsString()
  paymentMethod?: string;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  advancePaidBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customerIp?: string;

  @ApiPropertyOptional({ type: ConnectAttributionDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ConnectAttributionDto)
  attribution?: ConnectAttributionDto;
}

export class ConnectAbandonedDto {
  @ApiProperty()
  @IsString()
  externalSessionId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customerName?: string;

  @ApiProperty()
  @IsString()
  phone: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  address?: string;

  @ApiProperty({ type: [ConnectOrderItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ConnectOrderItemDto)
  items: ConnectOrderItemDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  landingPage?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  utmCampaign?: string;
}

export class ConnectReturnRequestDto {
  @ApiProperty({ description: 'Biznex orderNumber OR storefront externalOrderId' })
  @IsString()
  orderReference: string;

  @ApiProperty({ example: 'Wrong size received / Customer requested exchange' })
  @IsString()
  reason: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customerPhone?: string;
}
