import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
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
import { UsersService } from './users.service';
import {
  CreateUserDto,
  UpdateUserMembershipsDto,
  UpdateUserStatusDto,
} from './users.dto';

@ApiTags('Users & Roles')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions('users:manage')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @ApiOperation({ summary: 'List all staff accounts and their per-business role assignments' })
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.list(user);
  }

  @Post()
  @ApiOperation({ summary: 'Create a staff user login with per-business role assignments' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateUserDto,
  ) {
    return this.usersService.create(user, dto);
  }

  @Patch(':userId/memberships')
  @ApiOperation({ summary: 'Update business role assignments for a staff account' })
  updateMemberships(
    @CurrentUser() user: AuthenticatedUser,
    @Param('userId') userId: string,
    @Body() dto: UpdateUserMembershipsDto,
  ) {
    return this.usersService.updateMemberships(user, userId, dto);
  }

  @Patch(':userId/status')
  @ApiOperation({ summary: 'Activate or deactivate a staff account (revokes active sessions)' })
  updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('userId') userId: string,
    @Body() dto: UpdateUserStatusDto,
  ) {
    return this.usersService.updateStatus(user, userId, dto);
  }
}
