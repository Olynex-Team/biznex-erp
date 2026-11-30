import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  AttendanceStatus,
  EmployeeDepartment,
  EmployeePayModel,
} from '@biznex/database';

export class CreateEmployeeDto {
  @ApiProperty()
  @IsString()
  fullName: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  employeeCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiProperty()
  @IsString()
  designation: string;

  @ApiPropertyOptional({ enum: EmployeeDepartment, default: EmployeeDepartment.PRODUCTION })
  @IsOptional()
  @IsEnum(EmployeeDepartment)
  department?: EmployeeDepartment;

  @ApiPropertyOptional({ enum: EmployeePayModel, default: EmployeePayModel.MONTHLY })
  @IsOptional()
  @IsEnum(EmployeePayModel)
  payModel?: EmployeePayModel;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  baseSalaryBdt?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  dailyRateBdt?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  overtimeHourlyRateBdt?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  pieceRateBdt?: number;

  @ApiPropertyOptional({ default: 0, description: 'Fixed BDT commission per DELIVERED order' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  commissionPerDeliveredBdt?: number;

  @ApiPropertyOptional({ default: 0, description: 'Revenue commission in basis points (100 = 1%)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  commissionBps?: number;

  @ApiPropertyOptional({ description: 'Link to ERP User ID for Sales Moderator KPIs & auto-commission' })
  @IsOptional()
  @IsString()
  linkedUserId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class UpdateEmployeeDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  designation?: string;

  @ApiPropertyOptional({ enum: EmployeeDepartment })
  @IsOptional()
  @IsEnum(EmployeeDepartment)
  department?: EmployeeDepartment;

  @ApiPropertyOptional({ enum: EmployeePayModel })
  @IsOptional()
  @IsEnum(EmployeePayModel)
  payModel?: EmployeePayModel;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  baseSalaryBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  dailyRateBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  overtimeHourlyRateBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  pieceRateBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  commissionPerDeliveredBdt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  commissionBps?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  linkedUserId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class AttendanceEntryInputDto {
  @ApiProperty()
  @IsString()
  employeeId: string;

  @ApiProperty({ enum: AttendanceStatus, default: AttendanceStatus.PRESENT })
  @IsEnum(AttendanceStatus)
  status: AttendanceStatus;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  overtimeHours?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  pieceCount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class RecordAttendanceBatchDto {
  @ApiProperty({ example: '2026-11-30', description: 'YYYY-MM-DD (Asia/Dhaka)' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'workDate must be YYYY-MM-DD' })
  workDate: string;

  @ApiProperty({ type: [AttendanceEntryInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => AttendanceEntryInputDto)
  entries: AttendanceEntryInputDto[];
}

export class CreateSalaryAdvanceDto {
  @ApiProperty()
  @IsString()
  employeeId: string;

  @ApiProperty()
  @IsNumber()
  @Min(1)
  amountBdt: number;

  @ApiPropertyOptional({ default: '1000', description: '1000 Cash | 1010 Bank | 1020 MFS' })
  @IsOptional()
  @IsString()
  paymentAccountCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  advanceDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class GeneratePayrollDto {
  @ApiProperty({ example: '2026-11', description: 'Period month in YYYY-MM format' })
  @IsString()
  @Matches(/^\d{4}-\d{2}$/, { message: 'periodMonth must be YYYY-MM' })
  periodMonth: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class PayPayrollDto {
  @ApiPropertyOptional({ default: '1010', description: '1000 Cash | 1010 Bank | 1020 MFS' })
  @IsOptional()
  @IsString()
  paymentAccountCode?: string;
}
