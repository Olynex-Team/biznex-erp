'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Ban,
  Building2,
  CheckCircle2,
  Download,
  Megaphone,
  Paperclip,
  PlusCircle,
  Receipt,
  Search,
  Upload,
  UserCheck,
  XCircle,
} from 'lucide-react';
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
  AppSelect,
  Badge,
  Button,
  Input,
  KpiCard,
  Label,
  Modal,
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
  attachmentUrl?: string | null;
  approvalStatus?: 'APPROVED' | 'PENDING_APPROVAL' | 'REJECTED' | 'VOIDED';
  rejectedReason?: string | null;
  voidReason?: string | null;
  approvedBy?: { fullName: string } | null;
  voidedBy?: { fullName: string } | null;
}

export function ExpensesClient({ businessId }: { businessId: string }) {
  const [items, setItems] = useState<ExpenseRow[]>([]);
  const [totalPoisha, setTotalPoisha] = useState('0');
  const [pendingCount, setPendingCount] = useState(0);
  const [pendingPoisha, setPendingPoisha] = useState('0');
  const [byCategory, setByCategory] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('ALL');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [voidTarget, setVoidTarget] = useState<ExpenseRow | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [rejectTarget, setRejectTarget] = useState<ExpenseRow | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState('RENT_UTILITIES');
  const [title, setTitle] = useState('');
  const [amountBdt, setAmountBdt] = useState(0);
  const [paymentAccountCode, setPaymentAccountCode] = useState('1000');
  const [vendorName, setVendorName] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [uploadingFile, setUploadingFile] = useState(false);

  async function load() {
    try {
      const res = await apiRequest<{
        items: ExpenseRow[];
        totalPoisha: string;
        pendingApprovalCount?: number;
        pendingApprovalPoisha?: string;
        byCategory: Record<string, string>;
      }>(`/businesses/${businessId}/expenses`);
      setItems(res.items);
      setTotalPoisha(res.totalPoisha);
      setPendingCount(res.pendingApprovalCount || 0);
      setPendingPoisha(res.pendingApprovalPoisha || '0');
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

  async function handleReceiptFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingFile(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });
      const res = await apiRequest<{ url: string }>('/uploads/receipt', {
        method: 'POST',
        body: {
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          dataBase64: dataUrl,
        },
      });
      setAttachmentUrl(res.url);
      toast.success('Receipt attached');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Receipt upload failed');
    } finally {
      setUploadingFile(false);
    }
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    try {
      const created = await apiRequest<{ approvalStatus?: string }>(
        `/businesses/${businessId}/expenses`,
        {
          method: 'POST',
          body: {
            expenseDate,
            category,
            title,
            amountBdt: Number(amountBdt),
            paymentAccountCode,
            vendorName: vendorName || undefined,
            attachmentUrl: attachmentUrl.trim() || undefined,
          },
        },
      );
      toast.success(
        created.approvalStatus === 'PENDING_APPROVAL'
          ? 'Expense exceeds threshold — queued for management approval'
          : 'Expense recorded & auto-posted to Double-Entry Ledger',
      );
      setTitle('');
      setAmountBdt(0);
      setVendorName('');
      setAttachmentUrl('');
      setDrawerOpen(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save expense');
    }
  }

  async function handleApprove(ex: ExpenseRow) {
    setActionBusy(true);
    try {
      await apiRequest(`/businesses/${businessId}/expenses/${ex.id}/approve`, {
        method: 'POST',
        body: {},
      });
      toast.success('Expense approved & posted to Double-Entry Ledger');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Approval failed');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleRejectSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!rejectTarget) return;
    setActionBusy(true);
    try {
      await apiRequest(`/businesses/${businessId}/expenses/${rejectTarget.id}/reject`, {
        method: 'POST',
        body: { reason: rejectReason },
      });
      toast.success('Expense request rejected');
      setRejectTarget(null);
      setRejectReason('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Rejection failed');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleVoidSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!voidTarget) return;
    setActionBusy(true);
    try {
      await apiRequest(`/businesses/${businessId}/expenses/${voidTarget.id}/void`, {
        method: 'POST',
        body: { reason: voidReason },
      });
      toast.success('Expense soft-voided & balanced reversal journal posted');
      setVoidTarget(null);
      setVoidReason('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Void failed');
    } finally {
      setActionBusy(false);
    }
  }

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-6">
        <PageHeader
          title="Expenses, Bills, Ads & Staff Hub"
          subtitle="Record building rent, electricity, repairs & daily costs — or jump to Facebook Ads, Staff Salaries & Machinery"
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  exportToCsv(
                    'business-expenses.csv',
                    [
                      'Date',
                      'Title',
                      'Vendor',
                      'Category',
                      'Account Code',
                      'Amount (BDT)',
                    ],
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
              >
                <Download className="h-4 w-4" /> CSV
              </Button>
              <Button type="button" variant="brand" onClick={() => setDrawerOpen(true)}>
                <PlusCircle className="h-4 w-4" /> Record Expense
              </Button>
            </>
          }
        />

        {/* Unified Expenses & Staff Switcher Bar */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-2.5 shadow-xs">
          <Button type="button" size="sm" variant="brand">
            <Receipt className="h-4 w-4" /> Bills, Rent &amp; Utilities
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href={`/b/${businessId}/marketing`}>
              <Megaphone className="h-4 w-4 text-amber-600 dark:text-amber-400" />{' '}
              Facebook / Ad Spend
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href={`/b/${businessId}/workforce`}>
              <UserCheck className="h-4 w-4 text-teal-600 dark:text-teal-400" /> Staff
              &amp; Salaries
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href={`/b/${businessId}/accounting`}>
              <Building2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{' '}
              Machinery (CAPEX)
            </Link>
          </Button>
        </div>

        {/* Unified Expenses & Staff Switcher Bar */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-2.5 shadow-xs">
          <Button type="button" size="sm" variant="brand">
            <Receipt className="h-4 w-4" /> Bills, Rent &amp; Utilities
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href={`/b/${businessId}/marketing`}>
              <Megaphone className="h-4 w-4 text-amber-600 dark:text-amber-400" /> Facebook / Ad Spend
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href={`/b/${businessId}/workforce`}>
              <UserCheck className="h-4 w-4 text-teal-600 dark:text-teal-400" /> Staff &amp; Salaries
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href={`/b/${businessId}/accounting`}>
              <Building2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" /> Machinery (CAPEX)
            </Link>
          </Button>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard
            label="Total Approved Expenses"
            value={formatBdt(totalPoisha)}
            icon={Receipt}
            tone="rose"
            sub={
              pendingCount > 0
                ? `${pendingCount} pending approval (${formatBdt(pendingPoisha)})`
                : `${items.length} ledger voucher(s)`
            }
          />
          <div className="rounded-xl border border-border bg-card p-5 shadow-xs sm:col-span-2">
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Expense Breakdown by Category (BDT)
            </h3>
            {chartData.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No expenses logged yet.
              </p>
            ) : (
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="category" tick={{ fontSize: 12, fill: '#64748b' }} />
                    <YAxis tick={{ fontSize: 12, fill: '#64748b' }} />
                    <Tooltip
                      formatter={(v: unknown) =>
                        `৳${Number(v || 0).toLocaleString('en-IN')}`
                      }
                      contentStyle={{ fontSize: '13px', borderRadius: '10px' }}
                    />
                    <Bar
                      dataKey="amount"
                      name="Spend (৳)"
                      fill="#e11d48"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <div className="relative min-w-55 flex-1">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title or vendor..."
                className="pl-9"
              />
            </div>
            <AppSelect
              value={catFilter}
              onValueChange={setCatFilter}
              options={[
                { value: 'ALL', label: 'All Categories' },
                { value: 'RENT_UTILITIES', label: 'Rent & Utilities' },
                { value: 'PAYROLL', label: 'Payroll' },
                { value: 'COMMUNICATION', label: 'Communication' },
                { value: 'TECHNOLOGY', label: 'Technology' },
                { value: 'MAINTENANCE', label: 'Maintenance' },
                { value: 'LOGISTICS', label: 'Logistics' },
                { value: 'DAMAGES_LOSS', label: 'Damages' },
                { value: 'OTHER', label: 'Other' },
              ]}
              triggerClassName="w-52"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-2.5 pr-3">Date</th>
                  <th className="py-2.5 pr-3">Title / Vendor</th>
                  <th className="py-2.5 pr-3">Category (CoA)</th>
                  <th className="py-2.5 pr-3">Status / Receipt</th>
                  <th className="py-2.5 pr-3 text-right">Amount</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {filteredItems.map((ex) => {
                  const status = ex.approvalStatus || 'APPROVED';
                  return (
                    <tr
                      key={ex.id}
                      className={`hover:bg-muted/40 ${status === 'VOIDED' ? 'opacity-60' : ''}`}
                    >
                      <td className="py-3 pr-3 font-mono">
                        {new Date(ex.expenseDate).toLocaleDateString()}
                      </td>
                      <td className="py-3 pr-3">
                        <p
                          className={`font-bold text-foreground ${status === 'VOIDED' ? 'line-through' : ''}`}
                        >
                          {ex.title}
                        </p>
                        {ex.vendorName && (
                          <p className="text-sm text-muted-foreground">{ex.vendorName}</p>
                        )}
                        {ex.voidReason && (
                          <p className="text-xs text-rose-600 dark:text-rose-400">
                            Voided: {ex.voidReason}
                          </p>
                        )}
                        {ex.rejectedReason && (
                          <p className="text-xs text-rose-600 dark:text-rose-400">
                            Rejected: {ex.rejectedReason}
                          </p>
                        )}
                      </td>
                      <td className="py-3 pr-3">
                        <Badge variant="secondary" className="font-mono">
                          {ex.category} ({ex.accountCode})
                        </Badge>
                      </td>
                      <td className="py-3 pr-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            variant={
                              status === 'APPROVED'
                                ? 'success'
                                : status === 'PENDING_APPROVAL'
                                  ? 'warning'
                                  : 'destructive'
                            }
                          >
                            {status}
                          </Badge>
                          {ex.attachmentUrl && (
                            <Button asChild variant="outline" size="xs">
                              <a href={ex.attachmentUrl} target="_blank" rel="noreferrer">
                                <Paperclip className="h-3 w-3" /> Receipt
                              </a>
                            </Button>
                          )}
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-right font-mono font-bold text-rose-700 dark:text-rose-400">
                        {formatBdt(ex.amountPoisha)}
                      </td>
                      <td className="py-3 text-right">
                        <div className="flex justify-end gap-1">
                          {status === 'PENDING_APPROVAL' && (
                            <>
                              <Button
                                type="button"
                                variant="brand"
                                size="xs"
                                disabled={actionBusy}
                                onClick={() => void handleApprove(ex)}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                disabled={actionBusy}
                                onClick={() => {
                                  setRejectTarget(ex);
                                  setRejectReason('');
                                }}
                              >
                                <XCircle className="h-3.5 w-3.5 text-rose-600" /> Reject
                              </Button>
                            </>
                          )}
                          {status !== 'VOIDED' && status !== 'REJECTED' && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              onClick={() => {
                                setVoidTarget(ex);
                                setVoidReason('');
                              }}
                              className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                              title="Soft-Void & Reverse Journal"
                            >
                              <Ban className="h-3.5 w-3.5" /> Void
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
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
        <form onSubmit={handleAdd} className="space-y-4 text-sm">
          <div>
            <Label className="mb-1.5 block">Expense Date *</Label>
            <Input
              type="date"
              required
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
            />
          </div>
          <div>
            <Label className="mb-1.5 block">Expense Category (CoA)</Label>
            <AppSelect
              value={category}
              onValueChange={setCategory}
              options={[
                { value: 'RENT_UTILITIES', label: 'Building Rent & Utilities (6100)' },
                { value: 'PAYROLL', label: 'Staff Salaries & Wages (6200)' },
                { value: 'COMMUNICATION', label: 'Call Center & SMS (6300)' },
                { value: 'TECHNOLOGY', label: 'Software, Hosting & Internet (6400)' },
                { value: 'MAINTENANCE', label: 'Machine Repair & Servicing (6500)' },
                { value: 'LOGISTICS', label: 'Packaging / Extra Logistics (5100)' },
                { value: 'DAMAGES_LOSS', label: 'Damages & Wastage Loss (5200)' },
                { value: 'OTHER', label: 'Miscellaneous Expense (6900)' },
              ]}
            />
          </div>
          <div>
            <Label className="mb-1.5 block">Description *</Label>
            <Input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Description (e.g., November Building Rent) *"
            />
          </div>
          <div>
            <Label className="mb-1.5 block">Amount (BDT ৳) *</Label>
            <Input
              type="number"
              min={1}
              step="0.01"
              required
              value={amountBdt}
              onChange={(e) => setAmountBdt(Number(e.target.value))}
              placeholder="Amount (BDT ৳) *"
              className="font-mono"
            />
          </div>
          <div>
            <Label className="mb-1.5 block">Paid From</Label>
            <AppSelect
              value={paymentAccountCode}
              onValueChange={setPaymentAccountCode}
              options={[
                { value: '1000', label: '1000 — Cash in Hand' },
                { value: '1010', label: '1010 — Bank Accounts' },
                { value: '1020', label: '1020 — bKash / Nagad MFS' },
              ]}
            />
          </div>
          <Input
            value={vendorName}
            onChange={(e) => setVendorName(e.target.value)}
            placeholder="Landlord / Vendor (optional)"
          />
          <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
            <Label className="flex items-center gap-1.5 text-xs font-semibold">
              <Upload className="h-3.5 w-3.5" /> Receipt / Voucher Attachment (JPG, PNG,
              PDF)
            </Label>
            <Input
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              disabled={uploadingFile}
              onChange={handleReceiptFileChange}
            />
            <Input
              value={attachmentUrl}
              onChange={(e) => setAttachmentUrl(e.target.value)}
              placeholder="Or paste receipt URL (https://...)"
              className="text-xs font-mono"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={uploadingFile}>
              Record Expense &amp; Post
            </Button>
          </div>
        </form>
      </SlideOver>

      {/* Soft-Void Expense Modal */}
      <Modal
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title="Soft-Void Expense & Post Reversal"
        subtitle={
          voidTarget
            ? `Preserves audit record and posts balanced GL reversal for "${voidTarget.title}" (${formatBdt(voidTarget.amountPoisha)}).`
            : ''
        }
        size="sm"
      >
        <form onSubmit={handleVoidSubmit} className="space-y-3 text-sm">
          <div>
            <Label className="mb-1 block">Reason for Voiding *</Label>
            <Input
              required
              placeholder="e.g. Duplicate rent entry / wrong amount"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setVoidTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={actionBusy}>
              {actionBusy ? 'Voiding...' : 'Void & Reverse'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Reject Pending Expense Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Reject Expense Request"
        subtitle={
          rejectTarget
            ? `${rejectTarget.title} (${formatBdt(rejectTarget.amountPoisha)})`
            : ''
        }
        size="sm"
      >
        <form onSubmit={handleRejectSubmit} className="space-y-3 text-sm">
          <div>
            <Label className="mb-1 block">Rejection Reason *</Label>
            <Input
              required
              placeholder="e.g. Missing receipt or over budget"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setRejectTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={actionBusy}>
              Reject Expense
            </Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
