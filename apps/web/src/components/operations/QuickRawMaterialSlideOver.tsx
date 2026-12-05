'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Layers, PackagePlus } from 'lucide-react';
import { toast } from 'sonner';
import { RAW_MATERIAL_PRESETS, type RawMaterialPreset } from '@biznex/shared';
import {
  AppSelect,
  Badge,
  Button,
  Input,
  Label,
  SlideOver,
  Switch,
} from '@/components/ui';
import { apiRequest } from '@/lib/api';

interface QuickRawMaterialSlideOverProps {
  businessId: string;
  open: boolean;
  onClose: () => void;
  onCreated: (created: { variantId: string; name: string }) => void | Promise<void>;
  defaultPresetKey?: string;
}

function buildQuickSku(materialName: string): string {
  const cleaned = materialName
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 18);
  const rand = Math.random().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4).padEnd(4, 'X');
  return `RM-${cleaned || 'MAT'}-${rand}`.slice(0, 32);
}

export function QuickRawMaterialSlideOver({
  businessId,
  open,
  onClose,
  onCreated,
  defaultPresetKey,
}: QuickRawMaterialSlideOverProps) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<'Raw Material' | 'Packaging'>('Raw Material');
  const [stockUnit, setStockUnit] = useState('sqft');
  const [purchaseUnit, setPurchaseUnit] = useState('sheet');
  const [multiplier, setMultiplier] = useState('32');
  const [sellingRateBdt, setSellingRateBdt] = useState('0');
  const [isSellableInPos, setIsSellableInPos] = useState(false);

  const [openingQty, setOpeningQty] = useState('');
  const [totalBillBdt, setTotalBillBdt] = useState('');
  const [payAcct, setPayAcct] = useState('1000');
  const [saving, setSaving] = useState(false);

  function applyPreset(preset: RawMaterialPreset) {
    setCategory(preset.category);
    setStockUnit(preset.stockUnit);
    setPurchaseUnit(preset.purchaseUnit);
    setMultiplier(String(preset.purchaseUnitMultiplier));
  }

  useEffect(() => {
    if (!open) return;
    if (defaultPresetKey) {
      const found = RAW_MATERIAL_PRESETS.find((p) => p.key === defaultPresetKey);
      if (found) applyPreset(found);
    }
  }, [open, defaultPresetKey]);

  const multNum = Math.max(1, Number(multiplier || 1));
  const usePacks = Boolean(purchaseUnit.trim()) && multNum > 1;
  const qtyNum = Number(openingQty || 0);
  const totalBaseUnits = usePacks ? qtyNum * multNum : qtyNum;
  const totalBillNum = Number(totalBillBdt || 0);
  const computedUnitCostBdt =
    totalBaseUnits > 0 && totalBillNum > 0 ? totalBillNum / totalBaseUnits : 0;

  function resetForm() {
    setName('');
    setSellingRateBdt('0');
    setIsSellableInPos(false);
    setOpeningQty('');
    setTotalBillBdt('');
    setPayAcct('1000');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) {
      toast.error('Please enter a material name (at least 2 characters)');
      return;
    }

    setSaving(true);
    try {
      const sku = buildQuickSku(name.trim());
      const itemType =
        category === 'Packaging' ? 'PACKAGING_MATERIAL' : 'RAW_MATERIAL';
      const inventoryAccountCode =
        category === 'Packaging' ? '1230' : '1200';
      const created = await apiRequest<{
        id: string;
        name: string;
        variants?: Array<{ id: string }>;
      }>(`/businesses/${businessId}/catalog/products`, {
        method: 'POST',
        body: {
          name: name.trim(),
          category,
          sourcingMode: 'PURCHASED',
          itemType,
          inventoryAccountCode,
          trackInventory: true,
          isSellableInPos,
          isSellableOnline: false,
          isPurchasable: true,
          isConsumableInBom: true,
          lowStockAlertAt: stockUnit === 'sqft' ? 64 : 20,
          variants: [
            {
              sku,
              variantName:
                usePacks
                  ? `${multNum} ${stockUnit}/${purchaseUnit.trim()}`
                  : 'Standard',
              retailPriceBdt: Number(sellingRateBdt || 0),
              defaultCostBdt: Number(computedUnitCostBdt.toFixed(4)),
              stockUnit,
              ...(purchaseUnit.trim()
                ? { purchaseUnit: purchaseUnit.trim() }
                : {}),
              purchaseUnitMultiplier: multNum,
            },
          ],
        },
      });

      const variantId = created.variants?.[0]?.id || '';

      if (variantId && totalBaseUnits > 0) {
        await apiRequest(`/businesses/${businessId}/inventory/receive`, {
          method: 'POST',
          body: {
            variantId,
            ...(usePacks ? { purchasePacks: qtyNum } : {}),
            quantity: totalBaseUnits,
            unitCostBdt: computedUnitCostBdt,
            ...(totalBillNum > 0 ? { totalPurchaseCostBdt: totalBillNum } : {}),
            creditAccountCode: payAcct,
            note: 'Opening / first raw material purchase',
          },
        });
      }

      toast.success(
        totalBaseUnits > 0
          ? `Added "${name.trim()}" + received ${totalBaseUnits.toFixed(2)} ${stockUnit} into stock`
          : `Saved "${name.trim()}" to Raw Materials`,
      );
      const createdName = name.trim();
      resetForm();
      await onCreated({ variantId, name: createdName });
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Failed to save raw material',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <SlideOver
      open={open}
      onClose={onClose}
      title="Quick Add Raw Material / Sheet"
      subtitle="4-field shop-floor form — skips online store pricing, MRP & delivery clutter."
      width="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-5 text-sm">
        <div className="space-y-2">
          <Label>1-Click Presets</Label>
          <div className="flex flex-wrap gap-2">
            {RAW_MATERIAL_PRESETS.map((preset) => {
              const active =
                stockUnit === preset.stockUnit &&
                purchaseUnit === preset.purchaseUnit &&
                Number(multiplier || 1) === preset.purchaseUnitMultiplier &&
                category === preset.category;
              return (
                <Button
                  key={preset.key}
                  type="button"
                  size="sm"
                  variant={active ? 'brand' : 'outline'}
                  onClick={() => applyPreset(preset)}
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>{preset.label}</span>
                </Button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Material / Sheet Name *</Label>
            <Input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., MS Sheet 1.2mm (4×8) or SS Pipe"
            />
          </div>

          <div className="space-y-1.5">
            <Label>Type</Label>
            <AppSelect
              value={category}
              onValueChange={(v) =>
                setCategory(v as 'Raw Material' | 'Packaging')
              }
              options={[
                { value: 'Raw Material', label: 'Raw Material' },
                { value: 'Packaging', label: 'Packaging' },
              ]}
            />
          </div>

          <div className="space-y-1.5">
            <Label>Stock Unit</Label>
            <AppSelect
              value={stockUnit}
              onValueChange={setStockUnit}
              options={[
                { value: 'sqft', label: 'sqft (Sheets / Panels)' },
                { value: 'ft', label: 'ft (Length / Pipe)' },
                { value: 'kg', label: 'kg (Weight / Rod)' },
                { value: 'pcs', label: 'pcs (Units / Bags)' },
                { value: 'ltr', label: 'ltr (Liquid / Paint)' },
              ]}
            />
          </div>

          <div className="space-y-1.5">
            <Label>Purchase Pack Unit (optional)</Label>
            <Input
              value={purchaseUnit}
              onChange={(e) => setPurchaseUnit(e.target.value)}
              placeholder="e.g., sheet, pipe, roll (blank if single)"
            />
          </div>

          <div className="space-y-1.5">
            <Label>Base Units / Pack</Label>
            <Input
              type="number"
              step="0.01"
              min={1}
              value={multiplier}
              onChange={(e) => setMultiplier(e.target.value)}
              className="font-mono"
            />
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label>
              Customer Selling Rate per {stockUnit} (৳, optional)
            </Label>
            <Input
              type="number"
              step="0.01"
              min={0}
              value={sellingRateBdt}
              onChange={(e) => setSellingRateBdt(e.target.value)}
              className="font-mono"
              placeholder="0"
            />
            <p className="text-xs text-muted-foreground">
              For Cutnex sheets sold by sq.ft. (auto-fills Laser Job Counter). Leave 0 for Khamari internal raw materials.
            </p>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/35 p-3 sm:col-span-2">
            <div>
              <p className="font-semibold text-foreground">
                Allow Direct POS Counter Sale (Optional)
              </p>
              <p className="text-xs text-muted-foreground">
                Off by default so factory raw materials &amp; packaging stay hidden from Showroom POS and online storefronts.
              </p>
            </div>
            <Switch
              checked={isSellableInPos}
              onCheckedChange={setIsSellableInPos}
            />
          </div>
        </div>

        <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-4 space-y-3 dark:border-teal-900 dark:bg-teal-950/20">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-foreground">
              <PackagePlus className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              <span>Optional: Receive First Purchase Into Stock Now</span>
            </div>
            {computedUnitCostBdt > 0 && (
              <Badge variant="info">
                ৳{computedUnitCostBdt.toFixed(2)} / {stockUnit}
              </Badge>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label>
                Quantity Bought ({usePacks ? purchaseUnit.trim() : stockUnit})
              </Label>
              <Input
                type="number"
                step="0.01"
                min={0}
                value={openingQty}
                onChange={(e) => setOpeningQty(e.target.value)}
                placeholder="0 = save item only"
                className="font-mono"
              />
              {usePacks && qtyNum > 0 && (
                <p className="text-xs text-muted-foreground">
                  = {totalBaseUnits.toFixed(2)} {stockUnit}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Total Bill Paid (৳)</Label>
              <Input
                type="number"
                step="0.01"
                min={0}
                value={totalBillBdt}
                onChange={(e) => setTotalBillBdt(e.target.value)}
                placeholder="e.g., 60000"
                className="font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Paid From</Label>
              <AppSelect
                value={payAcct}
                onValueChange={setPayAcct}
                options={[
                  { value: '1000', label: 'Cash in Hand' },
                  { value: '1010', label: 'Bank Transfer / Card' },
                  { value: '1020', label: 'bKash / Nagad' },
                  { value: '2000', label: 'Supplier Due (Credit)' },
                ]}
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="brand" disabled={saving}>
            <CheckCircle2 className="h-4 w-4" />
            <span>{saving ? 'Saving...' : 'Save Material'}</span>
          </Button>
        </div>
      </form>
    </SlideOver>
  );
}
