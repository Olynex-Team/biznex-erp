'use client';

import React, { useEffect, useState } from 'react';
import { Search, ShieldAlert, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { apiRequest } from '@/lib/api';

interface FraudEntry {
  id: string;
  normalizedPhone: string;
  ipAddress?: string | null;
  customerName?: string | null;
  reason: string;
  severity: 'WARNING' | 'BLOCKED';
  createdAt: string;
  business?: { id: string; name: string; invoicePrefix: string } | null;
  reportedBy?: { fullName: string } | null;
}

interface BusinessOption {
  id: string;
  name: string;
}

export default function MasterFraudPage() {
  const [entries, setEntries] = useState<FraudEntry[]>([]);
  const [businesses, setBusinesses] = useState<BusinessOption[]>([]);
  const [search, setSearch] = useState('');
  const [phone, setPhone] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [reason, setReason] = useState('');
  const [businessId, setBusinessId] = useState('');
  const [severity, setSeverity] = useState<'BLOCKED' | 'WARNING'>('BLOCKED');
  const [submitting, setSubmitting] = useState(false);

  async function load(query?: string) {
    try {
      const [fraudRes, bizRes] = await Promise.all([
        apiRequest<FraudEntry[]>(
          `/mother/fraud${query ? `?search=${encodeURIComponent(query)}` : ''}`,
        ),
        apiRequest<BusinessOption[]>('/businesses'),
      ]);
      setEntries(fraudRes);
      setBusinesses(bizRes);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load fraud list');
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest('/fraud', {
        method: 'POST',
        body: {
          phone,
          customerName: customerName || undefined,
          reason,
          severity,
          businessId: businessId || undefined,
        },
      });
      toast.success('Added to Fraud Blacklist');
      setPhone('');
      setCustomerName('');
      setReason('');
      await load(search);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to add entry');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRemove(id: string) {
    try {
      await apiRequest(`/fraud/${id}`, { method: 'DELETE' });
      toast.success('Removed from active blacklist');
      await load(search);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to remove entry');
    }
  }

  return (
    <AppShell>
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Add Fraud Entry */}
        <form
          onSubmit={handleAdd}
          className="h-fit rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-4"
        >
          <div className="mb-4 flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-rose-600" />
            <h2 className="text-sm font-bold text-slate-900">
              Flag / Blacklist Phone
            </h2>
          </div>

          <div className="space-y-3">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Phone Number (BD — Bangla or English) *
              </span>
              <input
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="017XXXXXXXX"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Scope
              </span>
              <select
                value={businessId}
                onChange={(e) => setBusinessId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              >
                <option value="">Mother Global (All Businesses)</option>
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} Only
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Severity
              </span>
              <select
                value={severity}
                onChange={(e) =>
                  setSeverity(e.target.value as 'BLOCKED' | 'WARNING')
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              >
                <option value="BLOCKED">BLOCKED (High Risk)</option>
                <option value="WARNING">WARNING (Require Advance)</option>
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Customer Name (Optional)
              </span>
              <input
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Name if known"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Reason *
              </span>
              <textarea
                required
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g., Refused COD parcel twice, unreachable phone"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-rose-600 py-2.5 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
            >
              {submitting ? 'Saving...' : 'Add to Blacklist'}
            </button>
          </div>
        </form>

        {/* Master List Table */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-8">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Mother Master Fraud Blacklist
              </h2>
              <p className="text-xs text-slate-500">
                Consolidated view of every per-business and global fraud record across your organization.
              </p>
            </div>
            <div className="flex gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') load(search);
                  }}
                  placeholder="Search phone or reason..."
                  className="rounded-lg border border-slate-300 py-2 pl-8 pr-3 text-xs focus:border-teal-600 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => load(search)}
                className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
              >
                Search
              </button>
            </div>
          </div>

          {entries.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">
              No fraud blacklist records yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3 font-semibold">Phone</th>
                    <th className="py-2 pr-3 font-semibold">Scope / Source</th>
                    <th className="py-2 pr-3 font-semibold">Severity</th>
                    <th className="py-2 pr-3 font-semibold">Reason</th>
                    <th className="py-2 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {entries.map((item) => (
                    <tr key={item.id}>
                      <td className="py-2.5 pr-3 font-mono font-bold text-slate-900">
                        {item.normalizedPhone}
                        {item.customerName && (
                          <span className="block font-sans text-[11px] font-normal text-slate-500">
                            {item.customerName}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[11px] font-semibold ${
                            item.business
                              ? 'bg-slate-100 text-slate-700'
                              : 'bg-slate-900 text-white'
                          }`}
                        >
                          {item.business ? item.business.name : 'Mother Global'}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                            item.severity === 'BLOCKED'
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {item.severity}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600">{item.reason}</td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => handleRemove(item.id)}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
