import {
  Body,
  Controller,
  Get,
  Param,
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
import { LedgerService } from './ledger.service';
import { PostJournalEntryDto } from './ledger.dto';

@ApiTags('Accounting Ledger')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('businesses/:businessId/ledger')
export class LedgerController {
  constructor(private readonly ledgerService: LedgerService) {}

  @Get('accounts')
  @RequirePermissions('accounting:read')
  @ApiOperation({ summary: 'List business Chart of Accounts with live integer-poisha balances' })
  listAccounts(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.ledgerService.listAccountsWithBalances(
      user.organizationId,
      businessId,
    );
  }

  @Get('entries')
  @RequirePermissions('accounting:read')
  @ApiOperation({ summary: 'List paginated double-entry journal entries' })
  listEntries(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.ledgerService.listEntries(
      user.organizationId,
      businessId,
      Number(page || 1),
      Number(limit || 20),
    );
  }

  @Post('entries')
  @RequirePermissions('accounting:post')
  @ApiOperation({ summary: 'Post a balanced double-entry journal voucher (Debit === Credit in poisha)' })
  postEntry(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: PostJournalEntryDto,
  ) {
    return this.ledgerService.postFromDto(user, businessId, dto);
  }

  @Get('trial-balance')
  @RequirePermissions('accounting:read')
  @ApiOperation({ summary: 'Real-time Trial Balance verifying Debit === Credit across all accounts' })
  trialBalance(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.ledgerService.getTrialBalance(user.organizationId, businessId);
  }
}
