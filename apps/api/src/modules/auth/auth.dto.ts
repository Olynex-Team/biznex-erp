import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  Length,
  MinLength,
} from 'class-validator';

export enum LoginDeviceTypeDto {
  WEB = 'WEB',
  ANDROID = 'ANDROID',
  IOS = 'IOS',
}

export class LoginDto {
  @ApiProperty({ example: 'admin@biznex.local' })
  @IsEmail()
  email: string;

  @ApiProperty({ example: 'ChangeMe@2026!' })
  @IsString()
  @MinLength(6)
  password: string;

  @ApiPropertyOptional({ example: '123456', description: 'Required when TOTP 2FA is enabled' })
  @IsOptional()
  @IsString()
  @Length(6, 6)
  totpCode?: string;

  @ApiPropertyOptional({ enum: LoginDeviceTypeDto, default: LoginDeviceTypeDto.WEB })
  @IsOptional()
  @IsEnum(LoginDeviceTypeDto)
  deviceType?: LoginDeviceTypeDto;

  @ApiPropertyOptional({ example: 'Chrome Desktop / Pixel 8 Android' })
  @IsOptional()
  @IsString()
  deviceName?: string;
}

export class RefreshTokenDto {
  @ApiProperty()
  @IsString()
  refreshToken: string;
}

export class VerifyTotpDto {
  @ApiProperty({ example: '123456' })
  @IsString()
  @Length(6, 6)
  code: string;
}
