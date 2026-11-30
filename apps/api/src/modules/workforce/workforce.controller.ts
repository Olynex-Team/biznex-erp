import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/auth/auth.decorators';
import { PermissionsGuard } from '../../common/auth/permissions.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { WorkforceService } from './workforce.service';
import {
  CreateEmployeeDto,
  CreateSalaryAdvanceDto,
  GeneratePayrollDto,
  PayPayrollDto,
  RecordAttendanceBatchDto,
  UpdateEmployeeDto,
} from './workforce.dto';

@ApiTags('Workforce, Attendance, Moderator KPIs & Payroll')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('businesses/:businessId/workforce')
export class WorkforceController {
  constructor(private readonly workforceService: WorkforceService) {}

  @Get('employees')
  @RequirePermissions('workforce:read')
  @ApiOperation({ summary: 'List employees (Monthly, Daily, Piece-Rate, Base+Commission) and linkable users' })
  listEmployees(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.workforceService.listEmployees(user.organizationId, businessId);
  }

  @Post('employees')
  @RequirePermissions('workforce:manage')
  @ApiOperation({ summary: 'Create an employee profile in this business' })
  createEmployee(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateEmployeeDto,
  ) {
    return this.workforceService.createEmployee(user, businessId, dto);
  }

  @Patch('employees/:employeeId')
  @RequirePermissions('workforce:manage')
  @ApiOperation({ summary: 'Update employee pay model, rates, linked moderator user, or active status' })
  updateEmployee(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('employeeId') employeeId: string,
    @Body() dto: UpdateEmployeeDto,
  ) {
    return this.workforceService.updateEmployee(
      user,
      businessId,
      employeeId,
      dto,
    );
  }

  @Get('attendance')
  @RequirePermissions('workforce:read')
  @ApiOperation({ summary: 'List attendance, overtime & piece-rate counts for a month or date' })
  listAttendance(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('periodMonth') periodMonth?: string,
    @Query('workDate') workDate?: string,
  ) {
    return this.workforceService.listAttendance(
      user.organizationId,
      businessId,
      periodMonth,
      workDate,
    );
  }

  @Post('attendance')
  @RequirePermissions('workforce:manage')
  @ApiOperation({ summary: 'Upsert daily attendance, overtime hours & piece counts' })
  recordAttendance(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: RecordAttendanceBatchDto,
  ) {
    return this.workforceService.recordAttendanceBatch(user, businessId, dto);
  }

  @Get('advances')
  @RequirePermissions('workforce:read')
  @ApiOperation({ summary: 'List salary advances and recovery status' })
  listAdvances(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.workforceService.listAdvances(user.organizationId, businessId);
  }

  @Post('advances')
  @RequirePermissions('workforce:manage')
  @ApiOperation({ summary: 'Issue a salary advance (auto-posts Dr 2100 / Cr Cash/Bank/MFS)' })
  createAdvance(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateSalaryAdvanceDto,
  ) {
    return this.workforceService.createAdvance(user, businessId, dto);
  }

  @Get('moderator-kpis')
  @RequirePermissions('workforce:read')
  @ApiOperation({ summary: 'Sales Moderator scorecard: Assigned -> Confirmed % -> Delivered % -> Commission -> Net Profit' })
  getModeratorKpis(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('periodMonth') periodMonth?: string,
  ) {
    return this.workforceService.getModeratorKpis(
      user.organizationId,
      businessId,
      periodMonth,
    );
  }

  @Get('payroll')
  @RequirePermissions('workforce:read')
  @ApiOperation({ summary: 'List generated monthly Payroll Runs and employee salary lines' })
  listPayroll(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.workforceService.listPayrollRuns(user.organizationId, businessId);
  }

  @Post('payroll')
  @RequirePermissions('workforce:manage')
  @ApiOperation({ summary: 'Generate or refresh a DRAFT monthly Salary Sheet from attendance, pieces & delivered commissions' })
  generatePayroll(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: GeneratePayrollDto,
  ) {
    return this.workforceService.generatePayrollRun(user, businessId, dto);
  }

  @Post('payroll/:runId/approve')
  @RequirePermissions('workforce:manage')
  @ApiOperation({ summary: 'Approve Salary Sheet: accrues Dr 6200 / Cr 2100 and marks open advances recovered' })
  approvePayroll(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('runId') runId: string,
  ) {
    return this.workforceService.approvePayrollRun(user, businessId, runId);
  }

  @Post('payroll/:runId/pay')
  @RequirePermissions('workforce:manage')
  @ApiOperation({ summary: 'Disburse APPROVED Salary Sheet: posts Dr 2100 / Cr Cash/Bank/MFS' })
  payPayroll(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('runId') runId: string,
    @Body() dto: PayPayrollDto,
  ) {
    return this.workforceService.payPayrollRun(user, businessId, runId, dto);
  }
}
