import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { USER_ROLES, UserRole } from '@biznex/shared';

export class BusinessRoleAssignmentDto {
  @ApiProperty()
  @IsUUID()
  businessId: string;

  @ApiProperty({ enum: USER_ROLES })
  @IsEnum(USER_ROLES)
  role: UserRole;
}

export class CreateUserDto {
  @ApiProperty({ example: 'moderator@company.com' })
  @IsEmail()
  email: string;

  @ApiProperty({ example: 'Rahim Uddin' })
  @IsString()
  fullName: string;

  @ApiPropertyOptional({ example: '01711223344' })
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiProperty({ example: 'StrongPass@123' })
  @IsString()
  @MinLength(8)
  password: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isSuperAdmin?: boolean;

  @ApiPropertyOptional({ type: [BusinessRoleAssignmentDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BusinessRoleAssignmentDto)
  assignments?: BusinessRoleAssignmentDto[];
}

export class UpdateUserMembershipsDto {
  @ApiProperty({ type: [BusinessRoleAssignmentDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BusinessRoleAssignmentDto)
  assignments: BusinessRoleAssignmentDto[];
}

export class UpdateUserStatusDto {
  @ApiProperty()
  @IsBoolean()
  isActive: boolean;
}
