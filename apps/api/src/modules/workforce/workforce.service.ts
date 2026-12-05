import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AttendanceStatus,
  EmployeeDepartment,
  EmployeePayModel,
  JournalSourceType,
  OrderStatus,
  PayrollRunStatus,
} from '@biznex/database';
import {
  applyBasisPoints,
  BalancedJournalLineInput,
  bdtToPoisha,
} from '@biznex/shared';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { LedgerService } from '../ledger/ledger.service';
import {
  CreateEmployeeDto,
  CreateSalaryAdvanceDto,
  GeneratePayrollDto,
  PayPayrollDto,
  RecordAttendanceBatchDto,
  UpdateEmployeeDto,
} from './workforce.dto';

function getDhakaMonthBounds(periodMonth: string): { start: Date; end: Date } {
  const [yearStr, monthStr] = periodMonth.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr); // 1-12
  const offsetMs = 6 * 60 * 60 * 1000;
  const startUtc = Date.UTC(year, month - 1, 1, 0, 0, 0, 0) - offsetMs;
  const endUtc = Date.UTC(year, month, 1, 0, 0, 0, 0) - offsetMs;
  return { start: new Date(startUtc), end: new Date(endUtc) };
}

function getDhakaCurrentMonth(): string {
  const dhaka = new Date(Date.now() + 6 * 60 * 60 * 1000);
  return dhaka.toISOString().slice(0, 7);
}

