import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { LandedCostMethod, PurchaseCurrency } from '@biznex/database';

export class CreateSupplierDto {
  @ApiProperty()
  @IsString()
  name: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  code?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  contactName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  address?: string;

  @ApiPropertyOptional({ default: 'Bangladesh' })
  @IsOptional()
  @IsString()
  country?: string;

  @ApiPropertyOptional({ enum: PurchaseCurrency, default: PurchaseCurrency.BDT })
  @IsOptional()
  @IsEnum(PurchaseCurrency)
  currency?: PurchaseCurrency;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  openingPayableBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class PurchaseOrderItemInputDto {
  @ApiProperty()
  @IsString()
  variantId: string;

  @ApiProperty()
  @IsInt()
  @Min(1)
  quantityOrdered: number;

  @ApiProperty({ description: 'Unit price in PO currency (BDT, USD, or CNY)' })
  @IsNumber()
  @Min(0)
  unitPriceForeign: number;

  @ApiPropertyOptional({ default: 0, description: 'Unit weight in grams (used for WEIGHT landed cost allocation)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  weightGrams?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  expiresAt?: string;
}

export class CreatePurchaseOrderDto {
  @ApiProperty()
  @IsString()
  supplierId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  warehouseId?: string;

  @ApiPropertyOptional({ enum: PurchaseCurrency, default: PurchaseCurrency.BDT })
  @IsOptional()
  @IsEnum(PurchaseCurrency)
  currency?: PurchaseCurrency;

  @ApiPropertyOptional({ default: 1, description: 'BDT per 1 unit of foreign currency (e.g. 17.50 for CNY, 122 for USD)' })
  @IsOptional()
  @IsNumber()
  @Min(0.01)
  exchangeRateBdt?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  freightCostBdt?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  customsDutyBdt?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  localCarryingBdt?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  otherLandedBdt?: number;

  @ApiPropertyOptional({ enum: LandedCostMethod, default: LandedCostMethod.VALUE })
  @IsOptional()
  @IsEnum(LandedCostMethod)
  landedAllocationMethod?: LandedCostMethod;

  @ApiPropertyOptional({ default: '1010', description: '1000 Cash | 1010 Bank | 2000 Supplier AP' })
  @IsOptional()
  @IsString()
  landedPaymentAccount?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  expectedDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  attachmentUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;

  @ApiProperty({ type: [PurchaseOrderItemInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PurchaseOrderItemInputDto)
  items: PurchaseOrderItemInputDto[];
}

export class ReceiveGrnItemDto {
  @ApiProperty()
  @IsString()
  purchaseOrderItemId: string;

  @ApiProperty()
  @IsInt()
  @Min(0)
  qcPassedQty: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  qcRejectedQty?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  expiresAt?: string;
}

export class ReceiveGrnDto {
  @ApiPropertyOptional({
    description:
      'Optional GL override (omit for per-item auto routing): 1200 Raw Materials | 1220 Finished Goods | 1230 Packaging | 1250 Consumables & Gas | 1260 Spare Parts',
  })
  @IsOptional()
  @IsString()
  inventoryAccountCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  attachmentUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;

  @ApiProperty({ type: [ReceiveGrnItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ReceiveGrnItemDto)
  items: ReceiveGrnItemDto[];
}

export class RecordSupplierPaymentDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  purchaseOrderId?: string;

  @ApiProperty()
  @IsNumber()
  @Min(0.01)
  amountBdt: number;

  @ApiPropertyOptional({ default: '1010', description: '1000 Cash | 1010 Bank | 1020 MFS' })
  @IsOptional()
  @IsString()
  paymentAccountCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  paymentDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  referenceNo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}


export class RejectPurchaseOrderDto {
  @ApiProperty({ example: 'Unit cost above negotiated supplier contract' })
  @IsString()
  reason: string;
}

export class PurchaseReturnItemInputDto {
  @ApiProperty()
  @IsString()
  variantId: string;

  @ApiProperty({ example: 2, description: 'Returned quantity in display units (supports decimals for sqft/kg)' })
  @IsNumber()
  @Min(0.01)
  quantityReturned: number;

  @ApiProperty({ example: 1500, description: 'Agreed supplier credit per display unit in BDT' })
  @IsNumber()
  @Min(0)
  unitCreditBdt: number;
}

export class CreatePurchaseReturnDto {
  @ApiProperty({ example: 'Defective rust-stained sheets returned to supplier' })
  @IsString()
  reason: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  returnDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  attachmentUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;

  @ApiProperty({ type: [PurchaseReturnItemInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PurchaseReturnItemInputDto)
  items: PurchaseReturnItemInputDto[];
}
