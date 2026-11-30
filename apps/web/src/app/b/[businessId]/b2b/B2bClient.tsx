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
import { PageHeader, exportToCsv } from '@/components/ui';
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
                <button
                  type="button"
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
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" /> CSV
                </button>
                <div className="flex gap-1.5 rounded-lg border border-slate-200 bg-white p-1 text-xs font-bold">
                  {(
                    [
                      ['CHALLANS', `Delivery Challans (${challans.length})`],
                      ['DEALERS', `Dealers & Credit (${dealers.length})`],
                      ['LEDGER', 'Dealer Statement'],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setTab(k)}
                      className={`rounded-md px-3 py-1.5 ${
                        tab === k ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </>
            }
          />
        </div>

        {/* Printable Delivery Challan Sheet */}
        {printingChallan && (
          <div className="rounded-xl border-2 border-slate-900 bg-white p-8 shadow-md">
            <div className="mb-4 flex items-center justify-between print:hidden">
              <span className="text-xs font-bold text-teal-700">
                Print Preview (A4 Delivery Challan &amp; Wholesale Invoice — Bangla Unicode Ready)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-bold text-white"
                >
                  <Printer className="h-3.5 w-3.5" /> Print / Save PDF
                </button>
                <button
                  type="button"
                  onClick={() => setPrintingChallan(null)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="flex justify-between border-b-2 border-slate-900 pb-4">
              <div>
                <h1 className="text-xl font-extrabold text-slate-900">
                  {printingChallan.business.name}
                </h1>
                <p className="text-xs text-slate-600">
                  {printingChallan.business.address || 'Bangladesh'} · {printingChallan.business.phone || ''}
                </p>
              </div>
              <div className="text-right">
                <p className="text-sm font-extrabold uppercase tracking-wider text-slate-900">
                  DELIVERY CHALLAN / B2B INVOICE
                </p>
                <p className="font-mono text-xs font-bold text-teal-700">
                  {printingChallan.challanNumber}
                </p>
                <p className="text-xs text-slate-500">
                  Date: {new Date(printingChallan.challanDate).toLocaleDateString()}
                </p>
              </div>
            </div>

            <div className="my-4 rounded-lg bg-slate-50 p-3 text-xs">
              <p className="font-bold text-slate-900">
                Bill / Deliver To: {printingChallan.dealer.businessName} ({printingChallan.dealer.code})
              </p>
              <p className="text-slate-600">
                Phone: {printingChallan.dealer.phone}
                {printingChallan.dealer.address ? ` · ${printingChallan.dealer.address}` : ''}
                {printingChallan.dealer.district ? `, ${printingChallan.dealer.district}` : ''}
              </p>
            </div>

            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-300 text-slate-600">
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

            <div className="mt-4 flex justify-end border-t border-slate-300 pt-3 text-xs">
              <div className="w-64 space-y-1">
                <div className="flex justify-between">
                  <span>Subtotal:</span>
                  <span className="font-mono">{formatBdt(printingChallan.subtotalPoisha)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Discount:</span>
                  <span className="font-mono">−{formatBdt(printingChallan.discountPoisha)}</span>
                </div>
                <div className="flex justify-between border-t border-slate-300 pt-1 text-sm font-extrabold">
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
            <form
              onSubmit={handleCreateChallan}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs text-xs space-y-3"
            >
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-teal-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Issue New Wholesale Delivery Challan / B2B Credit Invoice
                </h3>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <label className="lg:col-span-2">
                  <span className="mb-1 block font-semibold">B2B Dealer *</span>
                  <select
                    required
                    value={selDealerId}
                    onChange={(e) => setSelDealerId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  >
                    <option value="">Select B2B Dealer...</option>
                    {dealers.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.businessName} ({d.code}) · Due {formatBdt(d.outstandingReceivablePoisha)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="mb-1 block font-semibold">Due Date</span>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </label>
                <label>
                  <span className="mb-1 block font-semibold">Advance Paid Now (৳)</span>
                  <input
                    type="number"
                    min={0}
                    value={advancePaidBdt}
                    onChange={(e) => setAdvancePaidBdt(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </label>
                <label>
                  <span className="mb-1 block font-semibold">Discount (৳)</span>
                  <input
                    type="number"
                    min={0}
                    value={discountBdt}
                    onChange={(e) => setDiscountBdt(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </label>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700">Challan Items (Leave Price blank to auto-apply Dealer Wholesale Rate)</span>
                  <button
                    type="button"
                    onClick={() =>
                      setChallanItems((prev) => [
                        ...prev,
                        { variantId: '', quantity: 10, unitPriceBdt: '' },
                      ])
                    }
                    className="inline-flex items-center gap-1 font-semibold text-teal-700"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add SKU
                  </button>
                </div>
                {challanItems.map((line, idx) => (
                  <div key={idx} className="grid gap-2 sm:grid-cols-12">
                    <select
                      required
                      value={line.variantId}
                      onChange={(e) =>
                        setChallanItems((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, variantId: e.target.value } : l)),
                        )
                      }
                      className="rounded border border-slate-300 px-2.5 py-1.5 sm:col-span-6"
                    >
                      <option value="">Select Product Variant...</option>
                      {variants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.productName} ({v.sku}) — Wholesale {formatBdt(v.wholesalePricePoisha)}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      value={line.quantity}
                      onChange={(e) =>
                        setChallanItems((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, quantity: Number(e.target.value) } : l)),
                        )
                      }
                      placeholder="Qty"
                      className="rounded border border-slate-300 px-2.5 py-1.5 sm:col-span-2"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={line.unitPriceBdt}
                      onChange={(e) =>
                        setChallanItems((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, unitPriceBdt: e.target.value } : l)),
                        )
                      }
                      placeholder="Auto wholesale ৳"
                      className="rounded border border-slate-300 px-2.5 py-1.5 sm:col-span-3"
                    />
                    <div className="flex items-center justify-end sm:col-span-1">
                      {challanItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setChallanItems((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-rose-500"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <div className="flex items-center gap-4">
                  <select
                    value={payAcct}
                    onChange={(e) => setPayAcct(e.target.value)}
                    className="rounded border border-slate-300 px-2.5 py-1.5"
                  >
                    <option value="1010">Advance via 1010 Bank</option>
                    <option value="1000">Advance via 1000 Cash</option>
                    <option value="1020">Advance via 1020 MFS</option>
                  </select>
                  <label className="flex items-center gap-1.5 text-slate-600">
                    <input
                      type="checkbox"
                      checked={overrideCredit}
                      onChange={(e) => setOverrideCredit(e.target.checked)}
                    />
                    <span>Override Credit Limit</span>
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-teal-600 px-5 py-2 font-bold text-white hover:bg-teal-700"
                >
                  Issue Challan &amp; Deduct Stock
                </button>
              </div>
            </form>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <h3 className="mb-3 text-sm font-bold text-slate-900">Issued Delivery Challans</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Challan # / Date</th>
                      <th className="py-2 pr-3">Dealer</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3 text-right">Total</th>
                      <th className="py-2 pr-3 text-right">Paid</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {challans.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2.5 pr-3 font-mono">
                          <div className="font-bold text-slate-900">{c.challanNumber}</div>
                          <div className="text-[11px] text-slate-400">
                            {new Date(c.challanDate).toLocaleDateString()}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <p className="font-bold text-slate-900">{c.dealer.businessName}</p>
                          <p className="text-[11px] text-slate-500">{c.items.length} line(s)</p>
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${c.status === 'PAID' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                            {c.status}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono font-bold">{formatBdt(c.totalPoisha)}</td>
                        <td className="py-2.5 pr-3 text-right font-mono text-teal-700">{formatBdt(c.paidPoisha)}</td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setPrintingChallan(c)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Printer className="h-3 w-3" /> Print Challan
                          </button>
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
          <div className="grid gap-6 lg:grid-cols-12 print:hidden">
            <form
              onSubmit={handleCreateDealer}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-4 text-xs space-y-3"
            >
              <div className="flex items-center gap-2">
                <Handshake className="h-4 w-4 text-teal-600" />
                <h3 className="text-sm font-bold text-slate-900">Register B2B Dealer</h3>
              </div>
              <input
                required
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder="Dealer / Distributor Business Name *"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Contact Person"
                  className="rounded-lg border border-slate-300 px-3 py-2"
                />
                <input
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Phone *"
                  className="rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  placeholder="District"
                  className="rounded-lg border border-slate-300 px-3 py-2"
                />
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Shop / Godown Address"
                  className="rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label>
                  <span className="mb-1 block font-semibold">Credit Cap (৳)</span>
                  <input
                    type="number"
                    min={0}
                    value={creditLimitBdt}
                    onChange={(e) => setCreditLimitBdt(Number(e.target.value))}
                    className="w-full rounded border border-slate-300 px-2 py-1.5"
                  />
                </label>
                <label>
                  <span className="mb-1 block font-semibold">Opening Due</span>
                  <input
                    type="number"
                    min={0}
                    value={openingBalanceBdt}
                    onChange={(e) => setOpeningBalanceBdt(Number(e.target.value))}
                    className="w-full rounded border border-slate-300 px-2 py-1.5"
                  />
                </label>
                <label>
                  <span className="mb-1 block font-semibold">Disc (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={discountPct}
                    onChange={(e) => setDiscountPct(Number(e.target.value))}
                    className="w-full rounded border border-slate-300 px-2 py-1.5"
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-slate-900 py-2 font-bold text-white hover:bg-slate-800"
              >
                Save B2B Dealer
              </button>
            </form>

            <div className="space-y-4 lg:col-span-8">
              {collectDealer && (
                <form
                  onSubmit={handleRecordCollection}
                  className="flex flex-wrap items-center gap-2 rounded-xl border-2 border-teal-500 bg-teal-50/50 p-4 text-xs"
                >
                  <Wallet className="h-4 w-4 text-teal-700" />
                  <span className="font-bold">Collect from {collectDealer.businessName}:</span>
                  <input
                    required
                    type="number"
                    min={1}
                    step="0.01"
                    value={collectAmtBdt}
                    onChange={(e) => setCollectAmtBdt(e.target.value)}
                    placeholder="Amount (৳)"
                    className="w-32 rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                  <select
                    value={collectAcct}
                    onChange={(e) => setCollectAcct(e.target.value)}
                    className="rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="1010">1010 Bank</option>
                    <option value="1000">1000 Cash</option>
                    <option value="1020">1020 MFS</option>
                  </select>
                  <input
                    value={collectRef}
                    onChange={(e) => setCollectRef(e.target.value)}
                    placeholder="Cheque / Ref"
                    className="w-32 rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="rounded-lg bg-teal-600 px-4 py-1.5 font-bold text-white"
                  >
                    Post Receipt
                  </button>
                  <button
                    type="button"
                    onClick={() => setCollectDealer(null)}
                    className="text-slate-500"
                  >
                    Cancel
                  </button>
                </form>
              )}

              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <h3 className="mb-3 text-sm font-bold text-slate-900">B2B Dealer Accounts Receivable</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-3">Dealer</th>
                        <th className="py-2 pr-3 text-right">Credit Limit</th>
                        <th className="py-2 pr-3 text-right">Billed / Paid</th>
                        <th className="py-2 pr-3 text-right">Receivable Due</th>
                        <th className="py-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {dealers.map((d) => (
                        <tr key={d.id}>
                          <td className="py-2.5 pr-3">
                            <p className="font-bold text-slate-900">{d.businessName}</p>
                            <p className="text-[11px] text-slate-500">
                              {d.code} · {d.phone} {d.district ? `· ${d.district}` : ''}
                            </p>
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono">
                            {BigInt(d.creditLimitPoisha) > 0n ? formatBdt(d.creditLimitPoisha) : 'Unlimited'}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono text-[11px] text-slate-600">
                            <div>{formatBdt(d.totalBilledPoisha)}</div>
                            <div className="text-teal-700">{formatBdt(d.totalCollectedPoisha)}</div>
                          </td>
                          <td className={`py-2.5 pr-3 text-right font-mono font-extrabold ${d.isOverCreditLimit ? 'text-rose-700' : 'text-slate-900'}`}>
                            {formatBdt(d.outstandingReceivablePoisha)}
                          </td>
                          <td className="py-2.5 text-right">
                            <div className="inline-flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => setCollectDealer(d)}
                                className="rounded bg-teal-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                              >
                                Collect
                              </button>
                              <button
                                type="button"
                                onClick={() => openLedger(d.id)}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700"
                              >
                                <BookOpen className="h-3 w-3" /> Statement
                              </button>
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
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs print:hidden">
            {!activeLedger ? (
              <p className="py-8 text-center text-xs text-slate-400">
                Select a dealer from the Dealers tab and click &ldquo;Statement&rdquo; to view their running credit ledger.
              </p>
            ) : (
              <>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Statement of Account — {activeLedger.dealer.businessName} ({activeLedger.dealer.code})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Opening Balance: {formatBdt(activeLedger.openingBalancePoisha)}
                    </p>
                  </div>
                  <span className="rounded-full bg-slate-900 px-3 py-1 font-mono text-xs font-bold text-white">
                    Closing Receivable: {formatBdt(activeLedger.closingBalancePoisha)}
                  </span>
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 pr-3">Ref</th>
                      <th className="py-2 pr-3">Description</th>
                      <th className="py-2 pr-3 text-right">Billed (Dr)</th>
                      <th className="py-2 pr-3 text-right">Paid (Cr)</th>
                      <th className="py-2 text-right">Running Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeLedger.rows.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2 pr-3 font-mono text-slate-500">
                          {new Date(r.date).toLocaleDateString()}
                        </td>
                        <td className="py-2 pr-3 font-mono font-bold">{r.reference}</td>
                        <td className="py-2 pr-3">{r.description}</td>
                        <td className="py-2 pr-3 text-right font-mono text-slate-900">
                          {BigInt(r.debitPoisha) > 0n ? formatBdt(r.debitPoisha) : '—'}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono text-teal-700">
                          {BigInt(r.creditPoisha) > 0n ? formatBdt(r.creditPoisha) : '—'}
                        </td>
                        <td className="py-2 text-right font-mono font-bold">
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
    </AppShell>
  );
}
