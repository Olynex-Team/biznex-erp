'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  PlusCircle,
  Tag,
  Trash2,
  Truck,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt, poishaToBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import {
  AppSelect,
  Badge,
  Button,
  EmptyState,
  Input,
  KpiCard,
  Label,
  PageHeader,
  SlideOver,
  Switch,
} from '@/components/ui';
import { apiRequest } from '@/lib/api';

interface CouponRow {
  id: string;
  code: string;
  type: 'PERCENTAGE' | 'FLAT' | 'FREE_SHIPPING';
  value: number;
  minOrderPoisha: string;
  maxDiscountPoisha?: string | null;
  usageLimit: number;
  usedCount: number;
  perCustomerLimit: number;
  validFrom: string;
  validTo: string;
  applicableCategories: string[];
  isActive: boolean;
}

export function CouponsClient({ businessId }: { businessId: string }) {
  const [coupons, setCoupons] = useState<CouponRow[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<CouponRow | null>(null);

  const [code, setCode] = useState('');
  const [type, setType] = useState<'PERCENTAGE' | 'FLAT' | 'FREE_SHIPPING'>('PERCENTAGE');
  const [value, setValue] = useState(10);
  const [minOrderBdt, setMinOrderBdt] = useState(500);
  const [maxDiscountBdt, setMaxDiscountBdt] = useState(300);
  const [usageLimit, setUsageLimit] = useState(0);
  const [perCustomerLimit, setPerCustomerLimit] = useState(1);
  const [validFrom, setValidFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [validTo, setValidTo] = useState(() =>
    new Date(Date.now() + 30 * 86400 * 1000).toISOString().slice(0, 10),
  );
  const [categoriesText, setCategoriesText] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Coupon tester
  const [testCode, setTestCode] = useState('');
  const [testSubtotal, setTestSubtotal] = useState(1500);
  const [testPhone, setTestPhone] = useState('');
  const [testResult, setTestResult] = useState<{
    valid: boolean;
    reason?: string | null;
    discountBdt: number;
    freeShipping: boolean;
  } | null>(null);

  async function load() {
    try {
      const list = await apiRequest<CouponRow[]>(`/businesses/${businessId}/coupons`);
      setCoupons(list);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load coupons');
    }
  }

  useEffect(() => {
    load();
  }, [businessId]);

  const stats = useMemo(() => {
    const now = Date.now();
    return {
      activeCount: coupons.filter(
        (c) => c.isActive && new Date(c.validTo).getTime() >= now,
      ).length,
      redemptions: coupons.reduce((s, c) => s + c.usedCount, 0),
      freeShipCount: coupons.filter((c) => c.type === 'FREE_SHIPPING').length,
      expiredCount: coupons.filter((c) => new Date(c.validTo).getTime() < now).length,
    };
  }, [coupons]);

  function openCreate() {
    setEditing(null);
    setCode('');
    setType('PERCENTAGE');
    setValue(10);
    setMinOrderBdt(500);
    setMaxDiscountBdt(300);
    setUsageLimit(0);
    setPerCustomerLimit(1);
    setValidFrom(new Date().toISOString().slice(0, 10));
    setValidTo(new Date(Date.now() + 30 * 86400 * 1000).toISOString().slice(0, 10));
    setCategoriesText('');
    setIsActive(true);
    setDrawerOpen(true);
  }

  function openEdit(c: CouponRow) {
    setEditing(c);
    setCode(c.code);
    setType(c.type);
    setValue(c.value);
    setMinOrderBdt(poishaToBdt(c.minOrderPoisha));
    setMaxDiscountBdt(c.maxDiscountPoisha ? poishaToBdt(c.maxDiscountPoisha) : 0);
    setUsageLimit(c.usageLimit);
    setPerCustomerLimit(c.perCustomerLimit);
    setValidFrom(new Date(c.validFrom).toISOString().slice(0, 10));
    setValidTo(new Date(c.validTo).toISOString().slice(0, 10));
    setCategoriesText((c.applicableCategories || []).join(', '));
    setIsActive(c.isActive);
    setDrawerOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    const cats = categoriesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const payload = {
      type,
      value: type === 'FREE_SHIPPING' ? 0 : Number(value),
      minOrderBdt: Number(minOrderBdt),
      maxDiscountBdt: type === 'PERCENTAGE' ? Number(maxDiscountBdt) : undefined,
      usageLimit: Number(usageLimit),
      perCustomerLimit: Number(perCustomerLimit),
      validFrom: new Date(`${validFrom}T00:00:00.000Z`).toISOString(),
      validTo: new Date(`${validTo}T23:59:59.999Z`).toISOString(),
      applicableCategories: cats,
      isActive,
    };
    try {
      if (editing) {
        await apiRequest(`/businesses/${businessId}/coupons/${editing.id}`, {
          method: 'PATCH',
          body: payload,
        });
        toast.success(`Updated coupon ${editing.code}`);
      } else {
        await apiRequest(`/businesses/${businessId}/coupons`, {
          method: 'POST',
          body: { code: code.trim().toUpperCase(), ...payload },
        });
        toast.success(`Created coupon ${code.trim().toUpperCase()}`);
      }
      setDrawerOpen(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleActive(c: CouponRow) {
    try {
      await apiRequest(`/businesses/${businessId}/coupons/${c.id}`, {
        method: 'PATCH',
        body: { isActive: !c.isActive },
      });
      toast.success(`${c.code} ${!c.isActive ? 'activated' : 'paused'}`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    }
  }

  async function deleteCoupon(c: CouponRow) {
    try {
      await apiRequest(`/businesses/${businessId}/coupons/${c.id}`, {
        method: 'DELETE',
      });
      toast.success(`Deleted ${c.code}`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed');
    }
  }

  async function runTest(e: React.FormEvent) {
    e.preventDefault();
    if (!testCode.trim()) return;
    try {
      const res = await apiRequest<{
        valid: boolean;
        reason?: string | null;
        discountBdt: number;
        freeShipping: boolean;
      }>(`/businesses/${businessId}/coupons/validate`, {
        method: 'POST',
        body: {
          code: testCode.trim().toUpperCase(),
          subtotalBdt: Number(testSubtotal),
          deliveryChargeBdt: 100,
          customerPhone: testPhone || undefined,
        },
      });
      setTestResult(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Validation failed');
    }
  }

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-5">
        <PageHeader
          title="Coupons & Promotional Discounts"
          subtitle="Central promo engine shared across manual orders and connected storefronts (Percentage, Flat BDT & Free Shipping)"
          actions={
            <Button type="button" variant="brand" onClick={openCreate}>
              <PlusCircle className="h-4 w-4" /> New Coupon Code
            </Button>
          }
        />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard label="Active Coupons" value={stats.activeCount} icon={Tag} tone="teal" />
          <KpiCard label="Total Redemptions" value={stats.redemptions} icon={CheckCircle2} />
          <KpiCard label="Free-Shipping Promos" value={stats.freeShipCount} icon={Truck} />
          <KpiCard
            label="Expired Promos"
            value={stats.expiredCount}
            tone={stats.expiredCount > 0 ? 'amber' : 'default'}
          />
        </div>

        {/* Live Coupon Validator */}
        <form
          onSubmit={runTest}
          className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4 shadow-xs"
        >
          <div className="min-w-44 flex-1 space-y-1">
            <Label>Test Coupon Code</Label>
            <Input
              value={testCode}
              onChange={(e) => setTestCode(e.target.value.toUpperCase())}
              placeholder="EID20"
              className="font-mono uppercase"
            />
          </div>
          <div className="w-40 space-y-1">
            <Label>Order Subtotal (৳)</Label>
            <Input
              type="number"
              min={0}
              value={testSubtotal}
              onChange={(e) => setTestSubtotal(Number(e.target.value))}
              className="font-mono"
            />
          </div>
          <div className="w-48 space-y-1">
            <Label>Customer Phone (Optional)</Label>
            <Input
              value={testPhone}
              onChange={(e) => setTestPhone(e.target.value)}
              placeholder="017XXXXXXXX"
              className="font-mono"
            />
          </div>
          <Button type="submit" variant="outline">
            Test Rules
          </Button>
          {testResult && (
            <div className="w-full pt-1 text-sm">
              {testResult.valid ? (
                <Badge variant="success">
                  VALID —{' '}
                  {testResult.freeShipping
                    ? 'Free Shipping Unlocked'
                    : `৳${testResult.discountBdt} Discount`}
                </Badge>
              ) : (
                <Badge variant="destructive">{testResult.reason}</Badge>
              )}
            </div>
          )}
        </form>

        {/* Coupons Table */}
        <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-xs">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-muted/60 text-sm uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-semibold">Code</th>
                <th className="px-3.5 py-3 font-semibold">Reward</th>
                <th className="px-3.5 py-3 font-semibold">Min Order / Cap</th>
                <th className="px-3.5 py-3 font-semibold">Redemptions</th>
                <th className="px-3.5 py-3 font-semibold">Valid Window</th>
                <th className="px-3.5 py-3 font-semibold">Active</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {coupons.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6">
                    <EmptyState
                      icon={Tag}
                      title="No promo codes created yet"
                      description="Create campaign coupons for Eid sales, free delivery offers, or VIP customers."
                    />
                  </td>
                </tr>
              ) : (
                coupons.map((c) => (
                  <tr key={c.id} className="hover:bg-muted/40">
                    <td className="px-4 py-3.5 font-mono font-bold text-foreground">
                      {c.code}
                    </td>
                    <td className="px-3.5 py-3.5">
                      <Badge variant="secondary">
                        {c.type === 'PERCENTAGE'
                          ? `${c.value}% OFF`
                          : c.type === 'FLAT'
                            ? `৳${c.value} OFF`
                            : 'FREE SHIPPING'}
                      </Badge>
                    </td>
                    <td className="px-3.5 py-3.5 font-mono">
                      <p>Min: {formatBdt(c.minOrderPoisha)}</p>
                      {c.maxDiscountPoisha && (
                        <p className="text-sm text-muted-foreground">
                          Cap: {formatBdt(c.maxDiscountPoisha)}
                        </p>
                      )}
                    </td>
                    <td className="px-3.5 py-3.5 font-mono">
                      <strong>{c.usedCount}</strong> /{' '}
                      {c.usageLimit > 0 ? c.usageLimit : '∞'}
                      {c.perCustomerLimit > 0 && (
                        <p className="text-sm text-muted-foreground">
                          {c.perCustomerLimit}/customer
                        </p>
                      )}
                    </td>
                    <td className="px-3.5 py-3.5 text-sm">
                      {new Date(c.validFrom).toLocaleDateString()} →{' '}
                      {new Date(c.validTo).toLocaleDateString()}
                    </td>
                    <td className="px-3.5 py-3.5">
                      <Switch
                        checked={c.isActive}
                        onCheckedChange={() => toggleActive(c)}
                      />
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="flex justify-end gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openEdit(c)}
                        >
                          <Edit3 className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => deleteCoupon(c)}
                          className="text-rose-500"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <SlideOver
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editing ? `Edit Coupon ${editing.code}` : 'Create Promo Coupon'}
        width="lg"
      >
        <form onSubmit={handleSave} className="space-y-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label className="mb-1.5 block">Coupon Code *</Label>
              <Input
                required
                disabled={Boolean(editing)}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="EID20"
                className="font-mono uppercase"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Discount Type *</Label>
              <AppSelect
                value={type}
                onValueChange={(v) =>
                  setType(v as 'PERCENTAGE' | 'FLAT' | 'FREE_SHIPPING')
                }
                options={[
                  { value: 'PERCENTAGE', label: 'Percentage (%)' },
                  { value: 'FLAT', label: 'Flat Amount (৳)' },
                  { value: 'FREE_SHIPPING', label: 'Free Shipping' },
                ]}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {type !== 'FREE_SHIPPING' && (
              <div>
                <Label className="mb-1.5 block">
                  {type === 'PERCENTAGE' ? 'Discount (%)' : 'Discount (৳)'}
                </Label>
                <Input
                  type="number"
                  min={0}
                  value={value}
                  onChange={(e) => setValue(Number(e.target.value))}
                  className="font-mono"
                />
              </div>
            )}
            <div>
              <Label className="mb-1.5 block">Min Order (৳)</Label>
              <Input
                type="number"
                min={0}
                value={minOrderBdt}
                onChange={(e) => setMinOrderBdt(Number(e.target.value))}
                className="font-mono"
              />
            </div>
            {type === 'PERCENTAGE' && (
              <div>
                <Label className="mb-1.5 block">Max Cap (৳, 0 = none)</Label>
                <Input
                  type="number"
                  min={0}
                  value={maxDiscountBdt}
                  onChange={(e) => setMaxDiscountBdt(Number(e.target.value))}
                  className="font-mono"
                />
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label className="mb-1.5 block">Total Usage Limit (0 = unlimited)</Label>
              <Input
                type="number"
                min={0}
                value={usageLimit}
                onChange={(e) => setUsageLimit(Number(e.target.value))}
                className="font-mono"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Per Customer Limit (0 = unlimited)</Label>
              <Input
                type="number"
                min={0}
                value={perCustomerLimit}
                onChange={(e) => setPerCustomerLimit(Number(e.target.value))}
                className="font-mono"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label className="mb-1.5 block">Valid From *</Label>
              <Input
                type="date"
                required
                value={validFrom}
                onChange={(e) => setValidFrom(e.target.value)}
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Valid To *</Label>
              <Input
                type="date"
                required
                value={validTo}
                onChange={(e) => setValidTo(e.target.value)}
              />
            </div>
          </div>

          <div>
            <Label className="mb-1.5 block">
              Restrict Categories (comma-separated, optional)
            </Label>
            <Input
              value={categoriesText}
              onChange={(e) => setCategoriesText(e.target.value)}
              placeholder="formal-shirt, jeans"
            />
          </div>

          <div className="flex items-center justify-between rounded-lg border border-border p-3">
            <span className="font-semibold">Coupon Active</span>
            <Switch checked={isActive} onCheckedChange={setIsActive} />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting}>
              {submitting ? 'Saving...' : 'Save Coupon'}
            </Button>
          </div>
        </form>
      </SlideOver>
    </AppShell>
  );
}
