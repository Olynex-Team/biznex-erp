'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Download,
  Paperclip,
  PlusCircle,
  Receipt,
  Scale,
  Search,
  Upload,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt, poishaToBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import {
  AppSelect,
  Badge,
  Button,
  Card,
  CardContent,
  EmptyState,
  Input,
  KpiCard,
  Label,
  Modal,
  PageHeader,
  SlideOver,
  exportToCsv,
} from '@/components/ui';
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
  attachmentUrl?: string | null;
  voidedAt?: string | null;
  voidReason?: string | null;
  createdBy?: { fullName: string } | null;
}

interface HqLedgerSummary {
  isBalanced: boolean;
  totalDebitPoisha: string;
  totalCreditPoisha: string;
  hqCashBankMfsPoisha: string;
  accounts: Array<{
    id: string;
    code: string;
    name: string;
    type: string;
    netBalancePoisha: string;
  }>;
}

export default function MotherHqExpensesPage() {
  const [items, setItems] = useState<HqExpenseRow[]>([]);
  const [totalPoisha, setTotalPoisha] = useState('0');
  const [hqLedger, setHqLedger] = useState<HqLedgerSummary | null>(null);
  const [search, setSearch] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [category, setCategory] = useState('ERP_HOSTING');
  const [title, setTitle] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [amountBdt, setAmountBdt] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('BANK');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [expenseDate, setExpenseDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [submitting, setSubmitting] = useState(false);

  // Void HQ Expense & Fund HQ Capital Modals
  const [voidTarget, setVoidTarget] = useState<HqExpenseRow | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [capitalOpen, setCapitalOpen] = useState(false);
  const [capDir, setCapDir] = useState<'DEPOSIT' | 'DRAWING'>('DEPOSIT');
  const [capAmountBdt, setCapAmountBdt] = useState('');
  const [capAcct, setCapAcct] = useState('1010');
  const [capDesc, setCapDesc] = useState('');

  async function load() {
    try {
      const [res, ledger] = await Promise.all([
        apiRequest<{ items: HqExpenseRow[]; totalPoisha: string }>(
          '/mother/hq-expenses',
        ),
        apiRequest<HqLedgerSummary>('/mother/hq-ledger').catch(() => null),
      ]);
      setItems(res.items);
      setTotalPoisha(res.totalPoisha);
      setHqLedger(ledger);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load HQ expenses');
    }
  }

  useEffect(() => {
    load();
  }, []);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.title.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q) ||
        (i.vendorName || '').toLowerCase().includes(q),
    );
  }, [items, search]);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Read failed'));
        reader.readAsDataURL(file);
      });
      const res = await apiRequest<{ url: string }>('/uploads/receipt', {
        method: 'POST',
        body: { fileName: file.name, mimeType: file.type, dataBase64: dataUrl },
      });
      setAttachmentUrl(res.url);
      toast.success('HQ receipt attached');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Receipt upload failed');
    } finally {
      setUploading(false);
    }
  }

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
          attachmentUrl: attachmentUrl.trim() || undefined,
        },
      });
      toast.success('Mother HQ group expense recorded & posted to HQ Double-Entry Ledger');
      setTitle('');
      setVendorName('');
      setAmountBdt('');
      setAttachmentUrl('');
      setDrawerOpen(false);
      await load();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Failed to record HQ expense',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVoidHq(e: React.FormEvent) {
    e.preventDefault();
    if (!voidTarget) return;
    setSubmitting(true);
    try {
      await apiRequest(`/mother/hq-expenses/${voidTarget.id}/void`, {
        method: 'POST',
        body: { reason: voidReason },
      });
      toast.success('HQ expense voided & HQ ledger reversal posted');
      setVoidTarget(null);
      setVoidReason('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Void failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePostCapital(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest('/mother/hq-ledger/capital', {
        method: 'POST',
        body: {
          direction: capDir,
          amountBdt: Number(capAmountBdt),
          accountCode: capAcct,
          description: capDesc || undefined,
        },
      });
      toast.success('Mother HQ double-entry capital voucher posted');
      setCapAmountBdt('');
      setCapDesc('');
      setCapitalOpen(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Capital entry failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          title="Mother HQ Group Expense Ledger"
          subtitle="Track holding-level bills (ERP VPS hosting, domains, corporate legal/audit, HQ overhead) deducted from Group Net Profit."
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  exportToCsv(
                    'biznex-hq-expenses.csv',
                    ['Date', 'Category', 'Title', 'Vendor', 'Method', 'Amount (BDT)'],
                    filteredItems.map((i) => [
                      i.expenseDate.slice(0, 10),
                      i.category,
                      i.title,
                      i.vendorName || '',
                      i.paymentMethod,
                      poishaToBdt(i.amountPoisha),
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
                onClick={() => setCapitalOpen(true)}
              >
                <Wallet className="h-3.5 w-3.5" />
                <span>Fund / Draw HQ Cash</span>
              </Button>
              <Button
                type="button"
                variant="brand"
                size="sm"
                onClick={() => setDrawerOpen(true)}
              >
                <PlusCircle className="h-3.5 w-3.5" />
                <span>Record HQ Bill</span>
              </Button>
            </>
          }
        />

        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard
            label="Total Mother HQ Overhead"
            value={formatBdt(totalPoisha)}
            tone="rose"
            icon={Receipt}
            sub={`${items.filter((i) => !i.voidedAt).length} active group bill(s)`}
          />
          <KpiCard
            label="HQ Cash, Bank & Card Balance"
            value={formatBdt(hqLedger?.hqCashBankMfsPoisha || '0')}
            tone="teal"
            icon={Wallet}
            sub="Reconciled Mother HQ double-entry cash"
          />
          <KpiCard
            label="HQ Double-Entry Trial Balance"
            value={hqLedger?.isBalanced ? 'EXACT MATCH' : 'PENDING'}
            icon={Scale}
            sub={`Dr ${formatBdt(hqLedger?.totalDebitPoisha || '0')} = Cr ${formatBdt(hqLedger?.totalCreditPoisha || '0')}`}
          />
        </div>

        <Card>
          <CardContent className="pt-5">
            <div className="mb-4 max-w-sm">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter by category, bill, or vendor..."
                  className="pl-8"
                />
              </div>
            </div>

            {filteredItems.length === 0 ? (
              <EmptyState
                icon={Receipt}
                title="No Mother HQ group expenses recorded yet"
                description="Log holding-level software, VPS hosting, domains, or legal bills here."
                action={
                  <Button
                    type="button"
                    variant="brand"
                    size="sm"
                    onClick={() => setDrawerOpen(true)}
                  >
                    <PlusCircle className="h-4 w-4" />
                    <span>Record First HQ Bill</span>
                  </Button>
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="py-3 pr-3">Date</th>
                      <th className="py-3 pr-3">Category</th>
                      <th className="py-3 pr-3">Title / Vendor</th>
                      <th className="py-3 pr-3">Method / Receipt</th>
                      <th className="py-3 pr-3 text-right">Amount</th>
                      <th className="py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {filteredItems.map((item) => (
                      <tr
                        key={item.id}
                        className={`hover:bg-muted/30 ${item.voidedAt ? 'opacity-60' : ''}`}
                      >
                        <td className="py-3 pr-3 font-mono text-muted-foreground">
                          {new Date(item.expenseDate).toLocaleDateString()}
                        </td>
                        <td className="py-3 pr-3">
                          <Badge variant="outline" className="font-mono">
                            {item.category}
                          </Badge>
                        </td>
                        <td className="py-3 pr-3">
                          <p className={`font-bold text-foreground ${item.voidedAt ? 'line-through' : ''}`}>
                            {item.title}
                          </p>
                          {item.vendorName && (
                            <p className="text-sm text-muted-foreground">
                              {item.vendorName}
                            </p>
                          )}
                          {item.voidReason && (
                            <p className="text-xs text-rose-600 dark:text-rose-400">
                              Voided: {item.voidReason}
                            </p>
                          )}
                        </td>
                        <td className="py-3 pr-3 text-muted-foreground">
                          <div className="flex items-center gap-2">
                            <span>{item.paymentMethod}</span>
                            {item.attachmentUrl && (
                              <Button asChild variant="outline" size="xs">
                                <a href={item.attachmentUrl} target="_blank" rel="noreferrer">
                                  <Paperclip className="h-3 w-3" /> Receipt
                                </a>
                              </Button>
                            )}
                          </div>
                        </td>
                        <td className="py-3 pr-3 text-right font-mono font-bold text-rose-700 dark:text-rose-400">
                          {formatBdt(item.amountPoisha)}
                        </td>
                        <td className="py-3 text-right">
                          {!item.voidedAt ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              onClick={() => {
                                setVoidTarget(item);
                                setVoidReason('');
                              }}
                              className="text-rose-600 hover:bg-rose-50"
                            >
                              <Ban className="h-3.5 w-3.5" /> Void
                            </Button>
                          ) : (
                            <Badge variant="destructive">VOIDED</Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <SlideOver
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Record Group-Level HQ Bill"
        subtitle="Deducted cleanly from consolidated holding net profit."
        width="md"
      >
        <form onSubmit={handleSubmit} className="space-y-4 text-sm">
          <div className="space-y-1.5">
            <Label>Category</Label>
            <AppSelect
              value={category}
              onValueChange={setCategory}
              options={[
                { value: 'ERP_HOSTING', label: 'ERP_HOSTING' },
                { value: 'SOFTWARE', label: 'SOFTWARE' },
                { value: 'GROUP_RENT', label: 'GROUP_RENT' },
                { value: 'LEGAL_TAX', label: 'LEGAL_TAX' },
                { value: 'MANAGEMENT', label: 'MANAGEMENT' },
                { value: 'OTHER', label: 'OTHER' },
              ]}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Expense Description *</Label>
            <Input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Hetzner Cloud VPS & Supabase"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Vendor</Label>
            <Input
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              placeholder="e.g., Hetzner / Supabase"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Amount (৳) *</Label>
              <Input
                required
                type="number"
                min={1}
                step="0.01"
                value={amountBdt}
                onChange={(e) => setAmountBdt(e.target.value)}
                placeholder="5000"
                className="font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Payment Method</Label>
              <AppSelect
                value={paymentMethod}
                onValueChange={setPaymentMethod}
                options={[
                  { value: 'BANK', label: 'BANK' },
                  { value: 'CARD', label: 'CARD' },
                  { value: 'MFS', label: 'MFS' },
                  { value: 'CASH', label: 'CASH' },
                ]}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Bill Date</Label>
            <Input
              type="date"
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
            />
          </div>
          <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
            <Label className="flex items-center gap-1.5 text-xs font-semibold">
              <Upload className="h-3.5 w-3.5" /> Invoice / Receipt Attachment
            </Label>
            <Input
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              disabled={uploading}
              onChange={handleFileChange}
            />
            <Input
              value={attachmentUrl}
              onChange={(e) => setAttachmentUrl(e.target.value)}
              placeholder="Or paste receipt URL (https://...)"
              className="font-mono text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDrawerOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting || uploading}>
              {submitting ? 'Saving...' : 'Save Mother HQ Expense'}
            </Button>
          </div>
        </form>
      </SlideOver>

      {/* Soft-Void HQ Expense Modal */}
      <Modal
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title="Soft-Void Mother HQ Expense"
        subtitle={
          voidTarget
            ? `Posts a balanced HQ Ledger reversal for "${voidTarget.title}" (${formatBdt(voidTarget.amountPoisha)}).`
            : ''
        }
        size="sm"
      >
        <form onSubmit={handleVoidHq} className="space-y-3 text-sm">
          <Input
            required
            placeholder="Reason for voiding *"
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setVoidTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={submitting}>
              Void &amp; Reverse
            </Button>
          </div>
        </form>
      </Modal>

      {/* Fund / Draw HQ Capital Modal */}
      <Modal
        open={capitalOpen}
        onClose={() => setCapitalOpen(false)}
        title="Mother HQ Cash / Capital Funding"
        subtitle="Posts Dr 10xx HQ Cash/Bank / Cr 3000 HQ Capital (or reverse for drawing)."
        size="sm"
      >
        <form onSubmit={handlePostCapital} className="space-y-3 text-sm">
          <div className="grid grid-cols-2 gap-2">
            <AppSelect
              value={capDir}
              onValueChange={(v) => setCapDir(v as 'DEPOSIT' | 'DRAWING')}
              options={[
                { value: 'DEPOSIT', label: 'Owner Capital Deposit' },
                { value: 'DRAWING', label: 'Owner Drawing' },
              ]}
            />
            <AppSelect
              value={capAcct}
              onValueChange={setCapAcct}
              options={[
                { value: '1010', label: '1010 HQ Bank' },
                { value: '1000', label: '1000 HQ Cash' },
                { value: '1020', label: '1020 HQ MFS/Card' },
              ]}
            />
          </div>
          <Input
            required
            type="number"
            min={1}
            step="0.01"
            placeholder="Amount (৳) *"
            value={capAmountBdt}
            onChange={(e) => setCapAmountBdt(e.target.value)}
            className="font-mono"
          />
          <Input
            placeholder="Description (e.g. Monthly HQ operating budget)"
            value={capDesc}
            onChange={(e) => setCapDesc(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCapitalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting}>
              Post HQ Voucher
            </Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
