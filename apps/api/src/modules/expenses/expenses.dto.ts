import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

export enum ExpenseCategoryDto {
  PRODUCTION = 'PRODUCTION',
  MARKETING = 'MARKETING',
  LOGISTICS = 'LOGISTICS',
  RENT_UTILITIES = 'RENT_UTILITIES',
  PAYROLL = 'PAYROLL',
  COMMUNICATION = 'COMMUNICATION',
  TECHNOLOGY = 'TECHNOLOGY',
  MAINTENANCE = 'MAINTENANCE',
  DAMAGES_LOSS = 'DAMAGES_LOSS',
  OTHER = 'OTHER',
}

export class CreateExpenseDto {
  @ApiProperty({ example: '2026-11-30' })
  @IsDateString()
  expenseDate: string;

  @ApiProperty({ enum: ExpenseCategoryDto })
  @IsEnum(ExpenseCategoryDto)
  category: ExpenseCategoryDto;

  @ApiProperty({ example: 'November Warehouse Building Rent' })
  @IsString()
  title: string;

  @ApiProperty({ example: 25000 })
  @IsNumber()
  @Min(0.01)
  amountBdt: number;

  @ApiPropertyOptional({ example: '1000', description: '1000 Cash | 1010 Bank | 1020 MFS' })
  @IsOptional()
  @IsString()
  paymentAccountCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  vendorName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;

  @ApiPropertyOptional({ example: 'https://r2.example.com/receipts/nov-rent.pdf' })
  @IsOptional()
  @IsString()
  attachmentUrl?: string;
}

export class VoidExpenseDto {
  @ApiProperty({ example: 'Duplicate voucher entry — reversed cleanly' })
  @IsString()
  reason: string;
}

export class RejectApprovalDto {
  @ApiProperty({ example: 'Missing supplier receipt attachment' })
  @IsString()
  reason: string;
}
