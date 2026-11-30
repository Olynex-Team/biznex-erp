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
  IsUUID,
  Length,
  Min,
  ValidateNested,
} from 'class-validator';

export enum ProductSourcingModeDto {
  PURCHASED = 'PURCHASED',
  MANUFACTURED = 'MANUFACTURED',
  HYBRID = 'HYBRID',
  MAKE_TO_ORDER = 'MAKE_TO_ORDER',
  SERVICE = 'SERVICE',
}

export class BundleComponentInputDto {
  @ApiProperty()
  @IsUUID()
  componentVariantId: string;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  quantity: number;
}

export class CreateVariantInputDto {
  @ApiProperty({ example: 'KHM-NIRANI-STD' })
  @IsString()
  @Length(2, 64)
  sku: string;

  @ApiPropertyOptional({ example: '894123456001' })
  @IsOptional()
  @IsString()
  barcode?: string;

  @ApiPropertyOptional({ example: 'Standard / Double Blade' })
  @IsOptional()
  @IsString()
  variantName?: string;

  @ApiPropertyOptional({ example: { size: 'L', color: 'Black' } })
  @IsOptional()
  @IsObject()
  attributes?: Record<string, string>;

  @ApiProperty({ example: 1100, description: 'Retail / Online price in BDT' })
  @IsNumber()
  @Min(0)
  retailPriceBdt: number;

  @ApiPropertyOptional({ example: 1050, description: 'Showroom POS price in BDT' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  posPriceBdt?: number;

  @ApiPropertyOptional({ example: 850, description: 'Wholesale / B2B price in BDT' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  wholesalePriceBdt?: number;

  @ApiPropertyOptional({ example: 440, description: 'Default purchase/BOM cost in BDT' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  defaultCostBdt?: number;

  @ApiPropertyOptional({ example: 1200 })
  @IsOptional()
  @IsInt()
  @Min(0)
  weightGrams?: number;

  @ApiPropertyOptional({ type: [BundleComponentInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BundleComponentInputDto)
  bundleComponents?: BundleComponentInputDto[];
}

export class CreateProductDto {
  @ApiProperty({ example: 'Smart Nirani Weeding Machine' })
  @IsString()
  @Length(2, 160)
  name: string;

  @ApiPropertyOptional({ example: 'Agro Tools' })
  @IsOptional()
  @IsString()
  category?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ enum: ProductSourcingModeDto, default: ProductSourcingModeDto.PURCHASED })
  @IsOptional()
  @IsEnum(ProductSourcingModeDto)
  sourcingMode?: ProductSourcingModeDto;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isBundle?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  trackExpiry?: boolean;

  @ApiPropertyOptional({ default: 10 })
  @IsOptional()
  @IsInt()
  @Min(0)
  lowStockAlertAt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  imageUrl?: string;

  @ApiProperty({ type: [CreateVariantInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateVariantInputDto)
  variants: CreateVariantInputDto[];
}

export class UpdateVariantDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  variantName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  barcode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  retailPriceBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  posPriceBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  wholesalePriceBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  defaultCostBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateProductDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(2, 160)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  category?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ enum: ProductSourcingModeDto })
  @IsOptional()
  @IsEnum(ProductSourcingModeDto)
  sourcingMode?: ProductSourcingModeDto;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  trackExpiry?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  lowStockAlertAt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  imageUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
