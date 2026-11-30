'use client';

import React, { useEffect, useState } from 'react';
import { Download, PlusCircle, Search, ShieldAlert, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import {
  AppSelect,
  Badge,
  Button,
  Card,
  CardContent,
  EmptyState,
  Input,
  Label,
  PageHeader,
  SlideOver,
  StatusBadge,
  Textarea,
  exportToCsv,
} from '@/components/ui';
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
  const [drawerOpen, setDrawerOpen] = useState(false);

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
      toast.success('Added to Master Fraud Blacklist');
      setPhone('');
      setCustomerName('');
      setReason('');
      setDrawerOpen(false);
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
      <div className="space-y-6">
        <PageHeader
          title="Mother Master Fraud Blacklist"
          subtitle="Unified holding-level phone risk registry protecting all businesses from fake COD bookings and serial returners."
          badge={`${entries.length} Active Flag(s)`}
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  exportToCsv(
                    'biznex-master-fraud-blacklist.csv',
                    ['Phone', 'Customer Name', 'Scope', 'Severity', 'Reason', 'Reported At'],
                    entries.map((e) => [
                      e.normalizedPhone,
                      e.customerName || '',
                      e.business ? e.business.name : 'Mother Global',
                      e.severity,
                      e.reason,
                      e.createdAt,
                    ]),
                  )
                }
              >
                <Download className="h-3.5 w-3.5" />
                <span>CSV</span>
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => setDrawerOpen(true)}
              >
                <PlusCircle className="h-3.5 w-3.5" />
                <span>Blacklist Phone</span>
              </Button>
            </>
          }
        />

        <Card>
          <CardContent className="pt-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-1 items-center gap-2 max-w-md">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') load(search);
                    }}
                    placeholder="Search BD phone, name, or reason..."
                    className="pl-8"
                  />
                </div>
                <Button type="button" size="sm" onClick={() => load(search)}>
                  Search
                </Button>
              </div>
            </div>

            {entries.length === 0 ? (
              <EmptyState
                icon={ShieldAlert}
                title="No fraud blacklist records found"
                description="Add known serial-returner or fake-order Bangladesh phone numbers to protect checkout across all brands."
                action={
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={() => setDrawerOpen(true)}
                  >
                    <PlusCircle className="h-4 w-4" />
                    <span>Flag First Number</span>
                  </Button>
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="py-3 pr-3 font-semibold">Phone</th>
                      <th className="py-3 pr-3 font-semibold">Scope / Brand</th>
                      <th className="py-3 pr-3 font-semibold">Severity</th>
                      <th className="py-3 pr-3 font-semibold">Reason</th>
                      <th className="py-3 text-right font-semibold">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {entries.map((item) => (
                      <tr key={item.id} className="hover:bg-muted/30">
                        <td className="py-3 pr-3 font-mono font-bold text-foreground">
                          {item.normalizedPhone}
                          {item.customerName && (
                            <span className="block font-sans text-sm font-normal text-muted-foreground">
                              {item.customerName}
                            </span>
                          )}
                        </td>
                        <td className="py-3 pr-3">
                          <Badge variant={item.business ? 'secondary' : 'default'}>
                            {item.business ? item.business.name : 'Mother Global'}
                          </Badge>
                        </td>
                        <td className="py-3 pr-3">
                          <StatusBadge status={item.severity} />
                        </td>
                        <td className="py-3 pr-3 text-muted-foreground">
                          {item.reason}
                        </td>
                        <td className="py-3 text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => handleRemove(item.id)}
                            className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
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
        title="Flag / Blacklist Phone Number"
        subtitle="Automatically flags matching checkout orders across selected business or the entire group."
        width="md"
      >
        <form onSubmit={handleAdd} className="space-y-4 text-sm">
          <div className="space-y-1.5">
            <Label>Phone Number (BD — Bangla or English) *</Label>
            <Input
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="017XXXXXXXX"
              className="font-mono"
            />
          </div>

          <div className="space-y-1.5">
            <Label>Scope</Label>
            <AppSelect
              value={businessId}
              onValueChange={setBusinessId}
              options={[
                { value: '', label: 'Mother Global (All Businesses)' },
                ...businesses.map((b) => ({
                  value: b.id,
                  label: `${b.name} Only`,
                })),
              ]}
            />
          </div>

          <div className="space-y-1.5">
            <Label>Severity</Label>
            <AppSelect
              value={severity}
              onValueChange={(v) => setSeverity(v as 'BLOCKED' | 'WARNING')}
              options={[
                { value: 'BLOCKED', label: 'BLOCKED (High Risk)' },
                { value: 'WARNING', label: 'WARNING (Require Advance)' },
              ]}
            />
          </div>

          <div className="space-y-1.5">
            <Label>Customer Name (Optional)</Label>
            <Input
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Name if known"
            />
          </div>

          <div className="space-y-1.5">
            <Label>Reason *</Label>
            <Textarea
              required
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Refused COD parcel twice, unreachable phone"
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
            <Button type="submit" variant="destructive" disabled={submitting}>
              {submitting ? 'Saving...' : 'Add to Blacklist'}
            </Button>
          </div>
        </form>
      </SlideOver>
    </AppShell>
  );
}
