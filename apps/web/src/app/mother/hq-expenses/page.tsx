'use client';

import React, { useEffect, useState } from 'react';
import { Receipt } from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import { apiRequest } from '@/lib/api';

interface HqExpenseRow {
  id: string;
  expenseDate: string;
  category: string;
  title: string;
  vendorName?: string | null;
  amountPoisha: string;
  paymentMethod: string;
  referenceNo?: string | null;
  createdBy?: { fullName: string } | null;
}

export default function MotherHqExpensesPage() {
  const [items, setItems] = useState<HqExpenseRow[]>([]);
  const [totalPoisha, setTotalPoisha] = useState('0');
  const [category, setCategory] = useState('ERP_HOSTING');
  const [title, setTitle] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [amountBdt, setAmountBdt] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('BANK');
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().slice(0, 10));
  const [submitting, setSubmitting] = useState(false);

  async function load() {
    try {
      const res = await apiRequest<{ items: HqExpenseRow[]; totalPoisha: string }>(
        '/mother/hq-expenses',
      );
      setItems(res.items);
      setTotalPoisha(res.totalPoisha);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load HQ expenses');
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest('/mother/hq-expenses', {
        method: 'POST',
        body: {
          category,
          title,
          vendorName: vendorName || undefined,
          amountBdt: Number(amountBdt),
          paymentMethod,
          expenseDate,
        },
      });
      toast.success('Mother HQ group expense recorded');
      setTitle('');
      setVendorName('');
      setAmountBdt('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to record HQ expense');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">
              Mother HQ Group Expense Ledger
            </h2>
            <p className="text-xs text-slate-500">
              Track group-level bills (ERP VPS hosting, domains, corporate legal/audit, head-office overhead) deducted cleanly in the Mother Dashboard Group Net Profit.
            </p>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-right">
            <p className="text-[11px] font-semibold text-rose-700">Total Mother HQ Overhead</p>
            <p className="font-mono text-lg font-extrabold text-rose-900">
              {formatBdt(totalPoisha)}
            </p>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
        >
          <div className="mb-3 flex items-center gap-2">
            <Receipt className="h-4 w-4 text-teal-600" />
            <h3 className="text-sm font-bold text-slate-900">Record Group-Level HQ Bill</h3>
          </div>
          <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-6">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2"
            >
              <option value="ERP_HOSTING">ERP_HOSTING</option>
              <option value="SOFTWARE">SOFTWARE</option>
              <option value="GROUP_RENT">GROUP_RENT</option>
              <option value="LEGAL_TAX">LEGAL_TAX</option>
              <option value="MANAGEMENT">MANAGEMENT</option>
              <option value="OTHER">OTHER</option>
            </select>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Expense description *"
              className="rounded-lg border border-slate-300 px-3 py-2 lg:col-span-2"
            />
            <input
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              placeholder="Vendor (e.g. Hetzner / Supabase)"
              className="rounded-lg border border-slate-300 px-3 py-2"
            />
            <input
              required
              type="number"
              min={1}
              step="0.01"
              value={amountBdt}
              onChange={(e) => setAmountBdt(e.target.value)}
              placeholder="Amount (৳) *"
              className="rounded-lg border border-slate-300 px-3 py-2"
            />
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2"
            >
              <option value="BANK">BANK</option>
              <option value="CARD">CARD</option>
              <option value="MFS">MFS</option>
              <option value="CASH">CASH</option>
            </select>
            <input
              type="date"
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2"
            />
            <div className="flex justify-end lg:col-span-5">
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-slate-900 px-5 py-2 font-bold text-white hover:bg-slate-800"
              >
                Save Mother HQ Expense
              </button>
            </div>
          </div>
        </form>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3">Title / Vendor</th>
                  <th className="py-2 pr-3">Method</th>
                  <th className="py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">
                      No Mother HQ group expenses recorded yet.
                    </td>
                  </tr>
                ) : (
                  items.map((item) => (
                    <tr key={item.id}>
                      <td className="py-2.5 pr-3 font-mono text-slate-500">
                        {new Date(item.expenseDate).toLocaleDateString()}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] font-semibold">
                        {item.category}
                      </td>
                      <td className="py-2.5 pr-3">
                        <p className="font-bold text-slate-900">{item.title}</p>
                        {item.vendorName && (
                          <p className="text-[11px] text-slate-500">{item.vendorName}</p>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600">{item.paymentMethod}</td>
                      <td className="py-2.5 text-right font-mono font-bold text-rose-700">
                        {formatBdt(item.amountPoisha)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
