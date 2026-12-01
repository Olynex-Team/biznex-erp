import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Length } from 'class-validator';

export class SendManualSmsDto {
  @ApiProperty({ example: '01712345678' })
  @IsString()
  phone: string;

  @ApiProperty({ example: 'Your parcel has been dispatched!' })
  @IsString()
  @Length(2, 600)
  message: string;

  @ApiPropertyOptional({ example: 'MANUAL' })
  @IsOptional()
  @IsString()
  eventType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  orderId?: string;
}
