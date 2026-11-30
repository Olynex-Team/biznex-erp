import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/auth/auth.decorators';
import { PermissionsGuard } from '../../common/auth/permissions.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { MotherService } from './mother.service';

@ApiTags('Mother Dashboard')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions('mother:view')
@Controller('mother')
export class MotherController {
  constructor(private readonly motherService: MotherService) {}

  @Get('overview')
  @ApiOperation({
    summary:
      'Consolidated Mother Dashboard KPIs, Cash Bridge, Business Comparison, and Audit Trail',
  })
  overview(@CurrentUser() user: AuthenticatedUser) {
    return this.motherService.getOverview(user);
  }
}
