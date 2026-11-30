import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsIn, IsOptional, IsString } from 'class-validator';
import { BillingProvider } from '@biznex/database';

export class InitiateSaasCheckoutDto {
  @ApiProperty({ enum: ['STARTER', 'GROWTH', 'PRO_MFG', 'ENTERPRISE'] })
  @IsIn(['STARTER', 'GROWTH', 'PRO_MFG', 'ENTERPRISE'])
  planCode: 'STARTER' | 'GROWTH' | 'PRO_MFG' | 'ENTERPRISE';

  @ApiProperty({ enum: BillingProvider, default: BillingProvider.BKASH })
  @IsEnum(BillingProvider)
  provider: BillingProvider;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class ConfirmSaasInvoiceDto {
  @ApiProperty({ example: 'BKS928374651', description: 'bKash / SSLCommerz / Stripe / Bank reference TrxID' })
  @IsString()
  gatewayTrxId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}
