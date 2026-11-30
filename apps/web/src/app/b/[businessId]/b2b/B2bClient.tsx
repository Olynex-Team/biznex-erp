'use client';

import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Download,
  FileText,
  Handshake,
  Plus,
  Printer,
  Trash2,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt, poishaToBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import {
  AppSelect,
  Badge,
  Button,
  Checkbox,
  Input,
  Label,
  PageHeader,
  SlideOver,
  StatusBadge,
  Tabs,
  TabsList,
  TabsTrigger,
  exportToCsv,
} from '@/components/ui';
import { apiRequest } from '@/lib/api';

interface DealerRow {
  id: string;
  code: string;
  businessName: string;
  contactName?: string | null;
  phone: string;
  address?: string | null;
  district?: string | null;
  creditLimitPoisha: string;
  discountBps: number;
  totalBilledPoisha: string;
  totalCollectedPoisha: string;
  outstandingReceivablePoisha: string;
  creditAvailablePoisha: string | null;
  isOverCreditLimit: boolean;
  challanCount: number;
}

interface ChallanRow {
  id: string;
  challanNumber: string;
  challanDate: string;
  dueDate?: string | null;
  status: string;
  subtotalPoisha: string;
  discountPoisha: string;
  totalPoisha: string;
  paidPoisha: string;
  note?: string | null;
  dealer: {
    id: string;
    code: string;
    businessName: string;
    contactName?: string | null;
    phone: string;
    address?: string | null;
    district?: string | null;
  };
  business: { name: string; phone?: string | null; address?: string | null };
  items: Array<{
    id: string;
    sku: string;
    title: string;
    quantity: number;
    unitPricePoisha: string;
    lineTotalPoisha: string;
  }>;
}

interface DealerLedgerData {
  dealer: {
    code: string;
    businessName: string;
    phone: string;
    creditLimitPoisha: string;
  };
  openingBalancePoisha: string;
  closingBalancePoisha: string;
  rows: Array<{
    id: string;
    date: string;
    type: 'CHALLAN' | 'PAYMENT';
    reference: string;
    description: string;
    debitPoisha: string;
    creditPoisha: string;
    runningBalancePoisha: string;
  }>;
}

interface VariantOption {
  id: string;
  sku: string;
  productName: string;
  variantName: string;
  wholesalePricePoisha: string;
}

