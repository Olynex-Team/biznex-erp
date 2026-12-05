import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';

export enum OrderSourceDto {
  WEBSITE = 'WEBSITE',
  LANDING_PAGE = 'LANDING_PAGE',
  FACEBOOK = 'FACEBOOK',
  WHATSAPP = 'WHATSAPP',
  MESSENGER = 'MESSENGER',
  PHONE = 'PHONE',
  SHOWROOM_POS = 'SHOWROOM_POS',
  WHOLESALE_B2B = 'WHOLESALE_B2B',
}

export enum OrderStatusDto {
  PENDING = 'PENDING',
  FOLLOW_UP = 'FOLLOW_UP',
  CONFIRMED = 'CONFIRMED',
  PACKING = 'PACKING',
  DISPATCHED = 'DISPATCHED',
  DELIVERED = 'DELIVERED',
  PARTIAL_DELIVERED = 'PARTIAL_DELIVERED',
  RETURNED = 'RETURNED',
  CANCELLED = 'CANCELLED',
}

export enum PaymentMethodDto {
  COD = 'COD',
  CASH = 'CASH',
  BKASH = 'BKASH',
  NAGAD = 'NAGAD',
  EPS = 'EPS',
  SSLCOMMERZ = 'SSLCOMMERZ',
  BANK = 'BANK',
  MIXED = 'MIXED',
}

export enum PaymentStatusDto {
  UNPAID = 'UNPAID',
  PARTIAL = 'PARTIAL',
  PAID = 'PAID',
  REFUNDED = 'REFUNDED',
}

export class OrderItemInputDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  variantId?: string;

  @ApiProperty({ example: 'KHM-NIRANI-STD' })
  @IsString()
  sku: string;

  @ApiProperty({ example: 'Smart Nirani Weeding Machine' })
  @IsString()
  title: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  variantLabel?: string;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  quantity: number;

  @ApiProperty({ example: 1100 })
  @IsNumber()
  @Min(0)
  unitPriceBdt: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  mtoSpec?: Record<string, unknown>;
}

export class CreateManualOrderDto {
  @ApiPropertyOptional({ enum: OrderSourceDto, default: OrderSourceDto.PHONE })
  @IsOptional()
  @IsEnum(OrderSourceDto)
  source?: OrderSourceDto;

  @ApiProperty({ example: 'Md. Karim' })
  @IsString()
  customerName: string;

  @ApiProperty({ example: '01712345678' })
  @IsString()
  customerPhone: string;

  @ApiProperty({ example: 'House 12, Road 4, Mirpur-10, Dhaka' })
  @IsString()
  customerAddress: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  district?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  upazila?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customerNote?: string;

