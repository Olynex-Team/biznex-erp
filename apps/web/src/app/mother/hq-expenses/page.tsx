'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Download, PlusCircle, Receipt, Search } from 'lucide-react';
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
  createdBy?: { fullName: string } | null;
}

export default function MotherHqExpensesPage() {
  const [items, setItems] = useState<HqExpenseRow[]>([]);
  const [totalPoisha, setTotalPoisha] = useState('0');
  const [search, setSearch] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [category, setCategory] = useState('ERP_HOSTING');
  const [title, setTitle] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [amountBdt, setAmountBdt] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('BANK');
  const [expenseDate, setExpenseDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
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
            sub={`${items.length} group bill(s) logged`}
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
                      <th className="py-3 pr-3">Method</th>
                      <th className="py-3 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {filteredItems.map((item) => (
                      <tr key={item.id} className="hover:bg-muted/30">
                        <td className="py-3 pr-3 font-mono text-muted-foreground">
                          {new Date(item.expenseDate).toLocaleDateString()}
                        </td>
                        <td className="py-3 pr-3">
                          <Badge variant="outline" className="font-mono">
                            {item.category}
                          </Badge>
                        </td>
                        <td className="py-3 pr-3">
                          <p className="font-bold text-foreground">{item.title}</p>
                          {item.vendorName && (
                            <p className="text-sm text-muted-foreground">
                              {item.vendorName}
                            </p>
                          )}
                        </td>
                        <td className="py-3 pr-3 text-muted-foreground">
                          {item.paymentMethod}
                        </td>
                        <td className="py-3 text-right font-mono font-bold text-rose-700 dark:text-rose-400">
                          {formatBdt(item.amountPoisha)}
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
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDrawerOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting}>
              {submitting ? 'Saving...' : 'Save Mother HQ Expense'}
            </Button>
          </div>
        </form>
      </SlideOver>
    </AppShell>
  );
}
