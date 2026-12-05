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

  @ApiPropertyOptional({ example: 'https://r2.example.com/receipts/vps-bill.pdf' })
  @IsOptional()
  @IsString()
  attachmentUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class VoidHqExpenseDto {
  @ApiProperty({ example: 'Duplicate billing entry' })
  @IsString()
  reason: string;
}

export class PostHqCapitalDto {
  @ApiProperty({ example: 'DEPOSIT', description: 'DEPOSIT | DRAWING' })
  @IsString()
  direction: string;

  @ApiProperty({ example: 50000 })
  @IsNumber()
  @Min(0.01)
  amountBdt: number;

  @ApiPropertyOptional({ default: '1010', description: '1000 HQ Cash | 1010 HQ Bank | 1020 HQ MFS' })
  @IsOptional()
  @IsString()
  accountCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  entryDate?: string;

  @ApiPropertyOptional({ example: 'Monthly HQ operating fund transfer' })
  @IsOptional()
  @IsString()
  description?: string;
}
