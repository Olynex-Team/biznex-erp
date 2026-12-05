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
import { FiscalPeriodStatus } from '@biznex/database';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/auth/auth.decorators';
import { PermissionsGuard } from '../../common/auth/permissions.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { LedgerService } from './ledger.service';
import {
  CashBoxActionDto,
  CreateAccountDto,
  CreateBankReconciliationDto,
  PostJournalEntryDto,
  UpdateAccountDto,
} from './ledger.dto';

@ApiTags('Accounting Ledger & CFO Financial Statements')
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

  @Post('accounts')
  @RequirePermissions('accounting:post')
  @ApiOperation({ summary: 'Create a custom Chart of Accounts entry (e.g. specific Bank or MFS account)' })
  createAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateAccountDto,
  ) {
    return this.ledgerService.createAccount(user, businessId, dto);
  }

  @Patch('accounts/:accountId')
  @RequirePermissions('accounting:post')
  @ApiOperation({ summary: 'Rename or toggle an active non-system account' })
  updateAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('accountId') accountId: string,
    @Body() dto: UpdateAccountDto,
  ) {
    return this.ledgerService.updateAccount(user, businessId, accountId, dto);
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
      Number(limit || 25),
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

  @Post('cash-box')
  @RequirePermissions('accounting:post')
  @ApiOperation({
    summary:
      'Simple BD Cash Box: Owner Capital Deposit, Owner Withdrawal, or Cash↔Bank↔MFS Transfer (auto-posts balanced journal without Debit/Credit jargon)',
  })
  recordCashBox(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CashBoxActionDto,
  ) {
    return this.ledgerService.recordCashBoxAction(user, businessId, dto);
  }

  @Post('entries/:entryId/reverse')
  @RequirePermissions('accounting:post')
  @ApiOperation({ summary: 'Post an immutable mirror reversal voucher for a journal entry' })
  reverseEntry(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('entryId') entryId: string,
  ) {
    return this.ledgerService.reverseEntry(user, businessId, entryId);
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

  @Get('statements/pnl')
  @RequirePermissions('accounting:read')
  @ApiOperation({ summary: 'Full Profit & Loss Statement (Income Statement) with date filtering' })
  pnl(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.ledgerService.getProfitAndLossStatement(
      user.organizationId,
      businessId,
      from,
      to,
    );
  }

  @Get('statements/balance-sheet')
  @RequirePermissions('accounting:read')
  @ApiOperation({ summary: 'Full Balance Sheet verifying Assets === Liabilities + Equity + Current Earnings' })
  balanceSheet(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('asOf') asOf?: string,
  ) {
    return this.ledgerService.getBalanceSheetStatement(
      user.organizationId,
      businessId,
      asOf,
    );
  }

  @Get('statements/cash-flow')
  @RequirePermissions('accounting:read')
  @ApiOperation({ summary: 'Direct Cash Flow Statement (Operating, Investing, Financing) + Profit vs. Cash Bridge' })
  cashFlow(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.ledgerService.getCashFlowStatement(
      user.organizationId,
      businessId,
      from,
      to,
    );
  }

  @Get('books')
  @RequirePermissions('accounting:read')
  @ApiOperation({ summary: 'Running Balance Cash / Bank / MFS / GL Account Book' })
  accountBook(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('accountCode') accountCode = '1000',
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.ledgerService.getAccountBook(
      user.organizationId,
      businessId,
      accountCode,
      from,
      to,
    );
  }

  @Get('reconciliations')
  @RequirePermissions('accounting:read')
  @ApiOperation({ summary: 'List historical Bank / Cash / MFS reconciliation snapshots' })
  listReconciliations(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.ledgerService.listReconciliations(user.organizationId, businessId);
  }

  @Post('reconciliations')
  @RequirePermissions('accounting:post')
  @ApiOperation({ summary: 'Reconcile Bank / Cash / MFS ending statement balance against General Ledger' })
  recordReconciliation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateBankReconciliationDto,
  ) {
    return this.ledgerService.recordReconciliation(user, businessId, dto);
  }

  @Get('periods')
  @RequirePermissions('accounting:read')
  @ApiOperation({ summary: 'List open and closed fiscal accounting periods (YYYY-MM)' })
  listPeriods(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.ledgerService.listFiscalPeriods(user.organizationId, businessId);
  }

  @Post('periods/:periodMonth/close')
  @RequirePermissions('accounting:post')
  @ApiOperation({ summary: 'Close and lock a fiscal period (YYYY-MM) against backdated postings' })
  closePeriod(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('periodMonth') periodMonth: string,
    @Body() body?: { note?: string },
  ) {
    return this.ledgerService.setFiscalPeriodStatus(
      user,
      businessId,
      periodMonth,
      FiscalPeriodStatus.CLOSED,
      body?.note,
    );
  }

  @Post('periods/:periodMonth/reopen')
  @RequirePermissions('accounting:post')
  @ApiOperation({ summary: 'Reopen a previously closed fiscal period (YYYY-MM)' })
  reopenPeriod(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('periodMonth') periodMonth: string,
    @Body() body?: { note?: string },
  ) {
    return this.ledgerService.setFiscalPeriodStatus(
      user,
      businessId,
      periodMonth,
      FiscalPeriodStatus.OPEN,
      body?.note,
    );
  }
}
