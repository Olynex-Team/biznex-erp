import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Length,
  Matches,
} from 'class-validator';
import {
  BUSINESS_TEMPLATE_KEYS,
  BusinessTemplateKey,
} from '@biznex/shared';

export class CreateBusinessDto {
  @ApiProperty({ example: 'Khamari Agro' })
  @IsString()
  @Length(2, 100)
  name: string;

  @ApiProperty({ example: 'khamari-agro' })
  @IsString()
  @Matches(/^[a-z0-9-]+$/, {
    message: 'Slug must contain only lowercase letters, numbers, and hyphens.',
  })
  slug: string;

  @ApiProperty({ example: 'KHM', description: '2-6 uppercase letters used as order/invoice prefix' })
  @IsString()
  @Matches(/^[A-Z0-9]{2,6}$/, {
    message: 'Invoice prefix must be 2 to 6 uppercase letters or digits.',
  })
  invoicePrefix: string;

  @ApiProperty({ enum: BUSINESS_TEMPLATE_KEYS, example: 'MANUFACTURING_ECOMMERCE' })
  @IsEnum(BUSINESS_TEMPLATE_KEYS)
  templateKey: BusinessTemplateKey;

  @ApiPropertyOptional({ example: '01714053051' })
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiPropertyOptional({ example: 'info@khamariagro.com' })
  @IsOptional()
  @IsString()
  email?: string;

  @ApiPropertyOptional({ example: 'Bogura Sadar, Bogura' })
  @IsOptional()
  @IsString()
  address?: string;

  @ApiPropertyOptional({ example: 'Warehouse Building #2, Sherpur Road' })
  @IsOptional()
  @IsString()
  buildingInfo?: string;

  @ApiPropertyOptional({ example: 'https://khamariagro.com' })
  @IsOptional()
  @IsString()
  websiteDomain?: string;

  @ApiPropertyOptional({
    description: 'Optional override for template default feature flags',
  })
  @IsOptional()
  @IsObject()
  featureFlags?: Partial<Record<string, boolean>>;
}

export class UpdateFeatureFlagsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  manufacturing?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  fefoExpiry?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  mtoJobs?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  courierCod?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  offlinePos?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  b2bDealers?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  landedCost?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoDeductOnCourierBooking?: boolean;
}

export enum IntegrationProviderDto {
  STEADFAST = 'STEADFAST',
  PATHAO = 'PATHAO',
  REDX = 'REDX',
  BDCOURIER = 'BDCOURIER',
  SMS_GATEWAY = 'SMS_GATEWAY',
  PAYMENT_GATEWAY = 'PAYMENT_GATEWAY',
}

export class SaveCredentialDto {
  @ApiProperty({ enum: IntegrationProviderDto })
  @IsEnum(IntegrationProviderDto)
  provider: IntegrationProviderDto;

  @ApiProperty({ example: 'Primary Steadfast Account' })
  @IsString()
  @Length(2, 80)
  label: string;

  @ApiProperty({
    example: { apiKey: 'xxx', secretKey: 'yyy' },
    description: 'Encrypted at rest using AES-256-GCM',
  })
  @IsObject()
  secrets: Record<string, string>;
}

export class CreateWebsiteConnectorDto {
  @ApiProperty({ example: 'Main Next.js Storefront' })
  @IsString()
  @Length(2, 80)
  name: string;

  @ApiPropertyOptional({ enum: ['CUSTOM', 'WOOCOMMERCE', 'SHOPIFY'], default: 'CUSTOM' })
  @IsOptional()
  @IsEnum(['CUSTOM', 'WOOCOMMERCE', 'SHOPIFY'])
  platform?: 'CUSTOM' | 'WOOCOMMERCE' | 'SHOPIFY';

  @ApiProperty({ example: 'https://khamariagro.com' })
  @IsString()
  domain: string;

  @ApiPropertyOptional({ example: 'https://khamariagro.com/api/webhooks/biznex' })
  @IsOptional()
  @IsUrl({ require_tld: false })
  webhookUrl?: string;
}

export class UpdateBusinessDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(2, 100)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z0-9]{2,6}$/, {
    message: 'Invoice prefix must be 2 to 6 uppercase letters or digits.',
  })
  invoicePrefix?: string;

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

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  buildingInfo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  logoUrl?: string;
}

export class UpdateOperationalSettingsDto {
  @ApiPropertyOptional({ enum: ['STEADFAST', 'PATHAO', 'REDX', 'MANUAL'] })
  @IsOptional()
  @IsString()
  defaultCourier?: 'STEADFAST' | 'PATHAO' | 'REDX' | 'MANUAL';

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoBookCourierOnConfirm?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  defaultInsideDhakaBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  defaultSubDhakaBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  defaultOutsideDhakaBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  freeShippingMinOrderBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  duplicateWindowHours?: number;

  @ApiPropertyOptional()
  @IsOptional()
  fraudAutoRiskThresholdPct?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  invoiceFooterNote?: string;

  @ApiPropertyOptional({ enum: ['REVENUE_PCT', 'PROFIT_PCT', 'SEPARATE_ONLY', 'FIXED_DEPRECIATION'] })
  @IsOptional()
  @IsString()
  capexRecoveryMode?: 'REVENUE_PCT' | 'PROFIT_PCT' | 'SEPARATE_ONLY' | 'FIXED_DEPRECIATION';

  @ApiPropertyOptional()
  @IsOptional()
  capexRecoveryPct?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  includeDepreciationInOperatingPnl?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  expenseApprovalThresholdBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  poApprovalThresholdBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  autoAlertPhone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  enableLowStockAlerts?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  enableFefoExpiryAlerts?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  enableAutoCourierPolling?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  vatEnabled?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  binNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  tinNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  defaultVatRatePct?: number;

  @ApiPropertyOptional({ enum: ['INCLUSIVE', 'EXCLUSIVE'] })
  @IsOptional()
  @IsString()
  vatPricingMode?: 'INCLUSIVE' | 'EXCLUSIVE';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  mushakSeriesPrefix?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  whatsappTemplates?: Record<string, string>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  smsRules?: Record<string, unknown>;
}

export class UpdateWebsiteConnectorDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(2, 80)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  webhookUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}


export class UpsertExternalSkuMappingDto {
  @ApiProperty({ example: 'khamari-smart-weeder' })
  @IsString()
  @Length(1, 120)
  externalSku: string;

  @ApiProperty({ description: 'Target Biznex ProductVariant UUID' })
  @IsUUID()
  variantId: string;

  @ApiPropertyOptional({ description: 'Optional specific WebsiteConnector UUID' })
  @IsOptional()
  @IsUUID()
  connectorId?: string;

  @ApiPropertyOptional({ example: 'Maps Khamari landing page slug to Smart Nirani SKU' })
  @IsOptional()
  @IsString()
  note?: string;
}
