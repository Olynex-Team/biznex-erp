import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';
import { AccountType } from '@biznex/database';

export enum JournalSourceTypeDto {
  MANUAL = 'MANUAL',
  ORDER_DELIVERY = 'ORDER_DELIVERY',
  POS_SALE = 'POS_SALE',
  B2B_SALE = 'B2B_SALE',
  B2B_PAYMENT = 'B2B_PAYMENT',
  COURIER_RETURN = 'COURIER_RETURN',
  COURIER_SETTLEMENT = 'COURIER_SETTLEMENT',
  PURCHASE_GRN = 'PURCHASE_GRN',
  SUPPLIER_PAYMENT = 'SUPPLIER_PAYMENT',
  PRODUCTION_ISSUE = 'PRODUCTION_ISSUE',
  PRODUCTION_YIELD = 'PRODUCTION_YIELD',
  FIXED_ASSET = 'FIXED_ASSET',
  DEPRECIATION = 'DEPRECIATION',
  EXPENSE = 'EXPENSE',
  PAYROLL = 'PAYROLL',
  SALARY_ADVANCE = 'SALARY_ADVANCE',
  OWNER_CAPITAL = 'OWNER_CAPITAL',
  HQ_EXPENSE = 'HQ_EXPENSE',
  REVERSAL = 'REVERSAL',
}

export class PostJournalLineDto {
  @ApiProperty({ example: '6100', description: 'Account code from Chart of Accounts' })
  @IsString()
  accountCode: string;

  @ApiProperty({ example: '2500000', description: 'Debit amount in integer poisha (100 poisha = 1 BDT)' })
  @IsString()
  @Matches(/^\d+$/, { message: 'debitPoisha must be a non-negative integer string' })
  debitPoisha: string;

  @ApiProperty({ example: '0', description: 'Credit amount in integer poisha (100 poisha = 1 BDT)' })
  @IsString()
  @Matches(/^\d+$/, { message: 'creditPoisha must be a non-negative integer string' })
  creditPoisha: string;

  @ApiPropertyOptional({ example: 'November warehouse rent' })
  @IsOptional()
  @IsString()
  memo?: string;
}

export class PostJournalEntryDto {
  @ApiProperty({ example: 'Monthly building rent paid from bank' })
  @IsString()
  description: string;

  @ApiPropertyOptional({ enum: JournalSourceTypeDto, default: JournalSourceTypeDto.MANUAL })
  @IsOptional()
  @IsEnum(JournalSourceTypeDto)
  sourceType?: JournalSourceTypeDto;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  sourceId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  entryDate?: string;

  @ApiProperty({ type: [PostJournalLineDto] })
  @IsArray()
  @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => PostJournalLineDto)
  lines: PostJournalLineDto[];
}

export class CreateAccountDto {
  @ApiProperty({ example: '1011' })
  @IsString()
  @Matches(/^[0-9A-Za-z-]{2,16}$/, { message: 'Account code must be 2-16 alphanumeric characters' })
  code: string;

  @ApiProperty({ example: 'Dutch-Bangla Bank (Business A/C)' })
  @IsString()
  name: string;

  @ApiProperty({ enum: AccountType })
  @IsEnum(AccountType)
  type: AccountType;

  @ApiPropertyOptional({ example: 'BANK', default: 'CUSTOM' })
  @IsOptional()
  @IsString()
  subType?: string;
}

export class UpdateAccountDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateBankReconciliationDto {
  @ApiProperty({ example: '1010', description: 'Account code (1000 Cash | 1010 Bank | 1020 MFS | custom 10xx)' })
  @IsString()
  accountCode: string;

  @ApiProperty({ example: '2026-11-30' })
  @IsDateString()
  statementDate: string;

  @ApiProperty({ example: 452000.5, description: 'Actual bank/bKash statement ending balance in BDT' })
  @IsNumber()
  statementBalanceBdt: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class CashBoxActionDto {
  @ApiProperty({ enum: ['OWNER_DEPOSIT', 'OWNER_WITHDRAWAL', 'TRANSFER'] })
  @IsIn(['OWNER_DEPOSIT', 'OWNER_WITHDRAWAL', 'TRANSFER'])
  action: 'OWNER_DEPOSIT' | 'OWNER_WITHDRAWAL' | 'TRANSFER';

  @ApiProperty({ example: 100000, description: 'Amount in BDT' })
  @IsNumber()
  @Min(0.01)
  amountBdt: number;

  @ApiPropertyOptional({ example: '1000', description: 'Target account for deposit/withdrawal: 1000 Cash | 1010 Bank | 1020 bKash/MFS' })
  @IsOptional()
  @IsString()
  accountCode?: string;

  @ApiPropertyOptional({ example: '1000', description: 'Source account for TRANSFER' })
  @IsOptional()
  @IsString()
  fromAccountCode?: string;

  @ApiPropertyOptional({ example: '1010', description: 'Destination account for TRANSFER' })
  @IsOptional()
  @IsString()
  toAccountCode?: string;

  @ApiPropertyOptional({ example: 'Starting cash balance for factory' })
  @IsOptional()
  @IsString()
  note?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  entryDate?: string;
}
