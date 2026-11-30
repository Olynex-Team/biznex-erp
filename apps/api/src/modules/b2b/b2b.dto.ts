import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

export class CreateDealerDto {
  @ApiProperty({ example: 'Rahim Agro Distributors' })
  @IsString()
  businessName: string;

  @ApiPropertyOptional({ example: 'DLR-DHK-01' })
  @IsOptional()
  @IsString()
  code?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  contactName?: string;

  @ApiProperty({ example: '01711000000' })
  @IsString()
  phone: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  address?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  district?: string;

  @ApiPropertyOptional({ default: 0, description: 'Credit limit in BDT (0 = unlimited)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  creditLimitBdt?: number;

  @ApiPropertyOptional({ default: 0, description: 'Opening receivable owed by dealer in BDT' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  openingBalanceBdt?: number;

  @ApiPropertyOptional({ default: 0, description: 'Custom wholesale discount in bps (500 = 5%)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  discountBps?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class ChallanItemInputDto {
  @ApiProperty()
  @IsString()
  variantId: string;

  @ApiProperty({ example: 20 })
  @IsInt()
  @Min(1)
  quantity: number;

  @ApiPropertyOptional({ description: 'Override wholesale unit price in BDT' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  unitPriceBdt?: number;
}

export class CreateDealerChallanDto {
  @ApiProperty()
  @IsString()
  dealerId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  warehouseId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  challanDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  discountBdt?: number;

  @ApiPropertyOptional({ default: 0, description: 'Immediate cash/bank advance paid at dispatch' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  advancePaidBdt?: number;

  @ApiPropertyOptional({ default: '1010', description: 'Account for advancePaidBdt (1000|1010|1020)' })
  @IsOptional()
  @IsString()
  paymentAccountCode?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  overrideCreditLimit?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;

  @ApiProperty({ type: [ChallanItemInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ChallanItemInputDto)
  items: ChallanItemInputDto[];
}

export class RecordDealerPaymentDto {
  @ApiProperty({ example: 25000 })
  @IsNumber()
  @Min(0.01)
  amountBdt: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  challanId?: string;

  @ApiPropertyOptional({ default: '1010', description: '1000 Cash | 1010 Bank | 1020 MFS' })
  @IsOptional()
  @IsString()
  paymentAccountCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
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
