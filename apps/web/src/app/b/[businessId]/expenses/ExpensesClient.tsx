'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Download, PlusCircle, Receipt, Search, Trash2 } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import { formatBdt, poishaToBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import {
  ConfirmDialog,
  KpiCard,
  PageHeader,
  SlideOver,
  exportToCsv,
} from '@/components/ui';
import { apiRequest } from '@/lib/api';

interface ExpenseRow {
  id: string;
  expenseDate: string;
  category: string;
  accountCode: string;
  paymentAccountCode: string;
  amountPoisha: string;
  title: string;
  vendorName?: string | null;
}

export function ExpensesClient({ businessId }: { businessId: string }) {
  const [items, setItems] = useState<ExpenseRow[]>([]);
  const [totalPoisha, setTotalPoisha] = useState('0');
  const [byCategory, setByCategory] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('ALL');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ExpenseRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState('RENT_UTILITIES');
  const [title, setTitle] = useState('');
  const [amountBdt, setAmountBdt] = useState(0);
  const [paymentAccountCode, setPaymentAccountCode] = useState('1000');
  const [vendorName, setVendorName] = useState('');

  async function load() {
    try {
      const res = await apiRequest<{
        items: ExpenseRow[];
        totalPoisha: string;
        byCategory: Record<string, string>;
      }>(`/businesses/${businessId}/expenses`);
      setItems(res.items);
      setTotalPoisha(res.totalPoisha);
      setByCategory(res.byCategory || {});
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load expenses');
    }
  }

  useEffect(() => {
    load();
  }, [businessId]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((ex) => {
      if (catFilter !== 'ALL' && ex.category !== catFilter) return false;
      if (q) {
        return (
          ex.title.toLowerCase().includes(q) ||
          (ex.vendorName || '').toLowerCase().includes(q) ||
          ex.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [items, catFilter, search]);

  const chartData = useMemo(
    () =>
      Object.entries(byCategory).map(([cat, amt]) => ({
        category: cat.replace(/_/g, ' '),
        amount: Math.round(poishaToBdt(amt)),
      })),
    [byCategory],
  );

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest(`/businesses/${businessId}/expenses`, {
        method: 'POST',
        body: {
          expenseDate,
          category,
          title,
          amountBdt: Number(amountBdt),
          paymentAccountCode,
          vendorName: vendorName || undefined,
        },
      });
      toast.success('Expense recorded & auto-posted to Double-Entry Ledger');
      setTitle('');
      setAmountBdt(0);
      setVendorName('');
      setDrawerOpen(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save expense');
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/businesses/${businessId}/expenses/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      toast.success('Expense deleted & balanced journal reversal posted');
      setDeleteTarget(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-6">
        <PageHeader
          title="Operating Expenses & Rent Ledger"
          subtitle="Track building rent, utilities, call center, internet, packaging & repairs with auto CoA double-entry"
          actions={
            <>
              <button
                type="button"
                onClick={() =>
                  exportToCsv(
                    'business-expenses.csv',
                    ['Date', 'Title', 'Vendor', 'Category', 'Account Code', 'Amount (BDT)'],
                    filteredItems.map((ex) => [
                      new Date(ex.expenseDate).toLocaleDateString(),
                      ex.title,
                      ex.vendorName || '',
                      ex.category,
                      ex.accountCode,
                      poishaToBdt(ex.amountPoisha),
                    ]),
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <PlusCircle className="h-4 w-4" /> Record Expense
              </button>
            </>
          }
        />

        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard
            label="Total Operating Expenses"
            value={formatBdt(totalPoisha)}
            icon={Receipt}
            tone="rose"
            sub={`${items.length} ledger voucher(s)`}
          />
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:col-span-2">
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
              Expense Breakdown by Category (BDT)
            </h3>
            {chartData.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">No expenses logged yet.</p>
            ) : (
              <div className="h-40 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="category" tick={{ fontSize: 10, fill: '#64748b' }} />
                    <YAxis tick={{ fontSize: 10, fill: '#64748b' }} />
                    <Tooltip formatter={(v: unknown) => `৳${Number(v || 0).toLocaleString('en-IN')}`} />
                    <Bar dataKey="amount" name="Spend (৳)" fill="#e11d48" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title or vendor..."
                className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs"
              />
            </div>
            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium"
            >
              <option value="ALL">All Categories</option>
              <option value="RENT_UTILITIES">Rent &amp; Utilities</option>
              <option value="PAYROLL">Payroll</option>
              <option value="COMMUNICATION">Communication</option>
              <option value="TECHNOLOGY">Technology</option>
              <option value="MAINTENANCE">Maintenance</option>
              <option value="LOGISTICS">Logistics</option>
              <option value="DAMAGES_LOSS">Damages</option>
              <option value="OTHER">Other</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Title / Vendor</th>
                  <th className="py-2 pr-3">Category (CoA)</th>
                  <th className="py-2 pr-3 text-right">Amount</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.map((ex) => (
                  <tr key={ex.id}>
                    <td className="py-2.5 pr-3 font-mono">
                      {new Date(ex.expenseDate).toLocaleDateString()}
                    </td>
                    <td className="py-2.5 pr-3">
                      <p className="font-bold text-slate-900">{ex.title}</p>
                      {ex.vendorName && (
                        <p className="text-[11px] text-slate-500">{ex.vendorName}</p>
                      )}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold">
                        {ex.category} ({ex.accountCode})
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-bold text-rose-700">
                      {formatBdt(ex.amountPoisha)}
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(ex)}
                        className="rounded p-1 text-rose-500 hover:bg-rose-50"
                        title="Delete & Reverse Journal"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Record Expense SlideOver */}
      <SlideOver
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Record Business Expense"
        subtitle="Automatically debits expense CoA account and credits Cash/Bank/MFS"
      >
        <form onSubmit={handleAdd} className="space-y-3 text-xs">
          <input
            type="date"
            required
            value={expenseDate}
            onChange={(e) => setExpenseDate(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-semibold"
          >
            <option value="RENT_UTILITIES">Building Rent &amp; Utilities (6100)</option>
            <option value="PAYROLL">Staff Salaries &amp; Wages (6200)</option>
            <option value="COMMUNICATION">Call Center &amp; SMS (6300)</option>
            <option value="TECHNOLOGY">Software, Hosting &amp; Internet (6400)</option>
            <option value="MAINTENANCE">Machine Repair &amp; Servicing (6500)</option>
            <option value="LOGISTICS">Packaging / Extra Logistics (5100)</option>
            <option value="DAMAGES_LOSS">Damages &amp; Wastage Loss (5200)</option>
            <option value="OTHER">Miscellaneous Expense (6900)</option>
          </select>
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Description (e.g., November Building Rent) *"
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          />
          <input
            type="number"
            min={1}
            step="0.01"
            required
            value={amountBdt}
            onChange={(e) => setAmountBdt(Number(e.target.value))}
            placeholder="Amount (BDT ৳) *"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
          />
          <select
            value={paymentAccountCode}
            onChange={(e) => setPaymentAccountCode(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          >
            <option value="1000">1000 — Cash in Hand</option>
            <option value="1010">1010 — Bank Accounts</option>
            <option value="1020">1020 — bKash / Nagad MFS</option>
          </select>
          <input
            value={vendorName}
            onChange={(e) => setVendorName(e.target.value)}
            placeholder="Landlord / Vendor (optional)"
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-5 py-2 font-semibold text-white hover:bg-slate-800"
            >
              Record Expense &amp; Post
            </button>
          </div>
        </form>
      </SlideOver>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete Expense & Post Reversal?"
        description={
          deleteTarget
            ? `Deleting "${deleteTarget.title}" (${formatBdt(deleteTarget.amountPoisha)}) posts a balanced reversing journal entry in Accounting.`
            : ''
        }
        confirmLabel="Delete & Reverse"
      />
    </AppShell>
  );
}
