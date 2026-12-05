'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  CheckCircle2,
  ClipboardList,
  Download,
  Globe,
  PackageCheck,
  Paperclip,
  Plus,
  PlusCircle,
  RotateCcw,
  Trash2,
  TrendingUp,
  Upload,
  Wallet,
  XCircle,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt, poishaToBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import {
  AppSelect,
  Badge,
  Button,
  Input,
  Label,
  Modal,
  PageHeader,
  SlideOver,
  StatusBadge,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  exportToCsv,
} from '@/components/ui';
import { apiRequest } from '@/lib/api';

interface SupplierRow {
  id: string;
  code: string;
  name: string;
  contactName?: string | null;
  phone?: string | null;
  country: string;
  currency: 'BDT' | 'USD' | 'CNY';
  openingPayablePoisha: string;
  totalBilledPoisha: string;
  totalPaidPoisha: string;
  outstandingPayablePoisha: string;
  poCount: number;
}

interface PoItemRow {
  id: string;
  variantId: string;
  quantityOrdered: number;
  quantityReceived: number;
  qcRejectedQuantity: number;
  unitPriceForeignCents: number;
  unitPriceBdtPoisha: string;
  allocatedLandedPerUnitPoisha: string;
  finalLandedUnitCostPoisha: string;
  variant: { sku: string; variantName: string; product: { name: string } };
}

interface PoRow {
  id: string;
  poNumber: string;
  status: string;
  currency: 'BDT' | 'USD' | 'CNY';
  exchangeRatePoisha: number;
  subtotalBdtPoisha: string;
  freightCostPoisha: string;
  customsDutyPoisha: string;
  localCarryingPoisha: string;
  otherLandedPoisha: string;
  totalLandedCostPoisha: string;
  landedAllocationMethod: string;
  paidPoisha: string;
  returnedPoisha?: string;
  approvalStatus?: 'APPROVED' | 'PENDING_APPROVAL' | 'REJECTED' | 'VOIDED';
  attachmentUrl?: string | null;
  rejectedReason?: string | null;
  createdAt: string;
  supplier: { id: string; code: string; name: string; country: string };
  items: PoItemRow[];
  grns: Array<{ id: string; grnNumber: string; receivedQuantity: number; rejectedQuantity: number }>;
}

interface PurchaseReturnRow {
  id: string;
  returnNumber: string;
  returnDate: string;
  totalCreditPoisha: string;
  totalInventoryCostPoisha: string;
  reason: string;
  attachmentUrl?: string | null;
  supplier: { name: string; code: string };
  purchaseOrder: { poNumber: string };
  items: Array<{
    id: string;
    quantityReturned: number;
    lineCreditPoisha: string;
    variant: { sku: string; variantName: string; product: { name: string } };
  }>;
}

interface PriceHistoryRow {
  variantId: string;
  sku: string;
  productName: string;
  variantName: string;
  latestUnitCostPoisha: string;
  previousUnitCostPoisha: string | null;
  priceChangePct: number | null;
  history: Array<{
    poNumber: string;
    supplierName: string;
    currency: string;
    date: string;
    finalLandedUnitCostPoisha: string;
  }>;
}

interface VariantOption {
  id: string;
  sku: string;
  productName: string;
  variantName: string;
  stockUnit?: string;
  purchaseUnit?: string | null;
  purchaseUnitMultiplier?: number;
}

