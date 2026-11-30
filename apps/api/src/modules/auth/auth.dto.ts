import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  Length,
  Matches,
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

export class SignupTenantDto {
  @ApiProperty({ example: 'Dhaka Agro Group' })
  @IsString()
  @MinLength(2)
  organizationName: string;

  @ApiProperty({ example: 'dhaka-agro-group' })
  @IsString()
  @Matches(/^[a-z0-9-]+$/, { message: 'organizationSlug must be lowercase letters, digits, and hyphens' })
  organizationSlug: string;

  @ApiProperty({ example: 'Md. Hasan Mahmud' })
  @IsString()
  @MinLength(2)
  fullName: string;

  @ApiProperty({ example: 'owner@dhakaagro.com' })
  @IsEmail()
  email: string;

  @ApiPropertyOptional({ example: '01711000000' })
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiProperty({ example: 'StrongPass@2026!' })
  @IsString()
  @MinLength(8)
  password: string;

  @ApiPropertyOptional({
    enum: ['STARTER', 'GROWTH', 'PRO_MFG', 'ENTERPRISE'],
    default: 'GROWTH',
  })
  @IsOptional()
  @IsIn(['STARTER', 'GROWTH', 'PRO_MFG', 'ENTERPRISE'])
  planCode?: 'STARTER' | 'GROWTH' | 'PRO_MFG' | 'ENTERPRISE';
}