export function B2bClient({ businessId }: { businessId: string }) {
  const [tab, setTab] = useState<'CHALLANS' | 'DEALERS' | 'LEDGER'>('CHALLANS');
  const [dealers, setDealers] = useState<DealerRow[]>([]);
  const [challans, setChallans] = useState<ChallanRow[]>([]);
  const [variants, setVariants] = useState<VariantOption[]>([]);
  const [activeLedger, setActiveLedger] = useState<DealerLedgerData | null>(null);
  const [printingChallan, setPrintingChallan] = useState<ChallanRow | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [dealerDrawerOpen, setDealerDrawerOpen] = useState(false);
  const [challanDrawerOpen, setChallanDrawerOpen] = useState(false);

  // New Dealer Form
  const [businessName, setBusinessName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [district, setDistrict] = useState('');
  const [address, setAddress] = useState('');
  const [creditLimitBdt, setCreditLimitBdt] = useState(200000);
  const [openingBalanceBdt, setOpeningBalanceBdt] = useState(0);
  const [discountPct, setDiscountPct] = useState(0);

  // New Challan Form
  const [selDealerId, setSelDealerId] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [discountBdt, setDiscountBdt] = useState(0);
  const [advancePaidBdt, setAdvancePaidBdt] = useState(0);
  const [payAcct, setPayAcct] = useState('1010');
  const [overrideCredit, setOverrideCredit] = useState(false);
  const [challanItems, setChallanItems] = useState<
    Array<{ variantId: string; quantity: number; unitPriceBdt: string }>
  >([{ variantId: '', quantity: 10, unitPriceBdt: '' }]);

  // Collection Receipt Form
  const [collectDealer, setCollectDealer] = useState<DealerRow | null>(null);
  const [collectAmtBdt, setCollectAmtBdt] = useState('');
  const [collectAcct, setCollectAcct] = useState('1010');
  const [collectRef, setCollectRef] = useState('');

  async function load() {
    try {
      const [d, c, prods] = await Promise.all([
        apiRequest<DealerRow[]>(`/businesses/${businessId}/b2b/dealers`),
        apiRequest<ChallanRow[]>(`/businesses/${businessId}/b2b/challans`),
        apiRequest<
          Array<{
            name: string;
            variants: Array<{
              id: string;
              sku: string;
              variantName: string;
              wholesalePricePoisha: string;
            }>;
          }>
        >(`/businesses/${businessId}/catalog/products`),
      ]);
      setDealers(d);
      setChallans(c);
      const flat: VariantOption[] = [];
      for (const p of prods) {
        for (const v of p.variants) {
          flat.push({
            id: v.id,
            sku: v.sku,
            productName: p.name,
            variantName: v.variantName,
            wholesalePricePoisha: v.wholesalePricePoisha,
          });
        }
      }
      setVariants(flat);
      if (!selDealerId && d[0]) setSelDealerId(d[0].id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load B2B module');
    }
  }

  useEffect(() => {
    load();
  }, [businessId]);

  async function handleCreateDealer(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/b2b/dealers`, {
        method: 'POST',
        body: {
          businessName,
          contactName: contactName || undefined,
          phone,
          district: district || undefined,
          address: address || undefined,
          creditLimitBdt: Number(creditLimitBdt || 0),
          openingBalanceBdt: Number(openingBalanceBdt || 0),
          discountBps: Math.round(Number(discountPct || 0) * 100),
        },
      });
      toast.success('B2B Dealer registered');
      setBusinessName('');
      setContactName('');
      setPhone('');
      setAddress('');
      setDealerDrawerOpen(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create dealer');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateChallan(e: React.FormEvent) {
    e.preventDefault();
    const valid = challanItems.filter((i) => i.variantId);
    if (!selDealerId || valid.length === 0) {
      return toast.error('Select a dealer and at least one SKU');
    }
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/b2b/challans`, {
        method: 'POST',
        body: {
          dealerId: selDealerId,
          dueDate: dueDate || undefined,
          discountBdt: Number(discountBdt || 0),
          advancePaidBdt: Number(advancePaidBdt || 0),
          paymentAccountCode: payAcct,
          overrideCreditLimit: overrideCredit,
          items: valid.map((i) => ({
            variantId: i.variantId,
            quantity: Number(i.quantity),
            unitPriceBdt: i.unitPriceBdt !== '' ? Number(i.unitPriceBdt) : undefined,
          })),
        },
      });
      toast.success('Delivery Challan issued — stock deducted & B2B Receivable posted!');
      setDiscountBdt(0);
      setAdvancePaidBdt(0);
      setChallanItems([{ variantId: '', quantity: 10, unitPriceBdt: '' }]);
      setChallanDrawerOpen(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to issue challan');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecordCollection(e: React.FormEvent) {
    e.preventDefault();
    if (!collectDealer) return;
    setSubmitting(true);
    try {
      await apiRequest(
        `/businesses/${businessId}/b2b/dealers/${collectDealer.id}/payments`,
        {
          method: 'POST',
          body: {
            amountBdt: Number(collectAmtBdt),
            paymentAccountCode: collectAcct,
            referenceNo: collectRef || undefined,
          },
        },
      );
      toast.success('B2B payment receipt posted (Dr Cash/Bank / Cr 1110 B2B Receivable)');
      setCollectDealer(null);
      setCollectAmtBdt('');
      setCollectRef('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Payment failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function openLedger(dealerId: string) {
    try {
      const data = await apiRequest<DealerLedgerData>(
        `/businesses/${businessId}/b2b/dealers/${dealerId}/ledger`,
      );
      setActiveLedger(data);
      setTab('LEDGER');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load dealer ledger');
    }
  }

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-6">
        <div className="print:hidden">
          <PageHeader
            title="Wholesale & B2B Dealers — Credit Ledgers & Delivery Challans"
            subtitle="Custom dealer discount tiers, enforced credit limits, FEFO/FIFO stock deduction, Bangla-safe Delivery Challans & AR collections."
            actions={
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    exportToCsv(
                      'b2b-dealers.csv',
                      ['Code', 'Business Name', 'Phone', 'District', 'Total Billed (BDT)', 'Collected (BDT)', 'Outstanding (BDT)', 'Credit Limit (BDT)'],
                      dealers.map((d) => [
                        d.code,
                        d.businessName,
                        d.phone,
                        d.district || '',
                        poishaToBdt(d.totalBilledPoisha),
                        poishaToBdt(d.totalCollectedPoisha),
                        poishaToBdt(d.outstandingReceivablePoisha),
                        poishaToBdt(d.creditLimitPoisha),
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
                  onClick={() => setDealerDrawerOpen(true)}
                >
                  <Handshake className="h-3.5 w-3.5" />
                  <span>Add Dealer</span>
                </Button>
                <Button
                  type="button"
                  variant="brand"
                  size="sm"
                  onClick={() => setChallanDrawerOpen(true)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>New Challan</span>
                </Button>
                <Tabs
                  value={tab}
                  onValueChange={(v) => setTab(v as 'CHALLANS' | 'DEALERS' | 'LEDGER')}
                >
                  <TabsList>
                    <TabsTrigger value="CHALLANS">Delivery Challans ({challans.length})</TabsTrigger>
                    <TabsTrigger value="DEALERS">Dealers &amp; Credit ({dealers.length})</TabsTrigger>
                    <TabsTrigger value="LEDGER">Dealer Statement</TabsTrigger>
                  </TabsList>
                </Tabs>
              </>
            }
          />
        </div>

        {/* Printable Delivery Challan Sheet */}
        {printingChallan && (
          <div className="rounded-xl border-2 border-slate-900 bg-white p-8 text-slate-900 shadow-md">
            <div className="mb-4 flex items-center justify-between print:hidden">
              <span className="text-sm font-bold text-teal-700">
                Print Preview (A4 Delivery Challan &amp; Wholesale Invoice — Bangla Unicode Ready)
              </span>
              <div className="flex gap-2">
                <Button type="button" size="sm" onClick={() => window.print()}>
                  <Printer className="h-4 w-4" /> Print / Save PDF
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setPrintingChallan(null)}
                >
                  Close
                </Button>
              </div>
            </div>

            <div className="flex justify-between border-b-2 border-slate-900 pb-4">
              <div>
                <h1 className="text-xl font-extrabold text-slate-900">
                  {printingChallan.business.name}
                </h1>
                <p className="text-sm text-slate-600">
                  {printingChallan.business.address || 'Bangladesh'} · {printingChallan.business.phone || ''}
                </p>
              </div>
              <div className="text-right">
                <p className="text-sm font-extrabold uppercase tracking-wider text-slate-900">
                  DELIVERY CHALLAN / B2B INVOICE
                </p>
                <p className="font-mono text-sm font-bold text-teal-700">
                  {printingChallan.challanNumber}
                </p>
                <p className="text-xs text-slate-500">
                  Date: {new Date(printingChallan.challanDate).toLocaleDateString()}
                </p>
              </div>
            </div>

            <div className="my-4 rounded-lg bg-slate-50 p-3 text-sm">
              <p className="font-bold text-slate-900">
                Bill / Deliver To: {printingChallan.dealer.businessName} ({printingChallan.dealer.code})
              </p>
              <p className="text-slate-600">
                Phone: {printingChallan.dealer.phone}
                {printingChallan.dealer.address ? ` · ${printingChallan.dealer.address}` : ''}
                {printingChallan.dealer.district ? `, ${printingChallan.dealer.district}` : ''}
              </p>
            </div>

            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-300 text-xs uppercase text-slate-600">
                <tr>
                  <th className="py-2">SKU</th>
                  <th className="py-2">Description</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">Rate</th>
                  <th className="py-2 text-right">Line Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {printingChallan.items.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2 font-mono">{item.sku}</td>
                    <td className="py-2 font-semibold">{item.title}</td>
                    <td className="py-2 text-right font-mono">{item.quantity}</td>
                    <td className="py-2 text-right font-mono">{formatBdt(item.unitPricePoisha)}</td>
                    <td className="py-2 text-right font-mono font-bold">{formatBdt(item.lineTotalPoisha)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mt-4 flex justify-end border-t border-slate-300 pt-3 text-sm">
              <div className="w-72 space-y-1">
                <div className="flex justify-between">
                  <span>Subtotal:</span>
                  <span className="font-mono">{formatBdt(printingChallan.subtotalPoisha)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Discount:</span>
                  <span className="font-mono">−{formatBdt(printingChallan.discountPoisha)}</span>
                </div>
                <div className="flex justify-between border-t border-slate-300 pt-1 text-base font-extrabold">
                  <span>Net Invoice Total:</span>
                  <span className="font-mono">{formatBdt(printingChallan.totalPoisha)}</span>
                </div>
                <div className="flex justify-between text-teal-700">
                  <span>Paid / Advance:</span>
                  <span className="font-mono">{formatBdt(printingChallan.paidPoisha)}</span>
                </div>
                <div className="flex justify-between font-bold text-rose-700">
                  <span>Balance Due:</span>
                  <span className="font-mono">
                    {formatBdt(
                      BigInt(printingChallan.totalPoisha) - BigInt(printingChallan.paidPoisha),
                    )}
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-10 grid grid-cols-2 gap-8 pt-6 text-center text-xs text-slate-600">
              <div className="border-t border-slate-400 pt-2">Receiver Signature &amp; Seal</div>
              <div className="border-t border-slate-400 pt-2">Authorized Dispatch Signature</div>
            </div>
          </div>
        )}

        {/* TAB 1: DELIVERY CHALLANS */}
        {tab === 'CHALLANS' && (
          <div className="space-y-6 print:hidden">
            <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
              <h3 className="mb-3 text-base font-bold text-foreground">Issued Delivery Challans</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="py-2.5 pr-3">Challan # / Date</th>
                      <th className="py-2.5 pr-3">Dealer</th>
                      <th className="py-2.5 pr-3">Status</th>
                      <th className="py-2.5 pr-3 text-right">Total</th>
                      <th className="py-2.5 pr-3 text-right">Paid</th>
                      <th className="py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {challans.map((c) => (
                      <tr key={c.id} className="hover:bg-muted/40">
                        <td className="py-3 pr-3 font-mono">
                          <div className="font-bold text-foreground">{c.challanNumber}</div>
                          <div className="text-sm text-muted-foreground">
                            {new Date(c.challanDate).toLocaleDateString()}
                          </div>
                        </td>
                        <td className="py-3 pr-3">
                          <p className="font-bold text-foreground">{c.dealer.businessName}</p>
                          <p className="text-sm text-muted-foreground">{c.items.length} line(s)</p>
                        </td>
                        <td className="py-3 pr-3">
                          <StatusBadge status={c.status} />
                        </td>
                        <td className="py-3 pr-3 text-right font-mono font-bold">{formatBdt(c.totalPoisha)}</td>
                        <td className="py-3 pr-3 text-right font-mono text-teal-700 dark:text-teal-400">{formatBdt(c.paidPoisha)}</td>
                        <td className="py-3 text-right">
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            onClick={() => setPrintingChallan(c)}
                          >
                            <Printer className="h-3.5 w-3.5" /> Print Challan
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: DEALERS & CREDIT LIMITS */}
        {tab === 'DEALERS' && (
          <div className="space-y-4 print:hidden">
            <div className="space-y-4">
              {collectDealer && (
                <form
                  onSubmit={handleRecordCollection}
                  className="flex flex-wrap items-center gap-2.5 rounded-xl border-2 border-teal-500 bg-teal-50/50 p-4 text-sm dark:bg-teal-950/30"
                >
                  <Wallet className="h-5 w-5 text-teal-700 dark:text-teal-400" />
                  <span className="font-bold text-foreground">Collect from {collectDealer.businessName}:</span>
                  <Input
                    required
                    type="number"
                    min={1}
                    step="0.01"
                    value={collectAmtBdt}
                    onChange={(e) => setCollectAmtBdt(e.target.value)}
                    placeholder="Amount (৳)"
                    className="h-9 w-36"
                  />
                  <AppSelect
                    value={collectAcct}
                    onValueChange={setCollectAcct}
                    options={[
                      { value: '1010', label: '1010 Bank' },
                      { value: '1000', label: '1000 Cash' },
                      { value: '1020', label: '1020 MFS' },
                    ]}
                    triggerClassName="w-36 h-9"
                  />
                  <Input
                    value={collectRef}
                    onChange={(e) => setCollectRef(e.target.value)}
                    placeholder="Cheque / Ref"
                    className="h-9 w-40"
                  />
                  <Button type="submit" variant="brand" size="sm" disabled={submitting}>
                    Post Receipt
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setCollectDealer(null)}
                  >
                    Cancel
                  </Button>
                </form>
              )}

              <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
                <h3 className="mb-3 text-base font-bold text-foreground">B2B Dealer Accounts Receivable</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="py-2.5 pr-3">Dealer</th>
                        <th className="py-2.5 pr-3 text-right">Credit Limit</th>
                        <th className="py-2.5 pr-3 text-right">Billed / Paid</th>
                        <th className="py-2.5 pr-3 text-right">Receivable Due</th>
                        <th className="py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {dealers.map((d) => (
                        <tr key={d.id} className="hover:bg-muted/40">
                          <td className="py-3 pr-3">
                            <p className="font-bold text-foreground">{d.businessName}</p>
                            <p className="text-sm text-muted-foreground">
                              {d.code} · {d.phone} {d.district ? `· ${d.district}` : ''}
                            </p>
                          </td>
                          <td className="py-3 pr-3 text-right font-mono">
                            {BigInt(d.creditLimitPoisha) > 0n ? formatBdt(d.creditLimitPoisha) : 'Unlimited'}
                          </td>
                          <td className="py-3 pr-3 text-right font-mono text-sm text-muted-foreground">
                            <div>{formatBdt(d.totalBilledPoisha)}</div>
                            <div className="text-teal-700 dark:text-teal-400">{formatBdt(d.totalCollectedPoisha)}</div>
                          </td>
                          <td className={`py-3 pr-3 text-right font-mono font-extrabold ${d.isOverCreditLimit ? 'text-rose-700 dark:text-rose-400' : 'text-foreground'}`}>
                            {formatBdt(d.outstandingReceivablePoisha)}
                          </td>
                          <td className="py-3 text-right">
                            <div className="inline-flex gap-1.5">
                              <Button
                                type="button"
                                variant="brand"
                                size="xs"
                                onClick={() => setCollectDealer(d)}
                              >
                                Collect
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                onClick={() => openLedger(d.id)}
                              >
                                <BookOpen className="h-3.5 w-3.5" /> Statement
                              </Button>
                            </div>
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

        {/* TAB 3: DEALER STATEMENT OF ACCOUNT */}
        {tab === 'LEDGER' && (
          <div className="rounded-xl border border-border bg-card p-5 shadow-xs print:hidden">
            {!activeLedger ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Select a dealer from the Dealers tab and click &ldquo;Statement&rdquo; to view their running credit ledger.
              </p>
            ) : (
              <>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                  <div>
                    <h3 className="text-base font-extrabold text-foreground">
                      Statement of Account — {activeLedger.dealer.businessName} ({activeLedger.dealer.code})
                    </h3>
                    <p className="text-sm text-muted-foreground">
                      Opening Balance: {formatBdt(activeLedger.openingBalancePoisha)}
                    </p>
                  </div>
                  <Badge className="px-3 py-1 font-mono text-sm font-bold">
                    Closing Receivable: {formatBdt(activeLedger.closingBalancePoisha)}
                  </Badge>
                </div>
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="py-2.5 pr-3">Date</th>
                      <th className="py-2.5 pr-3">Ref</th>
                      <th className="py-2.5 pr-3">Description</th>
                      <th className="py-2.5 pr-3 text-right">Billed (Dr)</th>
                      <th className="py-2.5 pr-3 text-right">Paid (Cr)</th>
                      <th className="py-2.5 text-right">Running Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {activeLedger.rows.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2.5 pr-3 font-mono text-muted-foreground">
                          {new Date(r.date).toLocaleDateString()}
                        </td>
                        <td className="py-2.5 pr-3 font-mono font-bold">{r.reference}</td>
                        <td className="py-2.5 pr-3">{r.description}</td>
                        <td className="py-2.5 pr-3 text-right font-mono text-foreground">
                          {BigInt(r.debitPoisha) > 0n ? formatBdt(r.debitPoisha) : '—'}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono text-teal-700 dark:text-teal-400">
                          {BigInt(r.creditPoisha) > 0n ? formatBdt(r.creditPoisha) : '—'}
                        </td>
                        <td className="py-2.5 text-right font-mono font-bold">
                          {formatBdt(r.runningBalancePoisha)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>
        )}
      </div>

      {/* SlideOver 1: Issue Delivery Challan */}
      <SlideOver
        open={challanDrawerOpen}
        onClose={() => setChallanDrawerOpen(false)}
        title="Issue Wholesale Delivery Challan"
        subtitle="Deducts FEFO/FIFO stock and posts B2B Receivable (Dr 1110)."
        width="2xl"
      >
        <form onSubmit={handleCreateChallan} className="space-y-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label className="mb-1.5 flex items-center gap-1.5">
                <FileText className="h-4 w-4 text-teal-600" />
                B2B Dealer *
              </Label>
              <AppSelect
                value={selDealerId}
                onValueChange={setSelDealerId}
                options={[
                  { value: '', label: 'Select B2B Dealer...' },
                  ...dealers.map((d) => ({
                    value: d.id,
                    label: `${d.businessName} (${d.code}) · Due ${formatBdt(d.outstandingReceivablePoisha)}`,
                  })),
                ]}
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Due Date</Label>
              <Input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="mb-1.5 block">Advance (৳)</Label>
                <Input
                  type="number"
                  min={0}
                  value={advancePaidBdt}
                  onChange={(e) => setAdvancePaidBdt(Number(e.target.value))}
                />
              </div>
              <div>
                <Label className="mb-1.5 block">Discount (৳)</Label>
                <Input
                  type="number"
                  min={0}
                  value={discountBdt}
                  onChange={(e) => setDiscountBdt(Number(e.target.value))}
                />
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-foreground">
                Challan Items (Blank price auto-applies Wholesale Rate)
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setChallanItems((prev) => [
                    ...prev,
                    { variantId: '', quantity: 10, unitPriceBdt: '' },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" /> Add SKU
              </Button>
            </div>
            {challanItems.map((line, idx) => (
              <div key={idx} className="grid items-center gap-2 sm:grid-cols-12">
                <div className="sm:col-span-6">
                  <AppSelect
                    value={line.variantId}
                    onValueChange={(val) =>
                      setChallanItems((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, variantId: val } : l)),
                      )
                    }
                    options={[
                      { value: '', label: 'Select Product Variant...' },
                      ...variants.map((v) => ({
                        value: v.id,
                        label: `${v.productName} (${v.sku}) — ${formatBdt(v.wholesalePricePoisha)}`,
                      })),
                    ]}
                  />
                </div>
                <Input
                  type="number"
                  min={1}
                  value={line.quantity}
                  onChange={(e) =>
                    setChallanItems((prev) =>
                      prev.map((l, i) => (i === idx ? { ...l, quantity: Number(e.target.value) } : l)),
                    )
                  }
                  placeholder="Qty"
                  className="sm:col-span-2"
                />
                <Input
                  type="number"
                  step="0.01"
                  min={0}
                  value={line.unitPriceBdt}
                  onChange={(e) =>
                    setChallanItems((prev) =>
                      prev.map((l, i) => (i === idx ? { ...l, unitPriceBdt: e.target.value } : l)),
                    )
                  }
                  placeholder="Auto ৳"
                  className="sm:col-span-3"
                />
                <div className="flex items-center justify-end sm:col-span-1">
                  {challanItems.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() =>
                        setChallanItems((prev) => prev.filter((_, i) => i !== idx))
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

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex flex-wrap items-center gap-3">
              <AppSelect
                value={payAcct}
                onValueChange={setPayAcct}
                options={[
                  { value: '1010', label: 'Advance via 1010 Bank' },
                  { value: '1000', label: 'Advance via 1000 Cash' },
                  { value: '1020', label: 'Advance via 1020 MFS' },
                ]}
                triggerClassName="w-52"
              />
              <label className="flex cursor-pointer items-center gap-2 text-muted-foreground">
                <Checkbox
                  checked={overrideCredit}
                  onCheckedChange={(checked) => setOverrideCredit(checked === true)}
                />
                <span>Override Credit Limit</span>
              </label>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => setChallanDrawerOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="brand" disabled={submitting}>
                Issue Challan &amp; Deduct Stock
              </Button>
            </div>
          </div>
        </form>
      </SlideOver>

      {/* SlideOver 2: Register B2B Dealer */}
      <SlideOver
        open={dealerDrawerOpen}
        onClose={() => setDealerDrawerOpen(false)}
        title="Register B2B Dealer"
        subtitle="Set custom wholesale credit cap, discount percentage, and opening due."
        width="md"
      >
        <form onSubmit={handleCreateDealer} className="space-y-4 text-sm">
          <Input
            required
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
            placeholder="Dealer / Distributor Business Name *"
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              placeholder="Contact Person"
            />
            <Input
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Phone *"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              placeholder="District"
            />
            <Input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Shop / Godown Address"
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label className="mb-1.5 block text-xs">Credit Cap (৳)</Label>
              <Input
                type="number"
                min={0}
                value={creditLimitBdt}
                onChange={(e) => setCreditLimitBdt(Number(e.target.value))}
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Opening Due</Label>
              <Input
                type="number"
                min={0}
                value={openingBalanceBdt}
                onChange={(e) => setOpeningBalanceBdt(Number(e.target.value))}
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Disc (%)</Label>
              <Input
                type="number"
                min={0}
                max={50}
                value={discountPct}
                onChange={(e) => setDiscountPct(Number(e.target.value))}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setDealerDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting}>
              {submitting ? 'Saving...' : 'Save B2B Dealer'}
            </Button>
          </div>
        </form>
      </SlideOver>
    </AppShell>
  );
}