export function ProcurementClient({ businessId }: { businessId: string }) {
  const urlSearchParams = useSearchParams();
  const appliedQueryRef = useRef(false);

  const [tab, setTab] = useState<'POS' | 'RETURNS' | 'SUPPLIERS' | 'HISTORY'>('POS');
  const [poDrawerOpen, setPoDrawerOpen] = useState(false);
  const [supplierDrawerOpen, setSupplierDrawerOpen] = useState(false);
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [pos, setPos] = useState<PoRow[]>([]);
  const [returnsList, setReturnsList] = useState<PurchaseReturnRow[]>([]);
  const [history, setHistory] = useState<PriceHistoryRow[]>([]);
  const [variants, setVariants] = useState<VariantOption[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [poAttachmentUrl, setPoAttachmentUrl] = useState('');
  const [poUploading, setPoUploading] = useState(false);

  // Reject PO & Purchase Return Debit Note Modals
  const [rejectPo, setRejectPo] = useState<PoRow | null>(null);
  const [rejectPoReason, setRejectPoReason] = useState('');
  const [returnPo, setReturnPo] = useState<PoRow | null>(null);
  const [returnReason, setReturnReason] = useState('');
  const [returnLines, setReturnLines] = useState<
    Array<{ variantId: string; label: string; quantityReturned: number; unitCreditBdt: number }>
  >([]);

  // New Supplier form
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supCountry, setSupCountry] = useState('Bangladesh');
  const [supCurrency, setSupCurrency] = useState<'BDT' | 'USD' | 'CNY'>('BDT');
  const [supOpeningBdt, setSupOpeningBdt] = useState(0);

  // Supplier payment inline
  const [paySupplier, setPaySupplier] = useState<SupplierRow | null>(null);
  const [payAmountBdt, setPayAmountBdt] = useState('');
  const [payAccount, setPayAccount] = useState('1010');
  const [payRef, setPayRef] = useState('');

  // New Purchase Order form
  const [poSupplierId, setPoSupplierId] = useState('');
  const [poCurrency, setPoCurrency] = useState<'BDT' | 'USD' | 'CNY'>('BDT');
  const [poRate, setPoRate] = useState(1);
  const [freightBdt, setFreightBdt] = useState(0);
  const [customsBdt, setCustomsBdt] = useState(0);
  const [carryingBdt, setCarryingBdt] = useState(0);
  const [allocMethod, setAllocMethod] = useState<'VALUE' | 'WEIGHT' | 'QUANTITY'>('VALUE');
  const [landedPayAcct, setLandedPayAcct] = useState('1010');
  const [poItems, setPoItems] = useState<
    Array<{ variantId: string; quantityOrdered: number; unitPriceForeign: number; weightGrams: number; expiresAt: string }>
  >([{ variantId: '', quantityOrdered: 100, unitPriceForeign: 100, weightGrams: 0, expiresAt: '' }]);

  // Receive GRN modal
  const [receivingPo, setReceivingPo] = useState<PoRow | null>(null);
  const [grnAccount, setGrnAccount] = useState('AUTO');
  const [grnLines, setGrnLines] = useState<
    Record<string, { passed: number; rejected: number; expiresAt: string }>
  >({});

  // UX-2: 1-Screen Simple BD Quick Purchase drawer
  const [quickOpen, setQuickOpen] = useState(false);
  const [qpSupplierMode, setQpSupplierMode] = useState<string>('__NEW__');
  const [qpNewSupName, setQpNewSupName] = useState('');
  const [qpNewSupPhone, setQpNewSupPhone] = useState('');
  const [qpPaidNowBdt, setQpPaidNowBdt] = useState('');
  const [qpPayAcct, setQpPayAcct] = useState('1000');
  const [qpNote, setQpNote] = useState('');
  const [qpItems, setQpItems] = useState<
    Array<{ variantId: string; quantity: string; buyInPacks: boolean; lineTotalBdt: string }>
  >([{ variantId: '', quantity: '10', buyInPacks: false, lineTotalBdt: '' }]);

  async function load() {
    try {
      const [s, p, h, products, rets] = await Promise.all([
        apiRequest<SupplierRow[]>(`/businesses/${businessId}/procurement/suppliers`),
        apiRequest<PoRow[]>(`/businesses/${businessId}/procurement/purchase-orders`),
        apiRequest<PriceHistoryRow[]>(`/businesses/${businessId}/procurement/price-history`),
        apiRequest<
          Array<{
            name: string;
            variants: Array<{
              id: string;
              sku: string;
              variantName: string;
              stockUnit?: string;
              purchaseUnit?: string | null;
              purchaseUnitMultiplier?: number;
            }>;
          }>
        >(`/businesses/${businessId}/catalog/products`),
        apiRequest<PurchaseReturnRow[]>(`/businesses/${businessId}/procurement/returns`).catch(
          () => [],
        ),
      ]);
      setSuppliers(s);
      setPos(p);
      setHistory(h);
      setReturnsList(rets);
      const flat: VariantOption[] = [];
      for (const prod of products) {
        for (const v of prod.variants) {
          flat.push({
            id: v.id,
            sku: v.sku,
            productName: prod.name,
            variantName: v.variantName,
            stockUnit: v.stockUnit,
            purchaseUnit: v.purchaseUnit,
            purchaseUnitMultiplier: v.purchaseUnitMultiplier,
          });
        }
      }
      setVariants(flat);
      if (!poSupplierId && s[0]) setPoSupplierId(s[0].id);
      if (qpSupplierMode === '__NEW__' && s[0] && !qpNewSupName) {
        setQpSupplierMode(s[0].id);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load procurement data');
    }
  }

  useEffect(() => {
    load();
  }, [businessId]);

  useEffect(() => {
    if (appliedQueryRef.current) return;
    const reorderVariantId = urlSearchParams.get('reorderVariantId');
    const qtyParam = urlSearchParams.get('qty');
    const newPoParam = urlSearchParams.get('newPo');
    const quickParam = urlSearchParams.get('quick');

    if (quickParam === '1') {
      appliedQueryRef.current = true;
      setQuickOpen(true);
    } else if (reorderVariantId) {
      appliedQueryRef.current = true;
      setTab('POS');
      setPoItems([
        {
          variantId: reorderVariantId,
          quantityOrdered: Math.max(1, Number(qtyParam || 10)),
          unitPriceForeign: 100,
          weightGrams: 0,
          expiresAt: '',
        },
      ]);
      setPoDrawerOpen(true);
    } else if (newPoParam === '1') {
      appliedQueryRef.current = true;
      setTab('POS');
      setPoDrawerOpen(true);
    }
  }, [urlSearchParams]);

  async function handleCreateSupplier(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/procurement/suppliers`, {
        method: 'POST',
        body: {
          name: supName,
          phone: supPhone || undefined,
          country: supCountry,
          currency: supCurrency,
          openingPayableBdt: Number(supOpeningBdt || 0),
        },
      });
      toast.success('Supplier registered');
      setSupName('');
      setSupPhone('');
      setSupOpeningBdt(0);
      setSupplierDrawerOpen(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to register supplier');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!paySupplier) return;
    setSubmitting(true);
    try {
      await apiRequest(
        `/businesses/${businessId}/procurement/suppliers/${paySupplier.id}/payments`,
        {
          method: 'POST',
          body: {
            amountBdt: Number(payAmountBdt),
            paymentAccountCode: payAccount,
            referenceNo: payRef || undefined,
          },
        },
      );
      toast.success('Supplier payment posted (Dr 2000 AP / Cr Cash/Bank)');
      setPaySupplier(null);
      setPayAmountBdt('');
      setPayRef('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Payment failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePoFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setPoUploading(true);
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
      setPoAttachmentUrl(res.url);
      toast.success('PO quotation/invoice attached');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setPoUploading(false);
    }
  }

  async function handleApprovePo(po: PoRow) {
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/procurement/purchase-orders/${po.id}/approve`, {
        method: 'POST',
        body: {},
      });
      toast.success(`PO ${po.poNumber} approved for receiving`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Approval failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRejectPoSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!rejectPo) return;
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/procurement/purchase-orders/${rejectPo.id}/reject`, {
        method: 'POST',
        body: { reason: rejectPoReason },
      });
      toast.success(`PO ${rejectPo.poNumber} rejected`);
      setRejectPo(null);
      setRejectPoReason('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Rejection failed');
    } finally {
      setSubmitting(false);
    }
  }

  function openReturnModal(po: PoRow) {
    setReturnPo(po);
    setReturnReason('');
    setReturnLines(
      po.items.map((it) => ({
        variantId: it.variantId,
        label: `${it.variant.product.name} (${it.variant.sku})`,
        quantityReturned: 0,
        unitCreditBdt: poishaToBdt(it.unitPriceBdtPoisha),
      })),
    );
  }

  async function handleSubmitPurchaseReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!returnPo) return;
    const activeLines = returnLines.filter((l) => l.quantityReturned > 0);
    if (activeLines.length === 0) {
      return toast.error('Enter at least one returned quantity > 0.');
    }
    setSubmitting(true);
    try {
      await apiRequest(
        `/businesses/${businessId}/procurement/purchase-orders/${returnPo.id}/returns`,
        {
          method: 'POST',
          body: {
            reason: returnReason,
            items: activeLines.map((l) => ({
              variantId: l.variantId,
              quantityReturned: Number(l.quantityReturned),
              unitCreditBdt: Number(l.unitCreditBdt),
            })),
          },
        },
      );
      toast.success('Purchase Return Debit Note posted (Dr 2000 AP / Cr Inventory)');
      setReturnPo(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Purchase return failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreatePo(e: React.FormEvent) {
    e.preventDefault();
    const valid = poItems.filter((i) => i.variantId);
    if (!poSupplierId || valid.length === 0) {
      return toast.error('Select a supplier and at least one SKU.');
    }
    setSubmitting(true);
    try {
      const created = await apiRequest<{ approvalStatus?: string }>(
        `/businesses/${businessId}/procurement/purchase-orders`,
        {
          method: 'POST',
          body: {
            supplierId: poSupplierId,
            currency: poCurrency,
            exchangeRateBdt: poCurrency === 'BDT' ? 1 : Number(poRate),
            freightCostBdt: Number(freightBdt || 0),
            customsDutyBdt: Number(customsBdt || 0),
            localCarryingBdt: Number(carryingBdt || 0),
            landedAllocationMethod: allocMethod,
            landedPaymentAccount: landedPayAcct,
            attachmentUrl: poAttachmentUrl.trim() || undefined,
            items: valid.map((i) => ({
              variantId: i.variantId,
              quantityOrdered: Number(i.quantityOrdered),
              unitPriceForeign: Number(i.unitPriceForeign),
              weightGrams: Number(i.weightGrams || 0),
              expiresAt: i.expiresAt || undefined,
            })),
          },
        },
      );
      toast.success(
        created.approvalStatus === 'PENDING_APPROVAL'
          ? 'PO exceeds threshold — queued for management approval'
          : 'Purchase Order created with allocated Landed Unit Costs',
      );
      setFreightBdt(0);
      setCustomsBdt(0);
      setCarryingBdt(0);
      setPoAttachmentUrl('');
      setPoItems([{ variantId: '', quantityOrdered: 100, unitPriceForeign: 100, weightGrams: 0, expiresAt: '' }]);
      setPoDrawerOpen(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create PO');
    } finally {
      setSubmitting(false);
    }
  }

  function openReceiveGrn(po: PoRow) {
    setReceivingPo(po);
    const map: Record<string, { passed: number; rejected: number; expiresAt: string }> = {};
    for (const item of po.items) {
      const rem = Math.max(
        0,
        item.quantityOrdered - item.quantityReceived - item.qcRejectedQuantity,
      );
      map[item.id] = { passed: rem, rejected: 0, expiresAt: '' };
    }
    setGrnLines(map);
  }

  async function handleSubmitGrn(e: React.FormEvent) {
    e.preventDefault();
    if (!receivingPo) return;
    setSubmitting(true);
    try {
      const items = Object.entries(grnLines).map(([purchaseOrderItemId, v]) => ({
        purchaseOrderItemId,
        qcPassedQty: Number(v.passed || 0),
        qcRejectedQty: Number(v.rejected || 0),
        expiresAt: v.expiresAt || undefined,
      }));
      await apiRequest(
        `/businesses/${businessId}/procurement/purchase-orders/${receivingPo.id}/receive`,
        {
          method: 'POST',
          body: {
            ...(grnAccount && grnAccount !== 'AUTO'
              ? { inventoryAccountCode: grnAccount }
              : {}),
            items,
          },
        },
      );
      toast.success('GRN posted: StockBatches stamped with Landed Cost & Ledger balanced!');
      setReceivingPo(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'GRN posting failed');
    } finally {
      setSubmitting(false);
    }
  }

  const qpGrandTotalBdt = qpItems.reduce(
    (sum, r) => sum + Math.max(0, Number(r.lineTotalBdt || 0)),
    0,
  );
  const qpPaidNum = Math.max(0, Number(qpPaidNowBdt || 0));
  const qpDueBdt = Math.max(0, qpGrandTotalBdt - qpPaidNum);

  async function handleQuickPurchase(e: React.FormEvent) {
    e.preventDefault();
    const validItems = qpItems.filter((i) => i.variantId && Number(i.quantity) > 0);
    if (validItems.length === 0) {
      toast.error('Select at least one product or raw material to purchase.');
      return;
    }
    if (qpPaidNum > qpGrandTotalBdt) {
      toast.error('Paid Now cannot exceed the Total Purchase Bill.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        po: { poNumber: string };
        supplierName: string;
        remainingDuePoisha: string;
      }>(`/businesses/${businessId}/procurement/quick-purchase`, {
        method: 'POST',
        body: {
          ...(qpSupplierMode !== '__NEW__'
            ? { supplierId: qpSupplierMode }
            : {
                supplierName: qpNewSupName.trim() || 'Walk-in / Cash Supplier',
                supplierPhone: qpNewSupPhone.trim() || undefined,
              }),
          paidNowBdt: qpPaidNum,
          paymentAccountCode: qpPayAcct,
          note: qpNote.trim() || undefined,
          items: validItems.map((i) => ({
            variantId: i.variantId,
            quantity: Number(i.quantity),
            buyInPacks: i.buyInPacks,
            lineTotalBdt: Number(i.lineTotalBdt || 0),
          })),
        },
      });
      toast.success(
        `Purchase ${res.po.poNumber} saved! Stock received & Due (বাকি): ${formatBdt(res.remainingDuePoisha)}`,
      );
      setQuickOpen(false);
      setQpNewSupName('');
      setQpNewSupPhone('');
      setQpPaidNowBdt('');
      setQpNote('');
      setQpItems([{ variantId: '', quantity: '10', buyInPacks: false, lineTotalBdt: '' }]);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Quick purchase failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-6">
        <PageHeader
          title="Buy (Purchase), Suppliers & Stock Receiving"
          subtitle="1-Step Quick Purchase with Paid/Due (বাকি) tracking · Full Import PO, Landed Costing & Supplier Ledger"
          actions={
            <>
              <Button
                type="button"
                variant="brand"
                size="sm"
                onClick={() => setQuickOpen(true)}
              >
                <Zap className="h-3.5 w-3.5" />
                <span>Quick Purchase (1-Step)</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPoDrawerOpen(true)}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Import / Formal PO</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSupplierDrawerOpen(true)}
              >
                <PlusCircle className="h-3.5 w-3.5" />
                <span>Add Supplier</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  exportToCsv(
                    'purchase-orders.csv',
                    ['PO #', 'Supplier', 'Country', 'Currency', 'Status', 'Subtotal (BDT)', 'Landed Total (BDT)'],
                    pos.map((p) => [
                      p.poNumber,
                      p.supplier.name,
                      p.supplier.country,
                      p.currency,
                      p.status,
                      poishaToBdt(p.subtotalBdtPoisha),
                      poishaToBdt(p.totalLandedCostPoisha),
                    ]),
                  )
                }
              >
                <Download className="h-3.5 w-3.5" />
                <span>CSV</span>
              </Button>
              <Tabs
                value={tab}
                onValueChange={(v) =>
                  setTab(v as 'POS' | 'RETURNS' | 'SUPPLIERS' | 'HISTORY')
                }
              >
                <TabsList>
                  <TabsTrigger value="POS">Purchase Orders ({pos.length})</TabsTrigger>
                  <TabsTrigger value="RETURNS">Debit Notes ({returnsList.length})</TabsTrigger>
                  <TabsTrigger value="SUPPLIERS">Suppliers &amp; AP ({suppliers.length})</TabsTrigger>
                  <TabsTrigger value="HISTORY">Price Inflation ({history.length})</TabsTrigger>
                </TabsList>
              </Tabs>
            </>
          }
        />

        {tab === 'POS' && (
          <>
            {/* Receive GRN QC Panel */}
            {receivingPo && (
              <form
                onSubmit={handleSubmitGrn}
                className="rounded-xl border-2 border-teal-500 bg-teal-50/40 p-5 shadow-sm dark:bg-teal-950/30"
              >
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <PackageCheck className="h-5 w-5 text-teal-700 dark:text-teal-400" />
                    <h3 className="text-base font-bold text-teal-950 dark:text-teal-200">
                      Goods Receipt Note (GRN) &amp; Receiving QC — {receivingPo.poNumber}
                    </h3>
                  </div>
                  <div className="flex items-center gap-2 text-sm">
                    <span className="font-semibold text-foreground">Stock Bucket:</span>
                    <AppSelect
                      value={grnAccount}
                      onValueChange={setGrnAccount}
                      options={[
                        { value: 'AUTO', label: 'Auto (Per Item Type)' },
                        { value: '1200', label: '1200 Raw Materials' },
                        { value: '1220', label: '1220 Finished Goods' },
                        { value: '1230', label: '1230 Packaging' },
                        { value: '1250', label: '1250 Consumables & Gas' },
                        { value: '1260', label: '1260 Machine Spare Parts' },
                      ]}
                      triggerClassName="w-56 h-9"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setReceivingPo(null)}
                    >
                      Close
                    </Button>
                  </div>
                </div>
                <div className="space-y-2.5 text-sm">
                  {receivingPo.items.map((item) => {
                    const rem = Math.max(
                      0,
                      item.quantityOrdered - item.quantityReceived - item.qcRejectedQuantity,
                    );
                    const state = grnLines[item.id] || { passed: rem, rejected: 0, expiresAt: '' };
                    return (
                      <div
                        key={item.id}
                        className="grid items-center gap-3 rounded-lg border border-border bg-card p-3.5 sm:grid-cols-12"
                      >
                        <div className="sm:col-span-5">
                          <p className="font-bold text-foreground">
                            {item.variant.product.name} ({item.variant.sku})
                          </p>
                          <p className="text-sm text-muted-foreground">
                            Remaining: {rem} · Landed Unit Cost:{' '}
                            <strong className="font-mono text-teal-700 dark:text-teal-400">
                              {formatBdt(item.finalLandedUnitCostPoisha, { showDecimals: true })}
                            </strong>
                          </p>
                        </div>
                        <div className="sm:col-span-2">
                          <Label className="mb-1 block text-xs">QC Passed</Label>
                          <Input
                            type="number"
                            min={0}
                            max={rem}
                            value={state.passed}
                            onChange={(e) =>
                              setGrnLines((prev) => ({
                                ...prev,
                                [item.id]: { ...state, passed: Number(e.target.value) },
                              }))
                            }
                            className="h-9"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <Label className="mb-1 block text-xs text-rose-600 dark:text-rose-400">
                            QC Rejected
                          </Label>
                          <Input
                            type="number"
                            min={0}
                            max={rem}
                            value={state.rejected}
                            onChange={(e) =>
                              setGrnLines((prev) => ({
                                ...prev,
                                [item.id]: { ...state, rejected: Number(e.target.value) },
                              }))
                            }
                            className="h-9"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <Label className="mb-1 block text-xs">FEFO Expiry (optional)</Label>
                          <Input
                            type="date"
                            value={state.expiresAt}
                            onChange={(e) =>
                              setGrnLines((prev) => ({
                                ...prev,
                                [item.id]: { ...state, expiresAt: e.target.value },
                              }))
                            }
                            className="h-9"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-4 flex justify-end">
                  <Button type="submit" variant="brand" disabled={submitting}>
                    <CheckCircle2 className="h-4 w-4" /> Post GRN &amp; Receive Landed Batches
                  </Button>
                </div>
              </form>
            )}

            {/* PO Table */}
            <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
              <div className="mb-3 flex items-center gap-2">
                <ClipboardList className="h-5 w-5 text-teal-600" />
                <h3 className="text-base font-bold text-foreground">Purchase Orders</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="py-2.5 pr-3">PO # / Supplier</th>
                      <th className="py-2.5 pr-3">Status</th>
                      <th className="py-2.5 pr-3">Currency / FX</th>
                      <th className="py-2.5 pr-3 text-right">Goods Subtotal</th>
                      <th className="py-2.5 pr-3 text-right">Landed Add-Ons</th>
                      <th className="py-2.5 pr-3 text-right">Total Landed</th>
                      <th className="py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {pos.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-muted-foreground">
                          No Purchase Orders yet.
                        </td>
                      </tr>
                    ) : (
                      pos.map((po) => {
                        const addon =
                          BigInt(po.freightCostPoisha) +
                          BigInt(po.customsDutyPoisha) +
                          BigInt(po.localCarryingPoisha) +
                          BigInt(po.otherLandedPoisha);
                        return (
                          <tr key={po.id} className="hover:bg-muted/40">
                            <td className="py-3 pr-3">
                              <p className="font-mono font-bold text-foreground">{po.poNumber}</p>
                              <p className="text-sm text-muted-foreground">
                                {po.supplier.name} · {po.items.length} SKU(s)
                              </p>
                            </td>
                            <td className="py-3 pr-3">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <StatusBadge status={po.status} />
                                {po.approvalStatus && po.approvalStatus !== 'APPROVED' && (
                                  <Badge
                                    variant={
                                      po.approvalStatus === 'PENDING_APPROVAL'
                                        ? 'warning'
                                        : 'destructive'
                                    }
                                  >
                                    {po.approvalStatus}
                                  </Badge>
                                )}
                                {po.attachmentUrl && (
                                  <Button asChild variant="outline" size="xs">
                                    <a href={po.attachmentUrl} target="_blank" rel="noreferrer">
                                      <Paperclip className="h-3 w-3" /> Doc
                                    </a>
                                  </Button>
                                )}
                              </div>
                            </td>
                            <td className="py-3 pr-3 font-mono text-muted-foreground">
                              {po.currency} @ ৳{(po.exchangeRatePoisha / 100).toFixed(2)}
                            </td>
                            <td className="py-3 pr-3 text-right font-mono">
                              {formatBdt(po.subtotalBdtPoisha)}
                            </td>
                            <td className="py-3 pr-3 text-right font-mono text-amber-700 dark:text-amber-400">
                              +{formatBdt(addon)}
                            </td>
                            <td className="py-3 pr-3 text-right font-mono font-extrabold text-foreground">
                              {formatBdt(po.totalLandedCostPoisha)}
                              {po.returnedPoisha && BigInt(po.returnedPoisha) > 0n && (
                                <p className="text-xs font-normal text-rose-600 dark:text-rose-400">
                                  Returned: −{formatBdt(po.returnedPoisha)}
                                </p>
                              )}
                            </td>
                            <td className="py-3 text-right">
                              <div className="flex justify-end gap-1.5">
                                {po.approvalStatus === 'PENDING_APPROVAL' && (
                                  <>
                                    <Button
                                      type="button"
                                      variant="brand"
                                      size="xs"
                                      disabled={submitting}
                                      onClick={() => void handleApprovePo(po)}
                                    >
                                      <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="xs"
                                      disabled={submitting}
                                      onClick={() => {
                                        setRejectPo(po);
                                        setRejectPoReason('');
                                      }}
                                    >
                                      <XCircle className="h-3.5 w-3.5 text-rose-600" /> Reject
                                    </Button>
                                  </>
                                )}
                                {(po.approvalStatus || 'APPROVED') === 'APPROVED' &&
                                  po.status !== 'RECEIVED' &&
                                  po.status !== 'CANCELLED' && (
                                    <Button
                                      type="button"
                                      size="xs"
                                      onClick={() => openReceiveGrn(po)}
                                    >
                                      Receive GRN
                                    </Button>
                                  )}
                                {(po.status === 'RECEIVED' ||
                                  po.status === 'PARTIAL_RECEIVED') && (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="xs"
                                    onClick={() => openReturnModal(po)}
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" /> Debit Note
                                  </Button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {tab === 'RETURNS' && (
          <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-foreground">
                  Purchase Return Debit Notes (Supplier Credit Adjustments)
                </h3>
                <p className="text-sm text-muted-foreground">
                  Deducts returned stock from warehouse batches and posts Dr 2000 Supplier AP / Cr Inventory.
                </p>
              </div>
              <Badge variant="outline">{returnsList.length} Debit Note(s)</Badge>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="py-2.5 pr-3">Debit Note # / Date</th>
                    <th className="py-2.5 pr-3">PO # / Supplier</th>
                    <th className="py-2.5 pr-3">Returned Items &amp; Reason</th>
                    <th className="py-2.5 text-right">Supplier Credit (AP ↓)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {returnsList.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-muted-foreground">
                        No Purchase Return Debit Notes posted yet. Click &ldquo;Debit Note&rdquo; on a received PO to return defective goods.
                      </td>
                    </tr>
                  ) : (
                    returnsList.map((r) => (
                      <tr key={r.id}>
                        <td className="py-3 pr-3 font-mono">
                          <p className="font-bold text-teal-700 dark:text-teal-400">{r.returnNumber}</p>
                          <p className="text-xs text-muted-foreground">
                            {new Date(r.returnDate).toLocaleDateString()}
                          </p>
                        </td>
                        <td className="py-3 pr-3">
                          <p className="font-semibold text-foreground">{r.supplier.name}</p>
                          <p className="font-mono text-xs text-muted-foreground">{r.purchaseOrder.poNumber}</p>
                        </td>
                        <td className="py-3 pr-3">
                          <p className="text-foreground">{r.reason}</p>
                          <p className="font-mono text-xs text-muted-foreground">
                            {r.items
                              .map((it) => `${it.variant.sku} ×${it.quantityReturned}`)
                              .join(', ')}
                          </p>
                        </td>
                        <td className="py-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400">
                          {formatBdt(r.totalCreditPoisha)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'SUPPLIERS' && (
          <div className="space-y-4">
            <div className="space-y-4">
              {paySupplier && (
                <form
                  onSubmit={handleRecordPayment}
                  className="flex flex-wrap items-center gap-2.5 rounded-xl border-2 border-teal-500 bg-teal-50/50 p-4 text-sm dark:bg-teal-950/30"
                >
                  <Wallet className="h-5 w-5 text-teal-700 dark:text-teal-400" />
                  <span className="font-bold text-foreground">Pay {paySupplier.name}:</span>
                  <Input
                    required
                    type="number"
                    min={1}
                    step="0.01"
                    value={payAmountBdt}
                    onChange={(e) => setPayAmountBdt(e.target.value)}
                    placeholder="Amount (৳)"
                    className="h-9 w-36"
                  />
                  <AppSelect
                    value={payAccount}
                    onValueChange={setPayAccount}
                    options={[
                      { value: '1010', label: '1010 Bank' },
                      { value: '1000', label: '1000 Cash' },
                      { value: '1020', label: '1020 MFS' },
                    ]}
                    triggerClassName="w-36 h-9"
                  />
                  <Input
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="Ref / Trx ID"
                    className="h-9 w-40"
                  />
                  <Button type="submit" variant="brand" size="sm" disabled={submitting}>
                    Post Payment
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setPaySupplier(null)}
                  >
                    Cancel
                  </Button>
                </form>
              )}

              <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
                <h3 className="mb-3 text-base font-bold text-foreground">
                  Supplier Accounts Payable Ledger
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="py-2.5 pr-3">Supplier</th>
                        <th className="py-2.5 pr-3 text-right">Billed (GRNs)</th>
                        <th className="py-2.5 pr-3 text-right">Paid</th>
                        <th className="py-2.5 pr-3 text-right">Outstanding AP</th>
                        <th className="py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {suppliers.map((s) => (
                        <tr key={s.id} className="hover:bg-muted/40">
                          <td className="py-3 pr-3">
                            <p className="font-bold text-foreground">{s.name}</p>
                            <p className="text-sm text-muted-foreground">
                              {s.code} · {s.country} ({s.currency})
                            </p>
                          </td>
                          <td className="py-3 pr-3 text-right font-mono">
                            {formatBdt(s.totalBilledPoisha)}
                          </td>
                          <td className="py-3 pr-3 text-right font-mono text-teal-700 dark:text-teal-400">
                            {formatBdt(s.totalPaidPoisha)}
                          </td>
                          <td className="py-3 pr-3 text-right font-mono font-bold text-rose-700 dark:text-rose-400">
                            {formatBdt(s.outstandingPayablePoisha)}
                          </td>
                          <td className="py-3 text-right">
                            <Button
                              type="button"
                              size="xs"
                              onClick={() => setPaySupplier(s)}
                            >
                              Record Payment
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'HISTORY' && (
          <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <div className="mb-3 flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-teal-600" />
              <h3 className="text-base font-bold text-foreground">
                Raw Material &amp; Import Landed Cost Inflation Tracker
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="py-2.5 pr-3">Product / SKU</th>
                    <th className="py-2.5 pr-3 text-right">Latest Landed Cost</th>
                    <th className="py-2.5 pr-3 text-right">Previous Cost</th>
                    <th className="py-2.5 pr-3 text-right">Inflation / Delta</th>
                    <th className="py-2.5">Recent POs</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {history.map((h) => (
                    <tr key={h.variantId} className="hover:bg-muted/40">
                      <td className="py-3 pr-3">
                        <p className="font-bold text-foreground">{h.productName}</p>
                        <p className="font-mono text-sm text-muted-foreground">{h.sku}</p>
                      </td>
                      <td className="py-3 pr-3 text-right font-mono font-bold text-foreground">
                        {formatBdt(h.latestUnitCostPoisha, { showDecimals: true })}
                      </td>
                      <td className="py-3 pr-3 text-right font-mono text-muted-foreground">
                        {h.previousUnitCostPoisha
                          ? formatBdt(h.previousUnitCostPoisha, { showDecimals: true })
                          : '—'}
                      </td>
                      <td className="py-3 pr-3 text-right font-mono font-bold">
                        {h.priceChangePct !== null ? (
                          <span
                            className={
                              h.priceChangePct > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'
                            }
                          >
                            {h.priceChangePct > 0 ? '+' : ''}
                            {h.priceChangePct.toFixed(2)}%
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3 text-sm text-muted-foreground">
                        {h.history
                          .slice(0, 3)
                          .map((x) => `${x.poNumber} (${formatBdt(x.finalLandedUnitCostPoisha)})`)
                          .join(' → ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* SlideOver 1: Create Purchase Order */}
      <SlideOver
        open={poDrawerOpen}
        onClose={() => setPoDrawerOpen(false)}
        title="Create Purchase Order (BDT / CNY / USD)"
        subtitle="Allocates freight, customs & local carrying onto landed SKU batch cost."
        width="2xl"
      >
        <form onSubmit={handleCreatePo} className="space-y-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label className="mb-1.5 flex items-center gap-1.5">
                <Globe className="h-4 w-4 text-teal-600" />
                Supplier *
              </Label>
              <AppSelect
                value={poSupplierId}
                onValueChange={(val) => {
                  setPoSupplierId(val);
                  const sup = suppliers.find((s) => s.id === val);
                  if (sup) {
                    setPoCurrency(sup.currency);
                    setPoRate(sup.currency === 'CNY' ? 17.5 : sup.currency === 'USD' ? 122 : 1);
                  }
                }}
                options={[
                  { value: '', label: 'Select supplier (or click + Add Supplier)...' },
                  ...suppliers.map((s) => ({
                    value: s.id,
                    label: `${s.name} (${s.country} · ${s.currency})`,
                  })),
                ]}
              />
            </div>

            <div>
              <Label className="mb-1.5 block">Currency</Label>
              <AppSelect
                value={poCurrency}
                onValueChange={(val) => {
                  const c = val as 'BDT' | 'USD' | 'CNY';
                  setPoCurrency(c);
                  setPoRate(c === 'CNY' ? 17.5 : c === 'USD' ? 122 : 1);
                }}
                options={[
                  { value: 'BDT', label: 'BDT (৳)' },
                  { value: 'CNY', label: 'CNY (¥ 1688/China)' },
                  { value: 'USD', label: 'USD ($)' },
                ]}
              />
            </div>

            <div>
              <Label className="mb-1.5 block">FX Rate (৳ / 1 {poCurrency})</Label>
              <Input
                type="number"
                step="0.01"
                min={0.01}
                disabled={poCurrency === 'BDT'}
                value={poRate}
                onChange={(e) => setPoRate(Number(e.target.value))}
              />
            </div>

            <div>
              <Label className="mb-1.5 block">Landed Split Method</Label>
              <AppSelect
                value={allocMethod}
                onValueChange={(val) =>
                  setAllocMethod(val as 'VALUE' | 'WEIGHT' | 'QUANTITY')
                }
                options={[
                  { value: 'VALUE', label: 'By Value (৳)' },
                  { value: 'WEIGHT', label: 'By Weight (g)' },
                  { value: 'QUANTITY', label: 'By Quantity' },
                ]}
              />
            </div>

            <div>
              <Label className="mb-1.5 block">Freight/Customs Paid By</Label>
              <AppSelect
                value={landedPayAcct}
                onValueChange={setLandedPayAcct}
                options={[
                  { value: '1010', label: '1010 Bank' },
                  { value: '1000', label: '1000 Cash' },
                  { value: '2000', label: '2000 Supplier AP' },
                ]}
              />
            </div>
          </div>

          <div className="grid gap-3 rounded-lg border border-border bg-muted/40 p-3.5 sm:grid-cols-3">
            <div>
              <Label className="mb-1.5 block text-xs text-muted-foreground">
                Air/Sea Freight (৳ BDT)
              </Label>
              <Input
                type="number"
                min={0}
                value={freightBdt}
                onChange={(e) => setFreightBdt(Number(e.target.value))}
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs text-muted-foreground">
                Customs / CNF Duty (৳ BDT)
              </Label>
              <Input
                type="number"
                min={0}
                value={customsBdt}
                onChange={(e) => setCustomsBdt(Number(e.target.value))}
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs text-muted-foreground">
                Local Carrying (৳ BDT)
              </Label>
              <Input
                type="number"
                min={0}
                value={carryingBdt}
                onChange={(e) => setCarryingBdt(Number(e.target.value))}
              />
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-foreground">PO Line Items</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setPoItems((prev) => [
                    ...prev,
                    { variantId: '', quantityOrdered: 50, unitPriceForeign: 100, weightGrams: 0, expiresAt: '' },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" /> Add SKU Line
              </Button>
            </div>
            {poItems.map((line, idx) => (
              <div key={idx} className="grid items-center gap-2 sm:grid-cols-12">
                <div className="sm:col-span-5">
                  <AppSelect
                    value={line.variantId}
                    onValueChange={(val) =>
                      setPoItems((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, variantId: val } : l)),
                      )
                    }
                    options={[
                      { value: '', label: 'Select SKU / Raw Material...' },
                      ...variants.map((v) => ({
                        value: v.id,
                        label: `${v.productName} (${v.sku} · ${v.variantName})`,
                      })),
                    ]}
                  />
                </div>
                <Input
                  type="number"
                  min={1}
                  value={line.quantityOrdered}
                  onChange={(e) =>
                    setPoItems((prev) =>
                      prev.map((l, i) =>
                        i === idx ? { ...l, quantityOrdered: Number(e.target.value) } : l,
                      ),
                    )
                  }
                  placeholder="Qty"
                  className="sm:col-span-2"
                />
                <Input
                  type="number"
                  step="0.01"
                  min={0}
                  value={line.unitPriceForeign}
                  onChange={(e) =>
                    setPoItems((prev) =>
                      prev.map((l, i) =>
                        i === idx ? { ...l, unitPriceForeign: Number(e.target.value) } : l,
                      ),
                    )
                  }
                  placeholder={`Price (${poCurrency})`}
                  className="sm:col-span-2"
                />
                <Input
                  type="number"
                  min={0}
                  value={line.weightGrams}
                  onChange={(e) =>
                    setPoItems((prev) =>
                      prev.map((l, i) =>
                        i === idx ? { ...l, weightGrams: Number(e.target.value) } : l,
                      ),
                    )
                  }
                  placeholder="Weight (g)"
                  className="sm:col-span-2"
                />
                <div className="flex items-center justify-end sm:col-span-1">
                  {poItems.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() =>
                        setPoItems((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-rose-500 hover:bg-rose-50 hover:text-rose-700"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
            <Label className="flex items-center gap-1.5 text-xs font-semibold">
              <Upload className="h-3.5 w-3.5" /> Supplier Invoice / Quotation Attachment
            </Label>
            <Input
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              disabled={poUploading}
              onChange={handlePoFileChange}
            />
            <Input
              value={poAttachmentUrl}
              onChange={(e) => setPoAttachmentUrl(e.target.value)}
              placeholder="Or paste document URL (https://...)"
              className="font-mono text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPoDrawerOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting || poUploading}>
              {submitting ? 'Creating PO...' : 'Create Purchase Order'}
            </Button>
          </div>
        </form>
      </SlideOver>

      {/* SlideOver 2: Register Supplier */}
      <SlideOver
        open={supplierDrawerOpen}
        onClose={() => setSupplierDrawerOpen(false)}
        title="Register Supplier"
        subtitle="Add local BDT or foreign CNY/USD factory with opening Accounts Payable."
        width="md"
      >
        <form onSubmit={handleCreateSupplier} className="space-y-4 text-sm">
          <Input
            required
            value={supName}
            onChange={(e) => setSupName(e.target.value)}
            placeholder="Supplier / Factory Name *"
          />
          <Input
            value={supPhone}
            onChange={(e) => setSupPhone(e.target.value)}
            placeholder="Phone / WeChat / WhatsApp"
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              value={supCountry}
              onChange={(e) => setSupCountry(e.target.value)}
              placeholder="Country"
            />
            <AppSelect
              value={supCurrency}
              onValueChange={(val) =>
                setSupCurrency(val as 'BDT' | 'USD' | 'CNY')
              }
              options={[
                { value: 'BDT', label: 'BDT' },
                { value: 'CNY', label: 'CNY (China)' },
                { value: 'USD', label: 'USD' },
              ]}
            />
          </div>
          <div>
            <Label className="mb-1.5 block">Opening Payable (৳)</Label>
            <Input
              type="number"
              min={0}
              value={supOpeningBdt}
              onChange={(e) => setSupOpeningBdt(Number(e.target.value))}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setSupplierDrawerOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting}>
              {submitting ? 'Saving...' : 'Save Supplier'}
            </Button>
          </div>
        </form>
      </SlideOver>

      {/* Reject PO Modal */}
      <Modal
        open={Boolean(rejectPo)}
        onClose={() => setRejectPo(null)}
        title={rejectPo ? `Reject Purchase Order — ${rejectPo.poNumber}` : 'Reject PO'}
        size="sm"
      >
        <form onSubmit={handleRejectPoSubmit} className="space-y-3 text-sm">
          <Input
            required
            placeholder="Reason for rejecting PO *"
            value={rejectPoReason}
            onChange={(e) => setRejectPoReason(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setRejectPo(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={submitting}>
              Reject PO
            </Button>
          </div>
        </form>
      </Modal>

      {/* Purchase Return Debit Note Modal */}
      <Modal
        open={Boolean(returnPo)}
        onClose={() => setReturnPo(null)}
        title={returnPo ? `Issue Purchase Return Debit Note — ${returnPo.poNumber}` : 'Debit Note'}
        subtitle="Deducts returned stock from warehouse and reduces Supplier Accounts Payable (Dr 2000 / Cr Inventory)."
        size="md"
      >
        <form onSubmit={handleSubmitPurchaseReturn} className="space-y-3 text-sm">
          <div>
            <Label className="mb-1 block">Return Reason *</Label>
            <Input
              required
              placeholder="e.g. Defective metal sheets / wrong gauge delivered"
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label className="block">Items to Return (Display Units)</Label>
            {returnLines.map((line, idx) => (
              <div
                key={line.variantId}
                className="grid grid-cols-12 items-center gap-2 rounded-lg border border-border p-2.5"
              >
                <div className="col-span-6 text-xs font-semibold text-foreground">
                  {line.label}
                </div>
                <div className="col-span-3">
                  <Label className="text-[11px]">Return Qty</Label>
                  <Input
                    type="number"
                    step="0.01"
                    min={0}
                    value={line.quantityReturned}
                    onChange={(e) =>
                      setReturnLines((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? { ...row, quantityReturned: Number(e.target.value) }
                            : row,
                        ),
                      )
                    }
                    className="h-8 font-mono"
                  />
                </div>
                <div className="col-span-3">
                  <Label className="text-[11px]">Unit Credit (৳)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    min={0}
                    value={line.unitCreditBdt}
                    onChange={(e) =>
                      setReturnLines((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? { ...row, unitCreditBdt: Number(e.target.value) }
                            : row,
                        ),
                      )
                    }
                    className="h-8 font-mono"
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setReturnPo(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting}>
              {submitting ? 'Posting...' : 'Post Debit Note'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* UX-2: 1-Screen Simple BD Quick Purchase SlideOver */}
      <SlideOver
        open={quickOpen}
        onClose={() => setQuickOpen(false)}
        title="Quick Purchase — Buy & Track Due (ক্রয় ও বাকি)"
        subtitle="1-step purchase: adds stock to warehouse, logs Paid Now, and automatically tracks remaining Supplier Due (বাকি)."
        width="xl"
      >
        <form onSubmit={handleQuickPurchase} className="space-y-4 text-sm">
          <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-3">
            <Label className="block font-bold">1. Who did you buy from? (Supplier / মহাজন)</Label>
            <AppSelect
              value={qpSupplierMode}
              onValueChange={setQpSupplierMode}
              options={[
                { value: '__NEW__', label: '+ New / Walk-in Supplier (Type Name)' },
                ...suppliers.map((s) => ({
                  value: s.id,
                  label: `${s.name}${s.phone ? ` (${s.phone})` : ''}`,
                })),
              ]}
            />
            {qpSupplierMode === '__NEW__' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  placeholder="Supplier Name (e.g. Bogura Steel House)"
                  value={qpNewSupName}
                  onChange={(e) => setQpNewSupName(e.target.value)}
                />
                <Input
                  placeholder="Phone (Optional, e.g. 017XXXXXXXX)"
                  value={qpNewSupPhone}
                  onChange={(e) => setQpNewSupPhone(e.target.value)}
                  className="font-mono"
                />
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <Label className="font-bold">2. What did you buy? (Items &amp; Total Bill)</Label>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() =>
                  setQpItems((prev) => [
                    ...prev,
                    { variantId: '', quantity: '1', buyInPacks: false, lineTotalBdt: '' },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" /> Add Row
              </Button>
            </div>

            {qpItems.map((row, idx) => {
              const selectedVar = variants.find((v) => v.id === row.variantId);
              const hasPacks = (selectedVar?.purchaseUnitMultiplier ?? 1) > 1;
              const mult = row.buyInPacks && hasPacks ? (selectedVar?.purchaseUnitMultiplier ?? 1) : 1;
              const totalBase = Math.max(1, Math.round(Number(row.quantity || 0) * mult));
              const perUnitPreview =
                Number(row.lineTotalBdt || 0) > 0 && totalBase > 0
                  ? (Number(row.lineTotalBdt) / totalBase).toFixed(2)
                  : null;

              return (
                <div
                  key={idx}
                  className="space-y-2 rounded-xl border border-border bg-card p-3"
                >
                  <div className="grid gap-2 sm:grid-cols-12">
                    <div className="sm:col-span-6">
                      <Label className="mb-1 block text-xs">Product / Raw Material *</Label>
                      <AppSelect
                        value={row.variantId}
                        onValueChange={(v) => {
                          const found = variants.find((x) => x.id === v);
                          setQpItems((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? {
                                    ...r,
                                    variantId: v,
                                    buyInPacks: (found?.purchaseUnitMultiplier ?? 1) > 1,
                                  }
                                : r,
                            ),
                          );
                        }}
                        placeholder="Select item..."
                        options={variants.map((v) => ({
                          value: v.id,
                          label: `${v.productName} (${v.sku})${v.stockUnit ? ` [${v.stockUnit}]` : ''}`,
                        }))}
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <Label className="mb-1 block text-xs">
                        Qty ({row.buyInPacks && selectedVar?.purchaseUnit ? selectedVar.purchaseUnit : selectedVar?.stockUnit || 'pcs'}) *
                      </Label>
                      <Input
                        type="number"
                        step="0.01"
                        min={0.01}
                        required
                        value={row.quantity}
                        onChange={(e) =>
                          setQpItems((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, quantity: e.target.value } : r,
                            ),
                          )
                        }
                        className="font-mono"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <Label className="mb-1 block text-xs">Total Bill (৳) *</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min={0}
                        required
                        placeholder="e.g. 60000"
                        value={row.lineTotalBdt}
                        onChange={(e) =>
                          setQpItems((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, lineTotalBdt: e.target.value } : r,
                            ),
                          )
                        }
                        className="font-mono font-bold"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <div className="flex items-center gap-3">
                      {hasPacks && (
                        <div className="flex items-center gap-1.5">
                          <Switch
                            checked={row.buyInPacks}
                            onCheckedChange={(v) =>
                              setQpItems((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, buyInPacks: Boolean(v) } : r,
                                ),
                              )
                            }
                          />
                          <span>
                            Buy in {selectedVar?.purchaseUnit || 'packs'} (×
                            {selectedVar?.purchaseUnitMultiplier} {selectedVar?.stockUnit})
                          </span>
                        </div>
                      )}
                      {perUnitPreview && (
                        <span className="font-mono text-teal-700 dark:text-teal-400">
                          = {totalBase} {selectedVar?.stockUnit || 'pcs'} @ ৳{perUnitPreview}/
                          {selectedVar?.stockUnit || 'unit'}
                        </span>
                      )}
                    </div>
                    {qpItems.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() =>
                          setQpItems((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Remove
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4 dark:border-teal-900 dark:bg-teal-950/25 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-bold text-foreground">3. Payment &amp; Due (নগদ / বাকি)</span>
              <span className="font-mono text-lg font-extrabold text-foreground">
                Bill: ৳{qpGrandTotalBdt.toLocaleString()}
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label className="mb-1 block text-xs">Paid Right Now (৳)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min={0}
                  max={qpGrandTotalBdt || undefined}
                  placeholder="0 for full Baki / Due"
                  value={qpPaidNowBdt}
                  onChange={(e) => setQpPaidNowBdt(e.target.value)}
                  className="font-mono font-bold"
                />
                <div className="mt-1.5 flex gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => setQpPaidNowBdt(String(qpGrandTotalBdt))}
                  >
                    Full Paid
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => setQpPaidNowBdt(String(Math.round(qpGrandTotalBdt / 2)))}
                  >
                    Half
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => setQpPaidNowBdt('0')}
                  >
                    Full Due (বাকি)
                  </Button>
                </div>
              </div>
              <div>
                <Label className="mb-1 block text-xs">Paid From</Label>
                <AppSelect
                  value={qpPayAcct}
                  onValueChange={setQpPayAcct}
                  options={[
                    { value: '1000', label: 'Cash in Hand (ক্যাশ)' },
                    { value: '1010', label: 'Bank Account (ব্যাংক)' },
                    { value: '1020', label: 'bKash / Nagad / MFS' },
                  ]}
                />
                <div className="mt-2 flex items-center justify-between rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs">
                  <span className="text-muted-foreground">Remaining Due (বাকি):</span>
                  <strong className="font-mono text-amber-700 dark:text-amber-400">
                    ৳{qpDueBdt.toLocaleString()}
                  </strong>
                </div>
              </div>
            </div>
            <Input
              placeholder="Optional note / memo bill number..."
              value={qpNote}
              onChange={(e) => setQpNote(e.target.value)}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setQuickOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting}>
              {submitting ? 'Saving Purchase...' : 'Save Purchase & Add Stock'}
            </Button>
          </div>
        </form>
      </SlideOver>
    </AppShell>
  );
}
