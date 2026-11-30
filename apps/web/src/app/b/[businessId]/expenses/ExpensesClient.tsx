'use client';

import React, { useEffect, useState } from 'react';
import { Receipt } from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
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
  const [expenseDate, setExpenseDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [category, setCategory] = useState('RENT_UTILITIES');
  const [title, setTitle] = useState('');
  const [amountBdt, setAmountBdt] = useState(0);
  const [paymentAccountCode, setPaymentAccountCode] = useState('1000');
  const [vendorName, setVendorName] = useState('');

  async function load() {
    try {
      const res = await apiRequest<{ items: ExpenseRow[]; totalPoisha: string }>(
        `/businesses/${businessId}/expenses`,
      );
      setItems(res.items);
      setTotalPoisha(res.totalPoisha);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load expenses');
    }
  }

  useEffect(() => {
    load();
  }, [businessId]);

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
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save expense');
    }
  }

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="grid gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleAdd}
          className="h-fit rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-4"
        >
          <div className="mb-4 flex items-center gap-2">
            <Receipt className="h-4 w-4 text-teal-600" />
            <h2 className="text-sm font-bold text-slate-900">
              Record Business Expense
            </h2>
          </div>

          <div className="space-y-3 text-xs">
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
              <option value="RENT_UTILITIES">Building Rent & Utilities (6100)</option>
              <option value="PAYROLL">Staff Salaries & Wages (6200)</option>
              <option value="COMMUNICATION">Call Center & SMS (6300)</option>
              <option value="TECHNOLOGY">Software, Hosting & Internet (6400)</option>
              <option value="MAINTENANCE">Machine Repair & Servicing (6500)</option>
              <option value="LOGISTICS">Packaging / Extra Logistics (5100)</option>
              <option value="DAMAGES_LOSS">Damages & Wastage Loss (5200)</option>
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
            <button
              type="submit"
              className="w-full rounded-lg bg-slate-900 py-2.5 font-semibold text-white hover:bg-slate-800"
            >
              Record Expense & Auto-Post
            </button>
          </div>
        </form>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-8">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">
              Business Expenses Ledger
            </h2>
            <span className="rounded-full bg-rose-50 px-3 py-1 font-mono text-xs font-bold text-rose-700">
              Total Logged: {formatBdt(totalPoisha)}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Title / Vendor</th>
                  <th className="py-2 pr-3">Category (CoA)</th>
                  <th className="py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((ex) => (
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
                    <td className="py-2.5 text-right font-mono font-bold text-rose-700">
                      {formatBdt(ex.amountPoisha)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
