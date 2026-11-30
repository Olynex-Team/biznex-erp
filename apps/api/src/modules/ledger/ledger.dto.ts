import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  ValidateNested,
} from 'class-validator';

export enum JournalSourceTypeDto {
  MANUAL = 'MANUAL',
  ORDER_DELIVERY = 'ORDER_DELIVERY',
  POS_SALE = 'POS_SALE',
  COURIER_RETURN = 'COURIER_RETURN',
  COURIER_SETTLEMENT = 'COURIER_SETTLEMENT',
  PURCHASE_GRN = 'PURCHASE_GRN',
  PRODUCTION_YIELD = 'PRODUCTION_YIELD',
  EXPENSE = 'EXPENSE',
  PAYROLL = 'PAYROLL',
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