@Injectable()
export class WorkforceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  // ==========================================================================
  // EMPLOYEES REGISTRY
  // ==========================================================================

  async listEmployees(organizationId: string, businessId: string) {
    const [employees, members] = await Promise.all([
      this.prisma.client.employee.findMany({
        where: { organizationId, businessId },
        include: {
          linkedUser: { select: { id: true, fullName: true, email: true } },
          salaryAdvances: {
            where: { isRecovered: false },
            select: { amountPoisha: true },
          },
        },
        orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.client.businessMembership.findMany({
        where: { organizationId, businessId, isActive: true },
        include: { user: { select: { id: true, fullName: true, email: true } } },
      }),
    ]);

    return {
      employees: employees.map((e) => ({
        ...e,
        openAdvancePoisha: e.salaryAdvances.reduce(
          (s, a) => s + a.amountPoisha,
          0n,
        ),
      })),
      availableUsers: members.map((m) => ({
        id: m.user.id,
        fullName: m.user.fullName,
        email: m.user.email,
        role: m.role,
      })),
    };
  }

  async createEmployee(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateEmployeeDto,
  ) {
    const code =
      dto.employeeCode?.trim().toUpperCase() ||
      `EMP-${randomBytes(2).toString('hex').toUpperCase()}`;

    const created = await this.prisma.client.employee.create({
      data: {
        organizationId: user.organizationId,
        businessId,
        employeeCode: code,
        fullName: dto.fullName.trim(),
        phone: dto.phone?.trim() || null,
        designation: dto.designation.trim(),
        department: dto.department ?? EmployeeDepartment.PRODUCTION,
        payModel: dto.payModel ?? EmployeePayModel.MONTHLY,
        baseSalaryPoisha: bdtToPoisha(dto.baseSalaryBdt ?? 0),
        dailyRatePoisha: bdtToPoisha(dto.dailyRateBdt ?? 0),
        overtimeHourlyRatePoisha: bdtToPoisha(dto.overtimeHourlyRateBdt ?? 0),
        pieceRatePoisha: bdtToPoisha(dto.pieceRateBdt ?? 0),
        commissionPerDeliveredPoisha: bdtToPoisha(dto.commissionPerDeliveredBdt ?? 0),
        commissionBps: dto.commissionBps ?? 0,
        linkedUserId: dto.linkedUserId || null,
        note: dto.note?.trim() || null,
      },
      include: {
        linkedUser: { select: { id: true, fullName: true, email: true } },
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'EMPLOYEE_CREATED',
      entityType: 'Employee',
      entityId: created.id,
      after: { code: created.employeeCode, fullName: created.fullName, payModel: created.payModel },
    });

    return created;
  }

  async updateEmployee(
    user: AuthenticatedUser,
    businessId: string,
    employeeId: string,
    dto: UpdateEmployeeDto,
  ) {
    const existing = await this.prisma.client.employee.findFirst({
      where: { id: employeeId, organizationId: user.organizationId, businessId },
    });
    if (!existing) throw new NotFoundException('Employee not found.');

    return this.prisma.client.employee.update({
      where: { id: existing.id },
      data: {
        ...(dto.designation !== undefined ? { designation: dto.designation.trim() } : {}),
        ...(dto.department !== undefined ? { department: dto.department } : {}),
        ...(dto.payModel !== undefined ? { payModel: dto.payModel } : {}),
        ...(dto.baseSalaryBdt !== undefined
          ? { baseSalaryPoisha: bdtToPoisha(dto.baseSalaryBdt) }
          : {}),
        ...(dto.dailyRateBdt !== undefined
          ? { dailyRatePoisha: bdtToPoisha(dto.dailyRateBdt) }
          : {}),
        ...(dto.overtimeHourlyRateBdt !== undefined
          ? { overtimeHourlyRatePoisha: bdtToPoisha(dto.overtimeHourlyRateBdt) }
          : {}),
        ...(dto.pieceRateBdt !== undefined
          ? { pieceRatePoisha: bdtToPoisha(dto.pieceRateBdt) }
          : {}),
        ...(dto.commissionPerDeliveredBdt !== undefined
          ? { commissionPerDeliveredPoisha: bdtToPoisha(dto.commissionPerDeliveredBdt) }
          : {}),
        ...(dto.commissionBps !== undefined ? { commissionBps: dto.commissionBps } : {}),
        ...(dto.linkedUserId !== undefined
          ? { linkedUserId: dto.linkedUserId || null }
          : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
  }

  // ==========================================================================
  // DAILY ATTENDANCE, OVERTIME & PIECE COUNT
  // ==========================================================================

  async listAttendance(
    organizationId: string,
    businessId: string,
    periodMonth?: string,
    workDate?: string,
  ) {
    const month = periodMonth || getDhakaCurrentMonth();
    return this.prisma.client.attendanceRecord.findMany({
      where: {
        organizationId,
        businessId,
        ...(workDate
          ? { workDate }
          : { workDate: { startsWith: month } }),
      },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            fullName: true,
            designation: true,
            department: true,
            payModel: true,
          },
        },
      },
      orderBy: [{ workDate: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
  }

  async recordAttendanceBatch(
    user: AuthenticatedUser,
    businessId: string,
    dto: RecordAttendanceBatchDto,
  ) {
    const empIds = [...new Set(dto.entries.map((e) => e.employeeId))];
    const validEmps = await this.prisma.client.employee.findMany({
      where: { id: { in: empIds }, organizationId: user.organizationId, businessId },
      select: { id: true },
    });
    if (validEmps.length !== empIds.length) {
      throw new BadRequestException('One or more employees do not belong to this business.');
    }

    const results = await this.prisma.client.$transaction(async (tx) => {
      const saved = [];
      for (const entry of dto.entries) {
        const rec = await tx.attendanceRecord.upsert({
          where: {
            employeeId_workDate: {
              employeeId: entry.employeeId,
              workDate: dto.workDate,
            },
          },
          update: {
            status: entry.status,
            overtimeHours: entry.overtimeHours ?? 0,
            pieceCount: entry.pieceCount ?? 0,
            note: entry.note?.trim() || null,
          },
          create: {
            organizationId: user.organizationId,
            businessId,
            employeeId: entry.employeeId,
            workDate: dto.workDate,
            status: entry.status,
            overtimeHours: entry.overtimeHours ?? 0,
            pieceCount: entry.pieceCount ?? 0,
            note: entry.note?.trim() || null,
          },
        });
        saved.push(rec);
      }
      return saved;
    });

    return { workDate: dto.workDate, count: results.length, records: results };
  }

  // ==========================================================================
  // SALARY ADVANCES (AUTO DOUBLE-ENTRY: Dr 1130 Employee Advances Receivable / Cr Cash/Bank/MFS)
  // ==========================================================================

  async listAdvances(organizationId: string, businessId: string) {
    return this.prisma.client.salaryAdvance.findMany({
      where: { organizationId, businessId },
      include: {
        employee: {
          select: { id: true, employeeCode: true, fullName: true, designation: true },
        },
        recoveredInPayroll: { select: { periodMonth: true, status: true } },
      },
      orderBy: [{ isRecovered: 'asc' }, { advanceDate: 'desc' }],
      take: 200,
    });
  }

  async createAdvance(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateSalaryAdvanceDto,
  ) {
    const emp = await this.prisma.client.employee.findFirst({
      where: {
        id: dto.employeeId,
        organizationId: user.organizationId,
        businessId,
      },
    });
    if (!emp) throw new NotFoundException('Employee not found.');

    const amountPoisha = bdtToPoisha(dto.amountBdt);
    const payCode = dto.paymentAccountCode || '1000';
    const advanceDate = dto.advanceDate ? new Date(dto.advanceDate) : new Date();

    return this.prisma.client.$transaction(async (tx) => {
      const journal = await this.ledger.postBalancedEntryInTx(tx, {
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        sourceType: JournalSourceType.SALARY_ADVANCE,
        sourceId: emp.id,
        entryDate: advanceDate,
        description: `Salary Advance to ${emp.fullName} (${emp.employeeCode})`,
        lines: [
          {
            accountCode: '1130',
            debitPoisha: amountPoisha,
            creditPoisha: 0n,
            description: `Employee salary advance receivable (${emp.fullName})`,
          },
          {
            accountCode: payCode,
            debitPoisha: 0n,
            creditPoisha: amountPoisha,
            description: `Advance disbursed via ${payCode}`,
          },
        ],
      });

      return tx.salaryAdvance.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          employeeId: emp.id,
          advanceDate,
          amountPoisha,
          paymentAccountCode: payCode,
          journalEntryId: journal.id,
          createdById: user.id,
          note: dto.note?.trim() || null,
        },
        include: {
          employee: { select: { employeeCode: true, fullName: true } },
        },
      });
    });
  }

  // ==========================================================================
  // SALES MODERATOR KPIs & DELIVERED-ORDER COMMISSION SCORECARD
  // ==========================================================================

  async getModeratorKpis(
    organizationId: string,
    businessId: string,
    periodMonth?: string,
  ) {
    const bounds = periodMonth ? getDhakaMonthBounds(periodMonth) : null;

    const [orders, linkedEmployees] = await Promise.all([
      this.prisma.client.order.findMany({
        where: {
          organizationId,
          businessId,
          isOfflineSale: false,
          ...(bounds
            ? { createdAt: { gte: bounds.start, lt: bounds.end } }
            : {}),
        },
        include: {
          assignedTo: { select: { id: true, fullName: true, email: true } },
          createdBy: { select: { id: true, fullName: true, email: true } },
          shipment: {
            select: {
              deliveryFeePoisha: true,
              codFeePoisha: true,
              returnFeePoisha: true,
            },
          },
        },
      }),
      this.prisma.client.employee.findMany({
        where: { organizationId, businessId, linkedUserId: { not: null } },
        select: {
          id: true,
          fullName: true,
          linkedUserId: true,
          commissionPerDeliveredPoisha: true,
          commissionBps: true,
        },
      }),
    ]);

    const empByUserId = new Map(
      linkedEmployees.map((e) => [e.linkedUserId as string, e]),
    );

    const stats = new Map<
      string,
      {
        userId: string;
        name: string;
        email: string;
        employeeId: string | null;
        assignedOrders: number;
        confirmedOrders: number;
        deliveredOrders: number;
        returnedOrders: number;
        cancelledOrders: number;
        deliveredRevenuePoisha: bigint;
        deliveredCogsPoisha: bigint;
        logisticsFeesPoisha: bigint;
      }
    >();

    for (const o of orders) {
      const actor = o.assignedTo || o.createdBy;
      const uid = actor?.id || 'UNASSIGNED';
      const cur = stats.get(uid) || {
        userId: uid,
        name: actor?.fullName || 'Unassigned / Website Direct',
        email: actor?.email || '',
        employeeId: empByUserId.get(uid)?.id ?? null,
        assignedOrders: 0,
        confirmedOrders: 0,
        deliveredOrders: 0,
        returnedOrders: 0,
        cancelledOrders: 0,
        deliveredRevenuePoisha: 0n,
        deliveredCogsPoisha: 0n,
        logisticsFeesPoisha: 0n,
      };

      cur.assignedOrders++;
      if (
        (
          [
            OrderStatus.CONFIRMED,
            OrderStatus.PACKING,
            OrderStatus.DISPATCHED,
            OrderStatus.DELIVERED,
            OrderStatus.PARTIAL_DELIVERED,
            OrderStatus.RETURNED,
          ] as OrderStatus[]
        ).includes(o.status)
      ) {
        cur.confirmedOrders++;
      }

      if (
        o.status === OrderStatus.DELIVERED ||
        o.status === OrderStatus.PARTIAL_DELIVERED
      ) {
        cur.deliveredOrders++;
        cur.deliveredRevenuePoisha += o.totalPoisha;
        cur.deliveredCogsPoisha += o.totalCogsPoisha;
        if (o.shipment) {
          cur.logisticsFeesPoisha +=
            o.shipment.deliveryFeePoisha + o.shipment.codFeePoisha;
        }
      } else if (o.status === OrderStatus.RETURNED) {
        cur.returnedOrders++;
        if (o.shipment) {
          cur.logisticsFeesPoisha +=
            o.shipment.deliveryFeePoisha + o.shipment.returnFeePoisha;
        }
      } else if (o.status === OrderStatus.CANCELLED) {
        cur.cancelledOrders++;
      }

      stats.set(uid, cur);
    }

    return [...stats.values()]
      .map((s) => {
        const emp = empByUserId.get(s.userId);
        const estimatedCommissionPoisha = emp
          ? emp.commissionPerDeliveredPoisha * BigInt(s.deliveredOrders) +
            applyBasisPoints(s.deliveredRevenuePoisha, emp.commissionBps)
          : 0n;

        const netContributionPoisha =
          s.deliveredRevenuePoisha -
          s.deliveredCogsPoisha -
          s.logisticsFeesPoisha -
          estimatedCommissionPoisha;

        return {
          ...s,
          confirmationRatePct:
            s.assignedOrders > 0
              ? Math.round((s.confirmedOrders / s.assignedOrders) * 10000) / 100
              : 0,
          deliverySuccessPct:
            s.confirmedOrders > 0
              ? Math.round((s.deliveredOrders / s.confirmedOrders) * 10000) / 100
              : 0,
          estimatedCommissionPoisha,
          netContributionPoisha,
        };
      })
      .sort((a, b) => Number(b.deliveredRevenuePoisha - a.deliveredRevenuePoisha));
  }

  // ==========================================================================
  // AUTOMATED MONTHLY SALARY SHEETS (DRAFT -> APPROVE -> PAY)
  // ==========================================================================

  async listPayrollRuns(organizationId: string, businessId: string) {
    return this.prisma.client.payrollRun.findMany({
      where: { organizationId, businessId },
      include: {
        items: {
          include: {
            employee: {
              select: {
                id: true,
                employeeCode: true,
                fullName: true,
                designation: true,
                department: true,
                payModel: true,
              },
            },
          },
          orderBy: { netPayPoisha: 'desc' },
        },
      },
      orderBy: { periodMonth: 'desc' },
      take: 24,
    });
  }

  async generatePayrollRun(
    user: AuthenticatedUser,
    businessId: string,
    dto: GeneratePayrollDto,
  ) {
    const existing = await this.prisma.client.payrollRun.findUnique({
      where: {
        businessId_periodMonth: { businessId, periodMonth: dto.periodMonth },
      },
    });
    if (existing && existing.status !== PayrollRunStatus.DRAFT) {
      throw new BadRequestException(
        `Payroll for ${dto.periodMonth} is already ${existing.status} and locked.`,
      );
    }

    const { start, end } = getDhakaMonthBounds(dto.periodMonth);

    const [employees, attendance, openAdvances, deliveredOrders] =
      await Promise.all([
        this.prisma.client.employee.findMany({
          where: { organizationId: user.organizationId, businessId, isActive: true },
        }),
        this.prisma.client.attendanceRecord.findMany({
          where: {
            organizationId: user.organizationId,
            businessId,
            workDate: { startsWith: dto.periodMonth },
          },
        }),
        this.prisma.client.salaryAdvance.findMany({
          where: {
            organizationId: user.organizationId,
            businessId,
            isRecovered: false,
          },
        }),
        this.prisma.client.order.findMany({
          where: {
            organizationId: user.organizationId,
            businessId,
            isOfflineSale: false,
            status: { in: [OrderStatus.DELIVERED, OrderStatus.PARTIAL_DELIVERED] },
            deliveredAt: { gte: start, lt: end },
          },
          select: {
            assignedToId: true,
            createdById: true,
            totalPoisha: true,
          },
        }),
      ]);

    if (employees.length === 0) {
      throw new BadRequestException(
        'No active employees found for this business. Add employees first.',
      );
    }

    const attByEmp = new Map<
      string,
      { daysPresent: number; halfDays: number; overtimeHours: number; pieceCount: number }
    >();
    for (const a of attendance) {
      const cur = attByEmp.get(a.employeeId) || {
        daysPresent: 0,
        halfDays: 0,
        overtimeHours: 0,
        pieceCount: 0,
      };
      if (a.status === AttendanceStatus.PRESENT) cur.daysPresent++;
      else if (a.status === AttendanceStatus.HALF_DAY) cur.halfDays++;
      cur.overtimeHours += a.overtimeHours;
      cur.pieceCount += a.pieceCount;
      attByEmp.set(a.employeeId, cur);
    }

    const advByEmp = new Map<string, bigint>();
    for (const adv of openAdvances) {
      advByEmp.set(adv.employeeId, (advByEmp.get(adv.employeeId) ?? 0n) + adv.amountPoisha);
    }

    const delivByUser = new Map<string, { count: number; revPoisha: bigint }>();
    for (const ord of deliveredOrders) {
      const uid = ord.assignedToId || ord.createdById;
      if (!uid) continue;
      const cur = delivByUser.get(uid) || { count: 0, revPoisha: 0n };
      cur.count++;
      cur.revPoisha += ord.totalPoisha;
      delivByUser.set(uid, cur);
    }

    let totalGrossPoisha = 0n;
    let totalAdvancesDeductedPoisha = 0n;
    let totalNetPayablePoisha = 0n;

    const itemCreates = employees.map((emp) => {
      const att = attByEmp.get(emp.id) || {
        daysPresent: 0,
        halfDays: 0,
        overtimeHours: 0,
        pieceCount: 0,
      };
      const deliv = emp.linkedUserId
        ? delivByUser.get(emp.linkedUserId) || { count: 0, revPoisha: 0n }
        : { count: 0, revPoisha: 0n };

      let basePayPoisha = 0n;
      let piecePayPoisha = 0n;
      let commissionPayPoisha = 0n;

      if (emp.payModel === EmployeePayModel.MONTHLY) {
        basePayPoisha = emp.baseSalaryPoisha;
      } else if (emp.payModel === EmployeePayModel.DAILY_WAGE) {
        const halfDayUnits = BigInt(att.daysPresent * 2 + att.halfDays);
        basePayPoisha = (emp.dailyRatePoisha * halfDayUnits) / 2n;
      } else if (emp.payModel === EmployeePayModel.PIECE_RATE) {
        basePayPoisha = emp.baseSalaryPoisha;
        piecePayPoisha = emp.pieceRatePoisha * BigInt(att.pieceCount);
      } else if (emp.payModel === EmployeePayModel.BASE_PLUS_COMMISSION) {
        basePayPoisha = emp.baseSalaryPoisha;
        commissionPayPoisha =
          emp.commissionPerDeliveredPoisha * BigInt(deliv.count) +
          applyBasisPoints(deliv.revPoisha, emp.commissionBps);
      }

      const overtimeMinutes = BigInt(Math.round(att.overtimeHours * 60));
      const overtimePayPoisha =
        (emp.overtimeHourlyRatePoisha * overtimeMinutes) / 60n;

      const grossPayPoisha =
        basePayPoisha + overtimePayPoisha + piecePayPoisha + commissionPayPoisha;

      const openAdv = advByEmp.get(emp.id) ?? 0n;
      const advanceDeductionPoisha =
        openAdv > grossPayPoisha ? grossPayPoisha : openAdv;
      const netPayPoisha = grossPayPoisha - advanceDeductionPoisha;

      totalGrossPoisha += grossPayPoisha;
      totalAdvancesDeductedPoisha += advanceDeductionPoisha;
      totalNetPayablePoisha += netPayPoisha;

      return {
        employeeId: emp.id,
        daysPresent: att.daysPresent,
        halfDays: att.halfDays,
        overtimeHours: att.overtimeHours,
        pieceCount: att.pieceCount,
        deliveredOrdersCount: deliv.count,
        deliveredRevenuePoisha: deliv.revPoisha,
        basePayPoisha,
        overtimePayPoisha,
        piecePayPoisha,
        commissionPayPoisha,
        bonusPoisha: 0n,
        grossPayPoisha,
        advanceDeductionPoisha,
        netPayPoisha,
      };
    });

    return this.prisma.client.$transaction(async (tx) => {
      if (existing) {
        await tx.payrollItem.deleteMany({ where: { payrollRunId: existing.id } });
        return tx.payrollRun.update({
          where: { id: existing.id },
          data: {
            totalGrossPoisha,
            totalAdvancesDeductedPoisha,
            totalNetPayablePoisha,
            note: dto.note?.trim() || existing.note,
            items: { create: itemCreates },
          },
          include: {
            items: { include: { employee: { select: { employeeCode: true, fullName: true, payModel: true } } } },
          },
        });
      }

      return tx.payrollRun.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          periodMonth: dto.periodMonth,
          status: PayrollRunStatus.DRAFT,
          totalGrossPoisha,
          totalAdvancesDeductedPoisha,
          totalNetPayablePoisha,
          createdById: user.id,
          note: dto.note?.trim() || null,
          items: { create: itemCreates },
        },
        include: {
          items: { include: { employee: { select: { employeeCode: true, fullName: true, payModel: true } } } },
        },
      });
    });
  }

  /**
   * Approves a DRAFT PayrollRun atomically:
   * Accrues Gross Salary Expense (Dr 6200 / Cr 1130 Advances Recovered + Cr 2100 Net Payable)
   * and recovers open SalaryAdvance entries FIFO without forgiving excess unrecovered advances.
   */
  async approvePayrollRun(
    user: AuthenticatedUser,
    businessId: string,
    payrollRunId: string,
  ) {
    const run = await this.prisma.client.payrollRun.findFirst({
      where: {
        id: payrollRunId,
        organizationId: user.organizationId,
        businessId,
      },
      include: { items: true },
    });
    if (!run) throw new NotFoundException('Payroll run not found.');
    if (run.status !== PayrollRunStatus.DRAFT) {
      throw new BadRequestException(`Payroll run is already ${run.status}.`);
    }

    return this.prisma.client.$transaction(async (tx) => {
      let accrualJournalEntryId: string | null = null;
      if (run.totalGrossPoisha > 0n) {
        const lines: BalancedJournalLineInput[] = [
          {
            accountCode: '6200',
            debitPoisha: run.totalGrossPoisha,
            creditPoisha: 0n,
            description: `Gross Salaries, Wages & Commissions (${run.periodMonth})`,
          },
        ];
        if (run.totalAdvancesDeductedPoisha > 0n) {
          lines.push({
            accountCode: '1130',
            debitPoisha: 0n,
            creditPoisha: run.totalAdvancesDeductedPoisha,
            description: `Employee salary advances recovered (${run.periodMonth})`,
          });
        }
        if (run.totalNetPayablePoisha > 0n) {
          lines.push({
            accountCode: '2100',
            debitPoisha: 0n,
            creditPoisha: run.totalNetPayablePoisha,
            description: `Net Salary Payable accrued (${run.periodMonth})`,
          });
        }

        const journal = await this.ledger.postBalancedEntryInTx(tx, {
          organizationId: user.organizationId,
          businessId,
          actorUserId: user.id,
          sourceType: JournalSourceType.PAYROLL,
          sourceId: run.id,
          description: `Payroll Accrual (${run.periodMonth}) — ${run.items.length} staff`,
          lines,
        });
        accrualJournalEntryId = journal.id;
      }

      // FIFO recovery of employee salary advances up to exact advanceDeductionPoisha
      for (const item of run.items) {
        if (item.advanceDeductionPoisha <= 0n) continue;

        const openAdvances = await tx.salaryAdvance.findMany({
          where: {
            organizationId: user.organizationId,
            businessId,
            employeeId: item.employeeId,
            isRecovered: false,
          },
          orderBy: [{ advanceDate: 'asc' }, { createdAt: 'asc' }],
        });

        let remainingToRecover = item.advanceDeductionPoisha;
        for (const adv of openAdvances) {
          if (remainingToRecover <= 0n) break;

          if (adv.amountPoisha <= remainingToRecover) {
            await tx.salaryAdvance.update({
              where: { id: adv.id },
              data: {
                isRecovered: true,
                recoveredInPayrollId: run.id,
              },
            });
            remainingToRecover -= adv.amountPoisha;
          } else {
            // Partial recovery: keep unrecovered balance open for next payroll & record recovered slice
            const unrecoveredBalance = adv.amountPoisha - remainingToRecover;
            await tx.salaryAdvance.update({
              where: { id: adv.id },
              data: {
                amountPoisha: unrecoveredBalance,
                note: `${adv.note ? `${adv.note} · ` : ''}Partial carry-forward after ${run.periodMonth} payroll`,
              },
            });
            await tx.salaryAdvance.create({
              data: {
                organizationId: user.organizationId,
                businessId,
                employeeId: adv.employeeId,
                advanceDate: adv.advanceDate,
                amountPoisha: remainingToRecover,
                paymentAccountCode: adv.paymentAccountCode,
                isRecovered: true,
                recoveredInPayrollId: run.id,
                journalEntryId: adv.journalEntryId,
                createdById: adv.createdById,
                note: `Recovered portion in ${run.periodMonth} payroll (from advance ${adv.id.slice(0, 8)})`,
              },
            });
            remainingToRecover = 0n;
          }
        }
      }

      return tx.payrollRun.update({
        where: { id: run.id },
        data: {
          status: PayrollRunStatus.APPROVED,
          accrualJournalEntryId,
        },
      });
    });
  }

  /**
   * Pays an APPROVED PayrollRun atomically:
   * Disburses Net Payable after advance deductions (Dr 2100 Salary Payable / Cr Cash/Bank/MFS).
   */
  async payPayrollRun(
    user: AuthenticatedUser,
    businessId: string,
    payrollRunId: string,
    dto: PayPayrollDto,
  ) {
    const run = await this.prisma.client.payrollRun.findFirst({
      where: {
        id: payrollRunId,
        organizationId: user.organizationId,
        businessId,
      },
    });
    if (!run) throw new NotFoundException('Payroll run not found.');
    if (run.status !== PayrollRunStatus.APPROVED) {
      throw new BadRequestException(
        `Payroll run must be APPROVED before disbursement (current: ${run.status}).`,
      );
    }

    const payCode = dto.paymentAccountCode || '1010';

    return this.prisma.client.$transaction(async (tx) => {
      let paymentJournalEntryId: string | null = null;

      if (run.totalNetPayablePoisha > 0n) {
        const journal = await this.ledger.postBalancedEntryInTx(tx, {
          organizationId: user.organizationId,
          businessId,
          actorUserId: user.id,
          sourceType: JournalSourceType.PAYROLL,
          sourceId: run.id,
          description: `Payroll Disbursement (${run.periodMonth})`,
          lines: [
            {
              accountCode: '2100',
              debitPoisha: run.totalNetPayablePoisha,
              creditPoisha: 0n,
              description: `Net salary paid (${run.periodMonth})`,
            },
            {
              accountCode: payCode,
              debitPoisha: 0n,
              creditPoisha: run.totalNetPayablePoisha,
              description: `Disbursed via account ${payCode}`,
            },
          ],
        });
        paymentJournalEntryId = journal.id;
      }

      return tx.payrollRun.update({
        where: { id: run.id },
        data: {
          status: PayrollRunStatus.PAID,
          paymentAccountCode: payCode,
          paymentJournalEntryId,
          paidAt: new Date(),
        },
      });
    });
  }
}
