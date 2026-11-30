import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class CreateHqExpenseDto {
  @ApiProperty({ example: 'ERP_HOSTING', description: 'ERP_HOSTING | LEGAL_TAX | GROUP_RENT | MANAGEMENT | SOFTWARE | OTHER' })
  @IsString()
  category: string;

  @ApiProperty({ example: 'Supabase Pro + VPS Cluster Monthly' })
  @IsString()
  title: string;

  @ApiProperty({ example: 12500 })
  @IsNumber()
  @Min(0.01)
  amountBdt: number;

  @ApiPropertyOptional({ default: 'BANK' })
  @IsOptional()
  @IsString()
  paymentMethod?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  expenseDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  vendorName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  referenceNo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}