  @ApiProperty({ type: [OrderItemInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => OrderItemInputDto)
  items: OrderItemInputDto[];

  @ApiPropertyOptional({ example: 120, default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  deliveryChargeBdt?: number;

  @ApiPropertyOptional({ example: 0, default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  discountBdt?: number;

  @ApiPropertyOptional({ enum: PaymentMethodDto, default: PaymentMethodDto.COD })
  @IsOptional()
  @IsEnum(PaymentMethodDto)
  paymentMethod?: PaymentMethodDto;

  @ApiPropertyOptional({ example: 0, default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  advancePaidBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  utmCampaign?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  transactionId?: string;

  @ApiPropertyOptional({ enum: PaymentStatusDto })
  @IsOptional()
  @IsEnum(PaymentStatusDto)
  paymentStatus?: PaymentStatusDto;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  couponCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  parcelWeightGrams?: number;
}

export class PosPaymentSplitDto {
  @ApiProperty({ example: 'CASH', description: 'CASH | BKASH | NAGAD | BANK | DUE' })
  @IsString()
  method: string;

  @ApiProperty({ example: 1050 })
  @IsNumber()
  @Min(0)
  amountBdt: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  trxId?: string;
}

export class CreatePosSaleDto {
  @ApiPropertyOptional({ example: 'Walk-in Customer' })
  @IsOptional()
  @IsString()
  customerName?: string;

  @ApiPropertyOptional({ example: '01700000000' })
  @IsOptional()
  @IsString()
  customerPhone?: string;

  @ApiPropertyOptional({ example: 'Showroom Counter' })
  @IsOptional()
  @IsString()
  customerAddress?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;

  @ApiProperty({ type: [OrderItemInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => OrderItemInputDto)
  items: OrderItemInputDto[];

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  discountBdt?: number;

  @ApiProperty({ type: [PosPaymentSplitDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PosPaymentSplitDto)
  paymentSplits: PosPaymentSplitDto[];
}

export class DeliveredItemQtyDto {
  @ApiProperty()
  @IsUUID()
  orderItemId: string;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(0)
  deliveredQuantity: number;
}

export class UpdateOrderStatusDto {
  @ApiProperty({ enum: OrderStatusDto })
  @IsEnum(OrderStatusDto)
  status: OrderStatusDto;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  deliveryFeeBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  codFeeBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  returnFeeBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  cancelReasonCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  cancelReasonNote?: string;

  @ApiPropertyOptional({ type: [DeliveredItemQtyDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DeliveredItemQtyDto)
  deliveredItems?: DeliveredItemQtyDto[];
}

export class AddOrderNoteDto {
  @ApiPropertyOptional({ example: 'CONFIRMED', description: 'NO_ANSWER | SWITCHED_OFF | CONFIRMED | RESCHEDULE | FAKE | NOTE' })
  @IsOptional()
  @IsString()
  callTag?: string;

  @ApiProperty({ example: 'Customer confirmed delivery tomorrow afternoon' })
  @IsString()
  content: string;
}

export class UpdateOrderDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customerName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customerPhone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customerAddress?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  district?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  upazila?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customerNote?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  deliveryChargeBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  discountBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  advancePaidBdt?: number;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  assignedToId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  transactionId?: string;

  @ApiPropertyOptional({ enum: PaymentStatusDto })
  @IsOptional()
  @IsEnum(PaymentStatusDto)
  paymentStatus?: PaymentStatusDto;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  couponCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  parcelWeightGrams?: number;

  @ApiPropertyOptional({ type: [OrderItemInputDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => OrderItemInputDto)
  items?: OrderItemInputDto[];
}

export class BulkUpdateOrderStatusDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @IsUUID('all', { each: true })
  orderIds: string[];

  @ApiProperty({ enum: OrderStatusDto })
  @IsEnum(OrderStatusDto)
  status: OrderStatusDto;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  cancelReasonCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  cancelReasonNote?: string;
}

export class OrderPicklistDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @IsUUID('all', { each: true })
  orderIds: string[];
}


export class CreateOrderRefundDto {
  @ApiProperty({ example: 500 })
  @IsNumber()
  @Min(0.01)
  amountBdt: number;

  @ApiPropertyOptional({
    example: '1020',
    description: '1000 Cash | 1010 Bank | 1020 MFS (bKash/Nagad)',
    default: '1020',
  })
  @IsOptional()
  @IsString()
  paymentAccountCode?: string;

  @ApiProperty({ example: 'Customer cancelled advance order / partial damaged refund' })
  @IsString()
  reason: string;

  @ApiPropertyOptional({ example: 'BKASH-REF-9912' })
  @IsOptional()
  @IsString()
  referenceNo?: string;

  @ApiPropertyOptional({ example: '2026-12-05' })
  @IsOptional()
  @IsDateString()
  refundDate?: string;
}

export class CreateOrderExchangeDto {
  @ApiProperty({ type: [OrderItemInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => OrderItemInputDto)
  items: OrderItemInputDto[];

  @ApiPropertyOptional({ example: 0, default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  deliveryChargeBdt?: number;

  @ApiPropertyOptional({ example: 0, default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  discountBdt?: number;

  @ApiPropertyOptional({ example: 0, default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  advancePaidBdt?: number;

  @ApiPropertyOptional({ enum: PaymentMethodDto, default: PaymentMethodDto.COD })
  @IsOptional()
  @IsEnum(PaymentMethodDto)
  paymentMethod?: PaymentMethodDto;

  @ApiPropertyOptional({ example: 'Size exchange M -> L' })
  @IsOptional()
  @IsString()
  reason?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  queueReturnInspection?: boolean;
}
