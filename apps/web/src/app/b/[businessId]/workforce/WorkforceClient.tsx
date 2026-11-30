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
import { PageHeader, exportToCsv } from '@/components/ui';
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
              <button
                type="button"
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
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
              <div className="flex flex-wrap gap-1.5 rounded-lg border border-slate-200 bg-white p-1">
                {(
                  [
                    ['PAYROLL', 'Salary Sheets'],
                    ['KPIS', 'Moderator KPIs'],
                    ['ATTENDANCE', 'Daily Attendance'],
                    ['STAFF', `Staff & Advances (${employees.length})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTab(key)}
                    className={`rounded-md px-3 py-1.5 text-xs font-bold transition ${
                      tab === key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </>
          }
        />

        {/* TAB 1: PAYROLL SHEETS */}
        {tab === 'PAYROLL' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-bold text-slate-700">Payroll Month:</span>
                <input
                  type="month"
                  value={periodMonth}
                  onChange={(e) => setPeriodMonth(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 font-mono"
                />
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={handleGeneratePayroll}
                className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-700"
              >
                Generate / Refresh Monthly Salary Sheet
              </button>
            </div>

            {runs.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-400">
                No payroll sheets yet. Add employees in the Staff tab and click Generate Monthly Salary Sheet.
              </div>
            ) : (
              runs.map((run) => (
                <div
                  key={run.id}
                  className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
                >
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-mono text-base font-extrabold text-slate-900">
                          Salary Sheet — {run.periodMonth}
                        </h3>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            run.status === 'PAID'
                              ? 'bg-emerald-100 text-emerald-800'
                              : run.status === 'APPROVED'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {run.status}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        Gross: <strong>{formatBdt(run.totalGrossPoisha)}</strong> · Advances Deducted:{' '}
                        <strong className="text-rose-600">
                          −{formatBdt(run.totalAdvancesDeductedPoisha)}
                        </strong>{' '}
                        · Net Payable:{' '}
                        <strong className="text-teal-700">
                          {formatBdt(run.totalNetPayablePoisha)}
                        </strong>
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {run.status === 'DRAFT' && (
                        <button
                          type="button"
                          onClick={() => handleApprovePayroll(run.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Approve & Accrue Ledger
                        </button>
                      )}
                      {run.status === 'APPROVED' && (
                        <button
                          type="button"
                          onClick={() => handlePayPayroll(run.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-teal-700"
                        >
                          <CreditCard className="h-3.5 w-3.5" /> Disburse Net Salary
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 pr-3">Employee</th>
                          <th className="py-2 pr-3">Pay Model</th>
                          <th className="py-2 pr-3 text-right">Days / Pcs / Deliv</th>
                          <th className="py-2 pr-3 text-right">Base + OT</th>
                          <th className="py-2 pr-3 text-right">Piece / Comm</th>
                          <th className="py-2 pr-3 text-right">Advance Ded.</th>
                          <th className="py-2 text-right">Net Payable</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {run.items.map((item) => (
                          <tr key={item.id}>
                            <td className="py-2 pr-3">
                              <p className="font-bold text-slate-900">{item.employee.fullName}</p>
                              <p className="text-[11px] text-slate-500">
                                {item.employee.employeeCode} · {item.employee.designation}
                              </p>
                            </td>
                            <td className="py-2 pr-3 font-mono text-[11px] text-slate-600">
                              {item.employee.payModel}
                            </td>
                            <td className="py-2 pr-3 text-right font-mono text-slate-600">
                              {item.daysPresent}d · {item.pieceCount}pc · {item.deliveredOrdersCount}ord
                            </td>
                            <td className="py-2 pr-3 text-right font-mono">
                              {formatBdt(BigInt(item.basePayPoisha) + BigInt(item.overtimePayPoisha))}
                            </td>
                            <td className="py-2 pr-3 text-right font-mono text-teal-700">
                              {formatBdt(
                                BigInt(item.piecePayPoisha) + BigInt(item.commissionPayPoisha),
                              )}
                            </td>
                            <td className="py-2 pr-3 text-right font-mono text-rose-600">
                              −{formatBdt(item.advanceDeductionPoisha)}
                            </td>
                            <td className="py-2 text-right font-mono font-extrabold text-slate-900">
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
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="mb-4 flex items-center gap-2">
              <Award className="h-4 w-4 text-teal-600" />
              <h3 className="text-sm font-bold text-slate-900">
                Sales Moderator Scorecard (Delivered-Order Commissions Prevent Fake Confirmations)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Moderator</th>
                    <th className="py-2 pr-3 text-right">Assigned</th>
                    <th className="py-2 pr-3 text-right">Confirm %</th>
                    <th className="py-2 pr-3 text-right">Delivered %</th>
                    <th className="py-2 pr-3 text-right">Delivered Rev</th>
                    <th className="py-2 pr-3 text-right">Commission</th>
                    <th className="py-2 text-right">Net Contribution</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {kpis.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        No online order activity tracked yet.
                      </td>
                    </tr>
                  ) : (
                    kpis.map((k) => (
                      <tr key={k.userId}>
                        <td className="py-2.5 pr-3 font-bold text-slate-900">{k.name}</td>
                        <td className="py-2.5 pr-3 text-right font-mono">{k.assignedOrders}</td>
                        <td className="py-2.5 pr-3 text-right font-mono">
                          {k.confirmationRatePct.toFixed(1)}% ({k.confirmedOrders})
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono font-bold text-teal-700">
                          {k.deliverySuccessPct.toFixed(1)}% ({k.deliveredOrders})
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono">
                          {formatBdt(k.deliveredRevenuePoisha)}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono text-amber-700">
                          {formatBdt(k.estimatedCommissionPoisha)}
                        </td>
                        <td className="py-2.5 text-right font-mono font-extrabold text-slate-900">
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
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <CalendarCheck className="h-4 w-4 text-teal-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Daily Attendance, Overtime & Piece-Rate Sheet
                </h3>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <input
                  type="date"
                  value={workDate}
                  onChange={(e) => setWorkDate(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 font-mono"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-teal-600 px-4 py-1.5 font-bold text-white hover:bg-teal-700"
                >
                  Save Sheet
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Employee</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Overtime (hrs)</th>
                    <th className="py-2">Pieces Produced</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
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
                          <td className="py-2 pr-3">
                            <p className="font-bold text-slate-900">{emp.fullName}</p>
                            <p className="text-[11px] text-slate-500">
                              {emp.designation} · {emp.payModel}
                            </p>
                          </td>
                          <td className="py-2 pr-3">
                            <select
                              value={d.status}
                              onChange={(e) =>
                                setAttDraft((prev) => ({
                                  ...prev,
                                  [emp.id]: {
                                    ...d,
                                    status: e.target.value as 'PRESENT' | 'HALF_DAY' | 'ABSENT' | 'LEAVE',
                                  },
                                }))
                              }
                              className="rounded border border-slate-300 px-2 py-1"
                            >
                              <option value="PRESENT">PRESENT</option>
                              <option value="HALF_DAY">HALF_DAY</option>
                              <option value="ABSENT">ABSENT</option>
                              <option value="LEAVE">LEAVE</option>
                            </select>
                          </td>
                          <td className="py-2 pr-3">
                            <input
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
                              className="w-20 rounded border border-slate-300 px-2 py-1"
                            />
                          </td>
                          <td className="py-2">
                            <input
                              type="number"
                              min={0}
                              value={d.pieceCount}
                              onChange={(e) =>
                                setAttDraft((prev) => ({
                                  ...prev,
                                  [emp.id]: { ...d, pieceCount: Number(e.target.value) },
                                }))
                              }
                              className="w-24 rounded border border-slate-300 px-2 py-1"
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
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-5">
              <form
                onSubmit={handleCreateEmployee}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div className="mb-3 flex items-center gap-2">
                  <UserCheck className="h-4 w-4 text-teal-600" />
                  <h3 className="text-sm font-bold text-slate-900">Add Employee / Worker</h3>
                </div>
                <div className="space-y-3 text-xs">
                  <input
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Full Name *"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      value={designation}
                      onChange={(e) => setDesignation(e.target.value)}
                      placeholder="Designation *"
                      className="rounded-lg border border-slate-300 px-3 py-2"
                    />
                    <input
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="Phone"
                      className="rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={department}
                      onChange={(e) => setDepartment(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-2"
                    >
                      <option value="PRODUCTION">PRODUCTION</option>
                      <option value="SALES">SALES</option>
                      <option value="WAREHOUSE">WAREHOUSE</option>
                      <option value="ADMIN">ADMIN</option>
                      <option value="MANAGEMENT">MANAGEMENT</option>
                    </select>
                    <select
                      value={payModel}
                      onChange={(e) =>
                        setPayModel(e.target.value as EmployeeRow['payModel'])
                      }
                      className="rounded-lg border border-slate-300 px-3 py-2"
                    >
                      <option value="MONTHLY">MONTHLY</option>
                      <option value="DAILY_WAGE">DAILY_WAGE</option>
                      <option value="PIECE_RATE">PIECE_RATE</option>
                      <option value="BASE_PLUS_COMMISSION">BASE_PLUS_COMMISSION</option>
                    </select>
                  </div>

                  {(payModel === 'MONTHLY' || payModel === 'BASE_PLUS_COMMISSION') && (
                    <label className="block">
                      <span className="mb-1 block font-semibold">Monthly Base Salary (৳)</span>
                      <input
                        type="number"
                        min={0}
                        value={baseSalaryBdt}
                        onChange={(e) => setBaseSalaryBdt(Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2"
                      />
                    </label>
                  )}
                  {payModel === 'DAILY_WAGE' && (
                    <label className="block">
                      <span className="mb-1 block font-semibold">Daily Wage Rate (৳/day)</span>
                      <input
                        type="number"
                        min={0}
                        value={dailyRateBdt}
                        onChange={(e) => setDailyRateBdt(Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2"
                      />
                    </label>
                  )}
                  {payModel === 'PIECE_RATE' && (
                    <label className="block">
                      <span className="mb-1 block font-semibold">Piece Rate (৳/unit yielded)</span>
                      <input
                        type="number"
                        min={0}
                        step="0.5"
                        value={pieceRateBdt}
                        onChange={(e) => setPieceRateBdt(Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2"
                      />
                    </label>
                  )}
                  {payModel === 'BASE_PLUS_COMMISSION' && (
                    <label className="block">
                      <span className="mb-1 block font-semibold">
                        Commission per DELIVERED Order (৳)
                      </span>
                      <input
                        type="number"
                        min={0}
                        value={commPerOrderBdt}
                        onChange={(e) => setCommPerOrderBdt(Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2"
                      />
                    </label>
                  )}

                  <label className="block">
                    <span className="mb-1 block font-semibold">
                      Link to ERP User (for Sales Moderator KPIs)
                    </span>
                    <select
                      value={linkedUserId}
                      onChange={(e) => setLinkedUserId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2"
                    >
                      <option value="">None (Factory / Offline Staff)</option>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.fullName} ({u.role})
                        </option>
                      ))}
                    </select>
                  </label>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-lg bg-slate-900 py-2.5 font-bold text-white hover:bg-slate-800"
                  >
                    Save Employee
                  </button>
                </div>
              </form>

              <form
                onSubmit={handleCreateAdvance}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div className="mb-3 flex items-center gap-2">
                  <Wallet className="h-4 w-4 text-amber-600" />
                  <h3 className="text-sm font-bold text-slate-900">Record Salary Advance</h3>
                </div>
                <div className="space-y-3 text-xs">
                  <select
                    required
                    value={advEmpId}
                    onChange={(e) => setAdvEmpId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  >
                    <option value="">Select Employee...</option>
                    {employees.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.fullName} ({e.employeeCode})
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      type="number"
                      min={1}
                      value={advAmountBdt}
                      onChange={(e) => setAdvAmountBdt(Number(e.target.value))}
                      placeholder="Amount (৳)"
                      className="rounded-lg border border-slate-300 px-3 py-2"
                    />
                    <select
                      value={advAcct}
                      onChange={(e) => setAdvAcct(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-2"
                    >
                      <option value="1000">1000 Cash</option>
                      <option value="1010">1010 Bank</option>
                      <option value="1020">1020 MFS</option>
                    </select>
                  </div>
                  <input
                    value={advNote}
                    onChange={(e) => setAdvNote(e.target.value)}
                    placeholder="Reason / note..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-lg bg-amber-600 py-2 font-bold text-white hover:bg-amber-700"
                  >
                    Disburse Advance
                  </button>
                </div>
              </form>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
              <h3 className="mb-3 text-sm font-bold text-slate-900">Employee Registry</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Employee</th>
                      <th className="py-2 pr-3">Model</th>
                      <th className="py-2 pr-3 text-right">Rate</th>
                      <th className="py-2 text-right">Open Advance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {employees.map((e) => (
                      <tr key={e.id}>
                        <td className="py-2.5 pr-3">
                          <p className="font-bold text-slate-900">{e.fullName}</p>
                          <p className="text-[11px] text-slate-500">
                            {e.employeeCode} · {e.designation} ({e.department})
                            {e.linkedUser ? ` · Linked: ${e.linkedUser.email}` : ''}
                          </p>
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[11px]">{e.payModel}</td>
                        <td className="py-2.5 pr-3 text-right font-mono">
                          {e.payModel === 'DAILY_WAGE'
                            ? `${formatBdt(e.dailyRatePoisha)}/d`
                            : e.payModel === 'PIECE_RATE'
                              ? `${formatBdt(e.pieceRatePoisha, { showDecimals: true })}/pc`
                              : formatBdt(e.baseSalaryPoisha)}
                        </td>
                        <td className="py-2.5 text-right font-mono font-bold text-amber-700">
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
    </AppShell>
  );
}
