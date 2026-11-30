import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class MobileBarcodeQuickActionDto {
  @ApiProperty({ example: '8901234567890', description: 'Scanned product barcode, SKU, or order number' })
  @IsString()
  code: string;

  @ApiProperty({ enum: ['RECEIVE_STOCK', 'DAMAGE_WRITE_OFF', 'MARK_ORDER_PACKED'] })
  @IsIn(['RECEIVE_STOCK', 'DAMAGE_WRITE_OFF', 'MARK_ORDER_PACKED'])
  action: 'RECEIVE_STOCK' | 'DAMAGE_WRITE_OFF' | 'MARK_ORDER_PACKED';

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  quantity?: number;

  @ApiPropertyOptional({ default: 0, description: 'Unit cost in BDT when receiving stock' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  unitCostBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}
