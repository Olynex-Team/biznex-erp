'use client';

import React, { useEffect, useState } from 'react';
import {
  Award,
  CalendarCheck,
  CheckCircle2,
  CreditCard,
  Download,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt, poishaToBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import {
  AppSelect,
  Button,
  Input,
  Label,
  PageHeader,
  SlideOver,
  StatusBadge,
  Tabs,
  TabsList,
  TabsTrigger,
  exportToCsv,
} from '@/components/ui';
import { apiRequest } from '@/lib/api';

interface EmployeeRow {
  id: string;
  employeeCode: string;
  fullName: string;
  phone?: string | null;
  designation: string;
  department: string;
  payModel: 'MONTHLY' | 'DAILY_WAGE' | 'PIECE_RATE' | 'BASE_PLUS_COMMISSION';
  baseSalaryPoisha: string;
  dailyRatePoisha: string;
  pieceRatePoisha: string;
  commissionPerDeliveredPoisha: string;
  commissionBps: number;
  openAdvancePoisha: string;
  isActive: boolean;
  linkedUser?: { id: string; fullName: string; email: string } | null;
}

interface UserOption {
  id: string;
  fullName: string;
  email: string;
  role: string;
}

interface ModeratorKpiRow {
  userId: string;
  name: string;
  assignedOrders: number;
  confirmedOrders: number;
  deliveredOrders: number;
  returnedOrders: number;
  confirmationRatePct: number;
  deliverySuccessPct: number;
  deliveredRevenuePoisha: string;
  deliveredCogsPoisha: string;
  logisticsFeesPoisha: string;
  estimatedCommissionPoisha: string;
  netContributionPoisha: string;
}

interface PayrollRunRow {
  id: string;
  periodMonth: string;
  status: 'DRAFT' | 'APPROVED' | 'PAID';
  totalGrossPoisha: string;
  totalAdvancesDeductedPoisha: string;
  totalNetPayablePoisha: string;
  paidAt?: string | null;
  items: Array<{
    id: string;
    daysPresent: number;
    halfDays: number;
    overtimeHours: number;
    pieceCount: number;
    deliveredOrdersCount: number;
    basePayPoisha: string;
    overtimePayPoisha: string;
    piecePayPoisha: string;
    commissionPayPoisha: string;
    grossPayPoisha: string;
    advanceDeductionPoisha: string;
    netPayPoisha: string;
    employee: { employeeCode: string; fullName: string; payModel: string; designation: string };
  }>;
}

function getCurrentMonth(): string {
  const dhaka = new Date(Date.now() + 6 * 60 * 60 * 1000);
  return dhaka.toISOString().slice(0, 7);
}

function getTodayDate(): string {
  const dhaka = new Date(Date.now() + 6 * 60 * 60 * 1000);
  return dhaka.toISOString().slice(0, 10);
}

export function WorkforceClient({ businessId }: { businessId: string }) {
  const [tab, setTab] = useState<'PAYROLL' | 'KPIS' | 'ATTENDANCE' | 'STAFF'>('PAYROLL');
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [kpis, setKpis] = useState<ModeratorKpiRow[]>([]);
  const [runs, setRuns] = useState<PayrollRunRow[]>([]);
  const [periodMonth, setPeriodMonth] = useState(getCurrentMonth());
  const [workDate, setWorkDate] = useState(getTodayDate());
  const [submitting, setSubmitting] = useState(false);
  const [empDrawerOpen, setEmpDrawerOpen] = useState(false);
  const [advDrawerOpen, setAdvDrawerOpen] = useState(false);

  // New Employee Form
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [designation, setDesignation] = useState('');
  const [department, setDepartment] = useState('PRODUCTION');
  const [payModel, setPayModel] = useState<EmployeeRow['payModel']>('MONTHLY');
  const [baseSalaryBdt, setBaseSalaryBdt] = useState(15000);
  const [dailyRateBdt, setDailyRateBdt] = useState(600);
  const [pieceRateBdt, setPieceRateBdt] = useState(15);
  const [commPerOrderBdt, setCommPerOrderBdt] = useState(20);
  const [linkedUserId, setLinkedUserId] = useState('');

  // Advance Form
  const [advEmpId, setAdvEmpId] = useState('');
  const [advAmountBdt, setAdvAmountBdt] = useState(2000);
  const [advAcct, setAdvAcct] = useState('1000');
  const [advNote, setAdvNote] = useState('');

  // Attendance batch state
  const [attDraft, setAttDraft] = useState<
    Record<string, { status: 'PRESENT' | 'HALF_DAY' | 'ABSENT' | 'LEAVE'; overtimeHours: number; pieceCount: number }>
  >({});

  async function load() {
    try {
      const [empRes, kpiRes, runRes] = await Promise.all([
        apiRequest<{ employees: EmployeeRow[]; availableUsers: UserOption[] }>(
          `/businesses/${businessId}/workforce/employees`,
        ),
        apiRequest<ModeratorKpiRow[]>(
          `/businesses/${businessId}/workforce/moderator-kpis`,
        ),
        apiRequest<PayrollRunRow[]>(`/businesses/${businessId}/workforce/payroll`),
      ]);
      setEmployees(empRes.employees);
      setUsers(empRes.availableUsers);
      setKpis(kpiRes);
      setRuns(runRes);
      if (!advEmpId && empRes.employees[0]) setAdvEmpId(empRes.employees[0].id);

      setAttDraft((prev) => {
        const next = { ...prev };
        for (const emp of empRes.employees) {
          if (!next[emp.id]) {
            next[emp.id] = { status: 'PRESENT', overtimeHours: 0, pieceCount: 0 };
          }
        }
        return next;
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load workforce data');
    }
  }

  useEffect(() => {
    load();
  }, [businessId]);

  async function handleCreateEmployee(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/workforce/employees`, {
        method: 'POST',
        body: {
          fullName,
          phone: phone || undefined,
          designation,
          department,
          payModel,
          baseSalaryBdt: payModel === 'MONTHLY' || payModel === 'BASE_PLUS_COMMISSION' ? Number(baseSalaryBdt) : 0,
          dailyRateBdt: payModel === 'DAILY_WAGE' ? Number(dailyRateBdt) : 0,
          pieceRateBdt: payModel === 'PIECE_RATE' ? Number(pieceRateBdt) : 0,
          commissionPerDeliveredBdt: payModel === 'BASE_PLUS_COMMISSION' ? Number(commPerOrderBdt) : 0,
          linkedUserId: linkedUserId || undefined,
        },
      });
      toast.success('Employee added');
      setFullName('');
      setPhone('');
      setDesignation('');
      setLinkedUserId('');
      setEmpDrawerOpen(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create employee');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateAdvance(e: React.FormEvent) {
    e.preventDefault();
    if (!advEmpId) return;
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/workforce/advances`, {
        method: 'POST',
        body: {
          employeeId: advEmpId,
          amountBdt: Number(advAmountBdt),
          paymentAccountCode: advAcct,
          note: advNote || undefined,
        },
      });
      toast.success('Salary advance posted (Dr 2100 / Cr Cash/Bank)');
      setAdvNote('');
      setAdvDrawerOpen(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Advance failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveAttendance(e: React.FormEvent) {
    e.preventDefault();
    const entries = employees
      .filter((emp) => emp.isActive)
      .map((emp) => ({
        employeeId: emp.id,
        status: attDraft[emp.id]?.status || 'PRESENT',
        overtimeHours: Number(attDraft[emp.id]?.overtimeHours || 0),
        pieceCount: Number(attDraft[emp.id]?.pieceCount || 0),
      }));
    if (entries.length === 0) return toast.error('Add active employees first');
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/workforce/attendance`, {
        method: 'POST',
        body: { workDate, entries },
      });
      toast.success(`Saved attendance & piece counts for ${workDate}`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Attendance save failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGeneratePayroll() {
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/workforce/payroll`, {
        method: 'POST',
        body: { periodMonth },
      });
      toast.success(`Salary sheet generated for ${periodMonth}`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to generate payroll');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApprovePayroll(runId: string) {
    try {
      await apiRequest(`/businesses/${businessId}/workforce/payroll/${runId}/approve`, {
        method: 'POST',
      });
      toast.success('Payroll approved & accrued (Dr 6200 Salaries / Cr 2100 Payable)');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Approval failed');
    }
  }

  async function handlePayPayroll(runId: string) {
    try {
      await apiRequest(`/businesses/${businessId}/workforce/payroll/${runId}/pay`, {
        method: 'POST',
        body: { paymentAccountCode: '1010' },
      });
      toast.success('Payroll disbursed via Bank (Dr 2100 Payable / Cr 1010 Bank)');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Disbursement failed');
    }
  }

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-6">
        <PageHeader
          title="Unified Workforce, Factory Labour & Moderator KPIs"
          subtitle="Monthly · Daily Wage · Piece-Rate (linked to Production) · Delivered-Order Moderator Commissions"
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  exportToCsv(
                    'workforce-staff.csv',
                    ['Code', 'Full Name', 'Department', 'Designation', 'Pay Model', 'Base Salary (BDT)', 'Open Advance (BDT)'],
                    employees.map((e) => [
                      e.employeeCode,
                      e.fullName,
                      e.department,
                      e.designation,
                      e.payModel,
                      poishaToBdt(e.baseSalaryPoisha),
                      poishaToBdt(e.openAdvancePoisha),
                    ]),
                  )
                }
              >
                <Download className="h-3.5 w-3.5" />
                <span>CSV</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setAdvDrawerOpen(true)}
              >
                <Wallet className="h-3.5 w-3.5" />
                <span>Issue Advance</span>
              </Button>
              <Button
                type="button"
                variant="brand"
                size="sm"
                onClick={() => setEmpDrawerOpen(true)}
              >
                <UserCheck className="h-3.5 w-3.5" />
                <span>Add Employee</span>
              </Button>
              <Tabs
                value={tab}
                onValueChange={(v) => setTab(v as 'PAYROLL' | 'KPIS' | 'ATTENDANCE' | 'STAFF')}
              >
                <TabsList>
                  <TabsTrigger value="PAYROLL">Salary Sheets</TabsTrigger>
                  <TabsTrigger value="KPIS">Moderator KPIs</TabsTrigger>
                  <TabsTrigger value="ATTENDANCE">Daily Attendance</TabsTrigger>
                  <TabsTrigger value="STAFF">Staff &amp; Advances ({employees.length})</TabsTrigger>
                </TabsList>
              </Tabs>
            </>
          }
        />

        {/* TAB 1: PAYROLL SHEETS */}
        {tab === 'PAYROLL' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 shadow-xs">
              <div className="flex items-center gap-2.5 text-sm">
                <span className="font-bold text-foreground">Payroll Month:</span>
                <Input
                  type="month"
                  value={periodMonth}
                  onChange={(e) => setPeriodMonth(e.target.value)}
                  className="h-9 w-44 font-mono"
                />
              </div>
              <Button
                type="button"
                variant="brand"
                disabled={submitting}
                onClick={handleGeneratePayroll}
              >
                Generate / Refresh Monthly Salary Sheet
              </Button>
            </div>

            {runs.length === 0 ? (
              <div className="rounded-xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">
                No payroll sheets yet. Add employees in the Staff tab and click Generate Monthly Salary Sheet.
              </div>
            ) : (
              runs.map((run) => (
                <div
                  key={run.id}
                  className="rounded-xl border border-border bg-card p-5 shadow-xs"
                >
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-mono text-base font-extrabold text-foreground">
                          Salary Sheet — {run.periodMonth}
                        </h3>
                        <StatusBadge status={run.status} />
                      </div>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Gross: <strong className="text-foreground">{formatBdt(run.totalGrossPoisha)}</strong> · Advances Deducted:{' '}
                        <strong className="text-rose-600 dark:text-rose-400">
                          −{formatBdt(run.totalAdvancesDeductedPoisha)}
                        </strong>{' '}
                        · Net Payable:{' '}
                        <strong className="text-teal-700 dark:text-teal-400">
                          {formatBdt(run.totalNetPayablePoisha)}
                        </strong>
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {run.status === 'DRAFT' && (
                        <Button
                          type="button"
                          onClick={() => handleApprovePayroll(run.id)}
                        >
                          <CheckCircle2 className="h-4 w-4" /> Approve &amp; Accrue Ledger
                        </Button>
                      )}
                      {run.status === 'APPROVED' && (
                        <Button
                          type="button"
                          variant="brand"
                          onClick={() => handlePayPayroll(run.id)}
                        >
                          <CreditCard className="h-4 w-4" /> Disburse Net Salary
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                        <tr>
                          <th className="py-2.5 pr-3">Employee</th>
                          <th className="py-2.5 pr-3">Pay Model</th>
                          <th className="py-2.5 pr-3 text-right">Days / Pcs / Deliv</th>
                          <th className="py-2.5 pr-3 text-right">Base + OT</th>
                          <th className="py-2.5 pr-3 text-right">Piece / Comm</th>
                          <th className="py-2.5 pr-3 text-right">Advance Ded.</th>
                          <th className="py-2.5 text-right">Net Payable</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/70">
                        {run.items.map((item) => (
                          <tr key={item.id}>
                            <td className="py-3 pr-3">
                              <p className="font-bold text-foreground">{item.employee.fullName}</p>
                              <p className="text-sm text-muted-foreground">
                                {item.employee.employeeCode} · {item.employee.designation}
                              </p>
                            </td>
                            <td className="py-3 pr-3 font-mono text-sm text-muted-foreground">
                              {item.employee.payModel}
                            </td>
                            <td className="py-3 pr-3 text-right font-mono text-muted-foreground">
                              {item.daysPresent}d · {item.pieceCount}pc · {item.deliveredOrdersCount}ord
                            </td>
                            <td className="py-3 pr-3 text-right font-mono">
                              {formatBdt(BigInt(item.basePayPoisha) + BigInt(item.overtimePayPoisha))}
                            </td>
                            <td className="py-3 pr-3 text-right font-mono text-teal-700 dark:text-teal-400">
                              {formatBdt(
                                BigInt(item.piecePayPoisha) + BigInt(item.commissionPayPoisha),
                              )}
                            </td>
                            <td className="py-3 pr-3 text-right font-mono text-rose-600 dark:text-rose-400">
                              −{formatBdt(item.advanceDeductionPoisha)}
                            </td>
                            <td className="py-3 text-right font-mono font-extrabold text-foreground">
                              {formatBdt(item.netPayPoisha)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 2: MODERATOR KPIs */}
        {tab === 'KPIS' && (
          <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <div className="mb-4 flex items-center gap-2">
              <Award className="h-5 w-5 text-teal-600" />
              <h3 className="text-base font-bold text-foreground">
                Sales Moderator Scorecard (Delivered-Order Commissions Prevent Fake Confirmations)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="py-2.5 pr-3">Moderator</th>
                    <th className="py-2.5 pr-3 text-right">Assigned</th>
                    <th className="py-2.5 pr-3 text-right">Confirm %</th>
                    <th className="py-2.5 pr-3 text-right">Delivered %</th>
                    <th className="py-2.5 pr-3 text-right">Delivered Rev</th>
                    <th className="py-2.5 pr-3 text-right">Commission</th>
                    <th className="py-2.5 text-right">Net Contribution</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {kpis.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-muted-foreground">
                        No online order activity tracked yet.
                      </td>
                    </tr>
                  ) : (
                    kpis.map((k) => (
                      <tr key={k.userId}>
                        <td className="py-3 pr-3 font-bold text-foreground">{k.name}</td>
                        <td className="py-3 pr-3 text-right font-mono">{k.assignedOrders}</td>
                        <td className="py-3 pr-3 text-right font-mono">
                          {k.confirmationRatePct.toFixed(1)}% ({k.confirmedOrders})
                        </td>
                        <td className="py-3 pr-3 text-right font-mono font-bold text-teal-700 dark:text-teal-400">
                          {k.deliverySuccessPct.toFixed(1)}% ({k.deliveredOrders})
                        </td>
                        <td className="py-3 pr-3 text-right font-mono">
                          {formatBdt(k.deliveredRevenuePoisha)}
                        </td>
                        <td className="py-3 pr-3 text-right font-mono text-amber-700 dark:text-amber-400">
                          {formatBdt(k.estimatedCommissionPoisha)}
                        </td>
                        <td className="py-3 text-right font-mono font-extrabold text-foreground">
                          {formatBdt(k.netContributionPoisha)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: DAILY ATTENDANCE */}
        {tab === 'ATTENDANCE' && (
          <form
            onSubmit={handleSaveAttendance}
            className="rounded-xl border border-border bg-card p-5 shadow-xs"
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <CalendarCheck className="h-5 w-5 text-teal-600" />
                <h3 className="text-base font-bold text-foreground">
                  Daily Attendance, Overtime &amp; Piece-Rate Sheet
                </h3>
              </div>
              <div className="flex items-center gap-2 text-sm">
                <Input
                  type="date"
                  value={workDate}
                  onChange={(e) => setWorkDate(e.target.value)}
                  className="h-9 w-44 font-mono"
                />
                <Button type="submit" variant="brand" disabled={submitting}>
                  Save Sheet
                </Button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="py-2.5 pr-3">Employee</th>
                    <th className="py-2.5 pr-3">Status</th>
                    <th className="py-2.5 pr-3">Overtime (hrs)</th>
                    <th className="py-2.5">Pieces Produced</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {employees
                    .filter((e) => e.isActive)
                    .map((emp) => {
                      const d = attDraft[emp.id] || {
                        status: 'PRESENT' as const,
                        overtimeHours: 0,
                        pieceCount: 0,
                      };
                      return (
                        <tr key={emp.id}>
                          <td className="py-3 pr-3">
                            <p className="font-bold text-foreground">{emp.fullName}</p>
                            <p className="text-sm text-muted-foreground">
                              {emp.designation} · {emp.payModel}
                            </p>
                          </td>
                          <td className="py-3 pr-3">
                            <AppSelect
                              value={d.status}
                              onValueChange={(val) =>
                                setAttDraft((prev) => ({
                                  ...prev,
                                  [emp.id]: {
                                    ...d,
                                    status: val as 'PRESENT' | 'HALF_DAY' | 'ABSENT' | 'LEAVE',
                                  },
                                }))
                              }
                              options={[
                                { value: 'PRESENT', label: 'PRESENT' },
                                { value: 'HALF_DAY', label: 'HALF_DAY' },
                                { value: 'ABSENT', label: 'ABSENT' },
                                { value: 'LEAVE', label: 'LEAVE' },
                              ]}
                              triggerClassName="w-36 h-9"
                            />
                          </td>
                          <td className="py-3 pr-3">
                            <Input
                              type="number"
                              step="0.5"
                              min={0}
                              value={d.overtimeHours}
                              onChange={(e) =>
                                setAttDraft((prev) => ({
                                  ...prev,
                                  [emp.id]: { ...d, overtimeHours: Number(e.target.value) },
                                }))
                              }
                              className="h-9 w-24"
                            />
                          </td>
                          <td className="py-3">
                            <Input
                              type="number"
                              min={0}
                              value={d.pieceCount}
                              onChange={(e) =>
                                setAttDraft((prev) => ({
                                  ...prev,
                                  [emp.id]: { ...d, pieceCount: Number(e.target.value) },
                                }))
                              }
                              className="h-9 w-28"
                            />
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </form>
        )}

        {/* TAB 4: EMPLOYEES & ADVANCES */}
        {tab === 'STAFF' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold text-foreground">Employee Registry</h3>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setAdvDrawerOpen(true)}>
                    Issue Advance
                  </Button>
                  <Button type="button" variant="brand" size="sm" onClick={() => setEmpDrawerOpen(true)}>
                    + Add Employee
                  </Button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="py-2.5 pr-3">Employee</th>
                      <th className="py-2.5 pr-3">Model</th>
                      <th className="py-2.5 pr-3 text-right">Rate</th>
                      <th className="py-2.5 text-right">Open Advance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {employees.map((e) => (
                      <tr key={e.id}>
                        <td className="py-3 pr-3">
                          <p className="font-bold text-foreground">{e.fullName}</p>
                          <p className="text-sm text-muted-foreground">
                            {e.employeeCode} · {e.designation} ({e.department})
                            {e.linkedUser ? ` · Linked: ${e.linkedUser.email}` : ''}
                          </p>
                        </td>
                        <td className="py-3 pr-3 font-mono text-sm">{e.payModel}</td>
                        <td className="py-3 pr-3 text-right font-mono">
                          {e.payModel === 'DAILY_WAGE'
                            ? `${formatBdt(e.dailyRatePoisha)}/d`
                            : e.payModel === 'PIECE_RATE'
                              ? `${formatBdt(e.pieceRatePoisha, { showDecimals: true })}/pc`
                              : formatBdt(e.baseSalaryPoisha)}
                        </td>
                        <td className="py-3 text-right font-mono font-bold text-amber-700 dark:text-amber-400">
                          {formatBdt(e.openAdvancePoisha)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* SlideOver 1: Add Employee */}
      <SlideOver
        open={empDrawerOpen}
        onClose={() => setEmpDrawerOpen(false)}
        title="Add Employee / Worker"
        subtitle="Configure Monthly, Daily Wage, Piece-Rate, or Sales Commission pay model."
        width="md"
      >
        <form onSubmit={handleCreateEmployee} className="space-y-4 text-sm">
          <Input
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Full Name *"
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              required
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
              placeholder="Designation *"
            />
            <Input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Phone"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <AppSelect
              value={department}
              onValueChange={setDepartment}
              options={[
                { value: 'PRODUCTION', label: 'PRODUCTION' },
                { value: 'SALES', label: 'SALES' },
                { value: 'WAREHOUSE', label: 'WAREHOUSE' },
                { value: 'ADMIN', label: 'ADMIN' },
                { value: 'MANAGEMENT', label: 'MANAGEMENT' },
              ]}
            />
            <AppSelect
              value={payModel}
              onValueChange={(val) =>
                setPayModel(val as EmployeeRow['payModel'])
              }
              options={[
                { value: 'MONTHLY', label: 'MONTHLY' },
                { value: 'DAILY_WAGE', label: 'DAILY_WAGE' },
                { value: 'PIECE_RATE', label: 'PIECE_RATE' },
                { value: 'BASE_PLUS_COMMISSION', label: 'BASE_PLUS_COMMISSION' },
              ]}
            />
          </div>

          {(payModel === 'MONTHLY' || payModel === 'BASE_PLUS_COMMISSION') && (
            <div>
              <Label className="mb-1.5 block">Monthly Base Salary (৳)</Label>
              <Input
                type="number"
                min={0}
                value={baseSalaryBdt}
                onChange={(e) => setBaseSalaryBdt(Number(e.target.value))}
              />
            </div>
          )}
          {payModel === 'DAILY_WAGE' && (
            <div>
              <Label className="mb-1.5 block">Daily Wage Rate (৳/day)</Label>
              <Input
                type="number"
                min={0}
                value={dailyRateBdt}
                onChange={(e) => setDailyRateBdt(Number(e.target.value))}
              />
            </div>
          )}
          {payModel === 'PIECE_RATE' && (
            <div>
              <Label className="mb-1.5 block">Piece Rate (৳/unit yielded)</Label>
              <Input
                type="number"
                min={0}
                step="0.5"
                value={pieceRateBdt}
                onChange={(e) => setPieceRateBdt(Number(e.target.value))}
              />
            </div>
          )}
          {payModel === 'BASE_PLUS_COMMISSION' && (
            <div>
              <Label className="mb-1.5 block">Commission per DELIVERED Order (৳)</Label>
              <Input
                type="number"
                min={0}
                value={commPerOrderBdt}
                onChange={(e) => setCommPerOrderBdt(Number(e.target.value))}
              />
            </div>
          )}

          <div>
            <Label className="mb-1.5 block">Link to ERP User (for Sales Moderator KPIs)</Label>
            <AppSelect
              value={linkedUserId}
              onValueChange={setLinkedUserId}
              options={[
                { value: '', label: 'None (Factory / Offline Staff)' },
                ...users.map((u) => ({
                  value: u.id,
                  label: `${u.fullName} (${u.role})`,
                })),
              ]}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEmpDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting}>
              {submitting ? 'Saving...' : 'Save Employee'}
            </Button>
          </div>
        </form>
      </SlideOver>

      {/* SlideOver 2: Issue Salary Advance */}
      <SlideOver
        open={advDrawerOpen}
        onClose={() => setAdvDrawerOpen(false)}
        title="Record Salary Advance"
        subtitle="Posts Dr 2100 Salary Advance / Cr Cash, Bank or MFS — auto-deducted on payroll."
        width="md"
      >
        <form onSubmit={handleCreateAdvance} className="space-y-4 text-sm">
          <div>
            <Label className="mb-1.5 block">Employee *</Label>
            <AppSelect
              value={advEmpId}
              onValueChange={setAdvEmpId}
              options={[
                { value: '', label: 'Select Employee...' },
                ...employees.map((e) => ({
                  value: e.id,
                  label: `${e.fullName} (${e.employeeCode})`,
                })),
              ]}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              required
              type="number"
              min={1}
              value={advAmountBdt}
              onChange={(e) => setAdvAmountBdt(Number(e.target.value))}
              placeholder="Amount (৳)"
            />
            <AppSelect
              value={advAcct}
              onValueChange={setAdvAcct}
              options={[
                { value: '1000', label: '1000 Cash' },
                { value: '1010', label: '1010 Bank' },
                { value: '1020', label: '1020 MFS' },
              ]}
            />
          </div>
          <Input
            value={advNote}
            onChange={(e) => setAdvNote(e.target.value)}
            placeholder="Reason / note..."
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setAdvDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting}>
              {submitting ? 'Disbursing...' : 'Disburse Advance'}
            </Button>
          </div>
        </form>
      </SlideOver>
    </AppShell>
  );
}
