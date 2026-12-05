'use client';

import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Columns3,
  ExternalLink,
  FileText,
  Layers,
  LayoutGrid,
  PackageCheck,
  Plus,
  Printer,
  Scissors,
  Wallet,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt, fromStoredQty } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import {
  AppSelect,
  Badge,
  Button,
  EmptyState,
  Input,
  Label,
  Modal,
  PageHeader,
  SlideOver,
  StatusBadge,
  Tabs,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { apiRequest } from '@/lib/api';

type MtoStatus =
  'QUEUED' | 'FABRICATING' | 'QC_PASSED' | 'READY_TO_SHIP' | 'DELIVERED' | 'CANCELLED';

interface MtoJobRow {
  id: string;
  jobNumber: string;
  title: string;
  quantity: number;
  status: MtoStatus;
  specsJson?: Record<string, unknown> | null;
  artworkUrl?: string | null;
  materialCostPoisha: string;
  labourCostPoisha: string;
  overheadPoisha: string;
  totalCostPoisha: string;
  sheetChargePoisha?: string;
  cuttingChargePoisha?: string;
  billedTotalPoisha?: string;
  paidPoisha?: string;
  materialSource?: string;
  dueDate?: string | null;
  note?: string | null;
  createdAt: string;
  order?: { orderNumber: string; customerName: string; customerPhone: string } | null;
  variant?: { sku: string; variantName: string; product: { name: string } } | null;
  assignedEmployee?: { id: string; employeeCode: string; fullName: string } | null;
  payments?: Array<{
    id: string;
    paymentDate: string;
    amountPoisha: string;
    paymentAccountCode: string;
    referenceNo?: string | null;
  }>;
  materialUsages: Array<{
    id: string;
    quantityUsed: number;
    totalCostPoisha: string;
    variant: {
      sku: string;
      stockUnit?: string;
      quantityScale?: number;
      product: { name: string };
    };
  }>;
}

interface SheetRemnantRow {
  id: string;
  remnantCode: string;
  materialLabel: string;
  thicknessMm?: number | null;
  widthInch: number;
  heightInch: number;
  areaSqFt: number;
  estimatedCostPoisha: string;
  status: 'AVAILABLE' | 'CONSUMED' | 'SOLD_SCRAP';
  note?: string | null;
  sourceVariant?: { sku: string; variantName: string } | null;
  consumedByJob?: { jobNumber: string; title: string } | null;
}

interface CustomerMaterialLotRow {
  id: string;
  lotCode: string;
  customerName: string;
  customerPhone: string;
  materialDescription: string;
  thicknessMm?: number | null;
  sheetCount: number;
  totalAreaSqFt: number;
  remainingAreaSqFt: number;
  status: 'IN_CUSTODY' | 'PARTIAL_USED' | 'RETURNED_TO_CUSTOMER' | 'CONSUMED';
  note?: string | null;
  receivedAt: string;
  movements?: Array<{
    id: string;
    type: string;
    areaSqFt: number;
    note?: string | null;
    createdAt: string;
    mtoJobTicket?: { jobNumber: string; title: string } | null;
  }>;
}

interface MtoJobInvoiceData {
  invoiceNumber: string;
  issuedAt: string;
  business: {
    name: string;
    phone?: string | null;
    address?: string | null;
    invoicePrefix: string;
  };
  customer: { name: string; phone: string; address?: string | null };
  job: {
    jobNumber: string;
    title: string;
    status: string;
    quantity: number;
    materialSource: string;
    specsJson?: Record<string, unknown> | null;
  };
  financials: {
    sheetChargePoisha: string;
    cuttingChargePoisha: string;
    billedTotalPoisha: string;
    paidPoisha: string;
    duePoisha: string;
  };
  payments: Array<{
    id: string;
    paymentDate: string;
    amountPoisha: string;
    paymentAccountCode: string;
    referenceNo?: string | null;
  }>;
}

interface VariantOption {
  id: string;
  sku: string;
  productName: string;
  variantName: string;
}

interface EmployeeOption {
  id: string;
  employeeCode: string;
  fullName: string;
}

const KANBAN_STAGES: MtoStatus[] = [
  'QUEUED',
  'FABRICATING',
  'QC_PASSED',
  'READY_TO_SHIP',
  'DELIVERED',
];

const NEXT_STAGE: Partial<Record<MtoStatus, MtoStatus>> = {
  QUEUED: 'FABRICATING',
  FABRICATING: 'QC_PASSED',
  QC_PASSED: 'READY_TO_SHIP',
  READY_TO_SHIP: 'DELIVERED',
};

export function MtoClient({ businessId }: { businessId: string }) {
  const [section, setSection] = useState<'JOBS' | 'REMNANTS' | 'CUSTODY'>('JOBS');
  const [jobs, setJobs] = useState<MtoJobRow[]>([]);
  const [remnants, setRemnants] = useState<SheetRemnantRow[]>([]);
  const [custodyLots, setCustodyLots] = useState<CustomerMaterialLotRow[]>([]);
  const [viewMode, setViewMode] = useState<'KANBAN' | 'GRID'>('KANBAN');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [variants, setVariants] = useState<VariantOption[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Sheet Remnant form state
  const [remnantModalOpen, setRemnantModalOpen] = useState(false);
  const [remLabel, setRemLabel] = useState('');
  const [remVariantId, setRemVariantId] = useState('');
  const [remThickness, setRemThickness] = useState('1.2');
  const [remWidth, setRemWidth] = useState('24');
  const [remHeight, setRemHeight] = useState('48');
  const [remCostBdt, setRemCostBdt] = useState('0');
  const [remNote, setRemNote] = useState('');

  // Customer Custody Lot form state
  const [custodyModalOpen, setCustodyModalOpen] = useState(false);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custDesc, setCustDesc] = useState('');
  const [custThickness, setCustThickness] = useState('1.2');
  const [custSheets, setCustSheets] = useState('1');
  const [custSqFt, setCustSqFt] = useState('32');
  const [custNote, setCustNote] = useState('');
  const [moveLot, setMoveLot] = useState<CustomerMaterialLotRow | null>(null);
  const [moveType, setMoveType] = useState<'CONSUMED_FOR_JOB' | 'RETURNED_TO_CUSTOMER' | 'WASTAGE'>('CONSUMED_FOR_JOB');
  const [moveAreaSqFt, setMoveAreaSqFt] = useState('4');
  const [moveJobId, setMoveJobId] = useState('');
  const [moveNote, setMoveNote] = useState('');

  // Job Payment & Invoice modals
  const [payJob, setPayJob] = useState<MtoJobRow | null>(null);
  const [payAmountBdt, setPayAmountBdt] = useState('');
  const [payAcctCode, setPayAcctCode] = useState('1000');
  const [payRef, setPayRef] = useState('');
  const [payNote, setPayNote] = useState('');
  const [invoiceData, setInvoiceData] = useState<MtoJobInvoiceData | null>(null);

  // Create MTO SlideOver
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [artworkUrl, setArtworkUrl] = useState('');
  const [specPlateNo, setSpecPlateNo] = useState('');
  const [specSize, setSpecSize] = useState('');
  const [specColor, setSpecColor] = useState('');
  const [assignedEmpId, setAssignedEmpId] = useState('');
  const [dueDate, setDueDate] = useState('');

  // Consume raw sheet modal
  const [consumeJob, setConsumeJob] = useState<MtoJobRow | null>(null);
  const [consumeVariantId, setConsumeVariantId] = useState('');
  const [consumeQty, setConsumeQty] = useState(1);

  // Printable shop-floor ticket modal
  const [printJob, setPrintJob] = useState<MtoJobRow | null>(null);

  async function load() {
    try {
      const [jobRes, prodRes, empRes, remRes, custRes] = await Promise.all([
        apiRequest<MtoJobRow[]>(
          `/businesses/${businessId}/production/mto${
            viewMode === 'GRID' && statusFilter !== 'ALL' ? `?status=${statusFilter}` : ''
          }`,
        ),
        apiRequest<
          Array<{
            name: string;
            variants: Array<{ id: string; sku: string; variantName: string }>;
          }>
        >(`/businesses/${businessId}/catalog/products`),
        apiRequest<{ employees: EmployeeOption[] }>(
          `/businesses/${businessId}/workforce/employees`,
        ).catch(() => ({ employees: [] })),
        apiRequest<SheetRemnantRow[]>(
          `/businesses/${businessId}/production/remnants`,
        ).catch(() => []),
        apiRequest<CustomerMaterialLotRow[]>(
          `/businesses/${businessId}/production/customer-materials`,
        ).catch(() => []),
      ]);

      setJobs(jobRes);
      setRemnants(remRes);
      setCustodyLots(custRes);
      setEmployees(empRes.employees || []);
      const flat: VariantOption[] = [];
      for (const p of prodRes) {
        for (const v of p.variants) {
          flat.push({
            id: v.id,
            sku: v.sku,
            productName: p.name,
            variantName: v.variantName,
          });
        }
      }
      setVariants(flat);
      if (!consumeVariantId && flat[0]) setConsumeVariantId(flat[0].id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load MTO jobs');
    }
  }

  useEffect(() => {
    load();
  }, [businessId, statusFilter, viewMode]);

  async function handleCreateJob(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const specsJson: Record<string, string> = {};
      if (specPlateNo.trim()) specsJson.customText = specPlateNo.trim();
      if (specSize.trim()) specsJson.dimensions = specSize.trim();
      if (specColor.trim()) specsJson.finishColor = specColor.trim();

      await apiRequest(`/businesses/${businessId}/production/mto`, {
        method: 'POST',
        body: {
          title,
          quantity: Number(quantity),
          artworkUrl: artworkUrl || undefined,
          specsJson: Object.keys(specsJson).length > 0 ? specsJson : undefined,
          assignedEmployeeId: assignedEmpId || undefined,
          dueDate: dueDate || undefined,
        },
      });
      toast.success('Custom MTO Job Ticket created');
      setTitle('');
      setArtworkUrl('');
      setSpecPlateNo('');
      setSpecSize('');
      setSpecColor('');
      setCreateOpen(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create job');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAdvanceStage(job: MtoJobRow, nextStatus: MtoStatus) {
    try {
      await apiRequest(`/businesses/${businessId}/production/mto/${job.id}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      toast.success(`${job.jobNumber} moved to ${nextStatus}`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Stage update failed');
    }
  }

  async function handleConsumeMaterial(e: React.FormEvent) {
    e.preventDefault();
    if (!consumeJob || !consumeVariantId) return;
    setSubmitting(true);
    try {
      await apiRequest(
        `/businesses/${businessId}/production/mto/${consumeJob.id}/consume`,
        {
          method: 'POST',
          body: { variantId: consumeVariantId, quantity: Number(consumeQty) },
        },
      );
      toast.success(
        'Raw material sheet issued & job cost updated (Dr 1210 WIP / Cr 1200 Raw)',
      );
      setConsumeJob(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Material issue failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateRemnant(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/production/remnants`, {
        method: 'POST',
        body: {
          sourceVariantId: remVariantId || undefined,
          materialLabel: remLabel,
          thicknessMm: Number(remThickness) || undefined,
          widthInch: Number(remWidth),
          heightInch: Number(remHeight),
          estimatedCostBdt: Number(remCostBdt) || 0,
          note: remNote || undefined,
        },
      });
      toast.success('Sheet offcut remnant logged in rack');
      setRemLabel('');
      setRemNote('');
      setRemnantModalOpen(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to log remnant');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateRemnantStatus(
    remnantId: string,
    status: 'AVAILABLE' | 'CONSUMED' | 'SOLD_SCRAP',
  ) {
    try {
      await apiRequest(
        `/businesses/${businessId}/production/remnants/${remnantId}/status`,
        { method: 'PATCH', body: { status } },
      );
      toast.success(`Remnant marked ${status}`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Status update failed');
    }
  }

  async function handleCreateCustodyLot(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/production/customer-materials`, {
        method: 'POST',
        body: {
          customerName: custName,
          customerPhone: custPhone,
          materialDescription: custDesc,
          thicknessMm: Number(custThickness) || undefined,
          sheetCount: Number(custSheets) || 1,
          totalAreaSqFt: Number(custSqFt),
          note: custNote || undefined,
        },
      });
      toast.success('Customer material logged (off-balance-sheet custody)');
      setCustName('');
      setCustPhone('');
      setCustDesc('');
      setCustNote('');
      setCustodyModalOpen(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to receive custody lot');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleMoveCustody(e: React.FormEvent) {
    e.preventDefault();
    if (!moveLot) return;
    setSubmitting(true);
    try {
      await apiRequest(
        `/businesses/${businessId}/production/customer-materials/${moveLot.id}/move`,
        {
          method: 'POST',
          body: {
            type: moveType,
            areaSqFt: Number(moveAreaSqFt),
            mtoJobTicketId: moveJobId || undefined,
            note: moveNote || undefined,
          },
        },
      );
      toast.success('Customer custody movement logged');
      setMoveLot(null);
      setMoveNote('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Custody movement failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecordJobPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payJob) return;
    setSubmitting(true);
    try {
      await apiRequest(
        `/businesses/${businessId}/production/mto/${payJob.id}/payments`,
        {
          method: 'POST',
          body: {
            amountBdt: Number(payAmountBdt),
            paymentAccountCode: payAcctCode,
            referenceNo: payRef || undefined,
            note: payNote || undefined,
          },
        },
      );
      toast.success('Job payment recorded & posted to GL');
      setPayJob(null);
      setPayAmountBdt('');
      setPayRef('');
      setPayNote('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Payment failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function openJobInvoice(jobId: string) {
    try {
      const inv = await apiRequest<MtoJobInvoiceData>(
        `/businesses/${businessId}/production/mto/${jobId}/invoice`,
      );
      setInvoiceData(inv);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load job invoice');
    }
  }

  const renderJobCard = (job: MtoJobRow) => {
    const nextStage = NEXT_STAGE[job.status];
    return (
      <div
        key={job.id}
        className="flex flex-col justify-between rounded-xl border border-border bg-card p-4 shadow-xs"
      >
        <div>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="font-mono text-xs font-bold text-teal-700 dark:text-teal-400">
                {job.jobNumber}
              </span>
              <h4 className="mt-0.5 text-sm font-bold text-foreground">{job.title}</h4>
            </div>
            <StatusBadge status={job.status} />
          </div>

          {job.order && (
            <p className="mt-1.5 text-sm text-muted-foreground">
              <strong className="text-foreground">{job.order.orderNumber}</strong> ·{' '}
              {job.order.customerName}
            </p>
          )}
          {job.assignedEmployee && (
            <p className="mt-1 text-sm font-semibold text-indigo-700 dark:text-indigo-400">
              Operator: {job.assignedEmployee.fullName}
            </p>
          )}

          {job.specsJson && (
            <div className="mt-2.5 rounded-lg bg-muted/50 p-2.5 text-sm text-foreground">
              {Object.entries(job.specsJson).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-2">
                  <span className="text-muted-foreground">{k}:</span>
                  <span className="font-mono font-semibold text-foreground">
                    {String(v)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {job.artworkUrl && (
            <a
              href={job.artworkUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-teal-700 hover:underline dark:text-teal-400"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Artwork File
            </a>
          )}

          <div className="mt-2.5 border-t border-border pt-2.5 text-sm text-muted-foreground">
            <div className="flex justify-between">
              <span>Qty: {job.quantity}</span>
              <strong className="font-mono text-foreground">
                Cost: {formatBdt(job.totalCostPoisha)}
              </strong>
            </div>
            {job.billedTotalPoisha && BigInt(job.billedTotalPoisha) > 0n && (
              <div className="mt-1 flex items-center justify-between text-xs">
                <span>
                  Billed: <strong className="font-mono text-foreground">{formatBdt(job.billedTotalPoisha)}</strong>
                </span>
                <span className="font-mono text-emerald-700 dark:text-emerald-400">
                  Paid: {formatBdt(job.paidPoisha || '0')}
                </span>
              </div>
            )}
            {job.materialUsages.length > 0 && (
              <p className="mt-1 text-xs text-muted-foreground">
                Issued:{' '}
                {job.materialUsages
                  .map((u) => {
                    const qty = fromStoredQty(
                      u.quantityUsed,
                      u.variant.quantityScale ?? 1,
                    );
                    const unit = u.variant.stockUnit || 'pcs';
                    return `${u.variant.sku} × ${qty} ${unit}`;
                  })
                  .join(', ')}
              </p>
            )}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5 border-t border-border pt-2.5">
          <div className="flex flex-wrap gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setConsumeJob(job)}
            >
              + Sheet
            </Button>
            {job.billedTotalPoisha &&
              BigInt(job.billedTotalPoisha) > BigInt(job.paidPoisha || '0') && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    const duePoisha =
                      BigInt(job.billedTotalPoisha || '0') -
                      BigInt(job.paidPoisha || '0');
                    setPayJob(job);
                    setPayAmountBdt((Number(duePoisha) / 100).toFixed(2));
                  }}
                >
                  <Wallet className="h-3.5 w-3.5" /> Collect
                </Button>
              )}
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={() => void openJobInvoice(job.id)}
              title="Printable Job Invoice"
            >
              <FileText className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={() => setPrintJob(job)}
              title="Print Shop-Floor Job Ticket"
            >
              <Printer className="h-4 w-4" />
            </Button>
          </div>
          {nextStage && (
            <Button
              type="button"
              size="xs"
              onClick={() => handleAdvanceStage(job, nextStage)}
            >
              {nextStage.replace(/_/g, ' ')} <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>
    );
  };

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-5">
        <PageHeader
          title="Custom Make-to-Order (MTO) Shop-Floor"
          subtitle="Laser-cut plates, custom acrylic & signage fabrication tickets with raw sheet WIP costing"
          actions={
            <>
              <Tabs
                value={section}
                onValueChange={(v) =>
                  setSection(v as 'JOBS' | 'REMNANTS' | 'CUSTODY')
                }
              >
                <TabsList>
                  <TabsTrigger value="JOBS">
                    <Wrench className="h-4 w-4" />
                    <span>Jobs ({jobs.length})</span>
                  </TabsTrigger>
                  <TabsTrigger value="REMNANTS">
                    <Scissors className="h-4 w-4" />
                    <span>Remnants ({remnants.filter((r) => r.status === 'AVAILABLE').length})</span>
                  </TabsTrigger>
                  <TabsTrigger value="CUSTODY">
                    <PackageCheck className="h-4 w-4" />
                    <span>Customer Stock ({custodyLots.length})</span>
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              {section === 'JOBS' && (
                <>
                  <Tabs
                    value={viewMode}
                    onValueChange={(v) => setViewMode(v as 'KANBAN' | 'GRID')}
                  >
                    <TabsList>
                      <TabsTrigger value="KANBAN">
                        <Columns3 className="h-4 w-4" />
                        <span>Kanban</span>
                      </TabsTrigger>
                      <TabsTrigger value="GRID">
                        <LayoutGrid className="h-4 w-4" />
                        <span>Grid</span>
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                  <Button type="button" variant="brand" onClick={() => setCreateOpen(true)}>
                    <Plus className="h-4 w-4" /> Queue MTO Job
                  </Button>
                </>
              )}
              {section === 'REMNANTS' && (
                <Button type="button" variant="brand" onClick={() => setRemnantModalOpen(true)}>
                  <Plus className="h-4 w-4" /> Log Sheet Remnant
                </Button>
              )}
              {section === 'CUSTODY' && (
                <Button type="button" variant="brand" onClick={() => setCustodyModalOpen(true)}>
                  <Plus className="h-4 w-4" /> Receive Customer Sheet
                </Button>
              )}
            </>
          }
        />

        {section === 'REMNANTS' && (
          <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-foreground">
                  Usable Metal Sheet Remnants (Offcuts Rack)
                </h3>
                <p className="text-sm text-muted-foreground">
                  Track reusable offcuts (Width × Height inch) so operators cut small jobs from remnants before opening a fresh 4×8 sheet.
                </p>
              </div>
              <Badge variant="info">
                {remnants.filter((r) => r.status === 'AVAILABLE').length} Available
              </Badge>
            </div>
            {remnants.length === 0 ? (
              <EmptyState
                icon={Scissors}
                title="No sheet remnants logged yet"
                description="Log leftover usable offcuts after laser cutting so they can be reused or sold as scrap."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="py-2.5 pr-3">Code</th>
                      <th className="py-2.5 pr-3">Material</th>
                      <th className="py-2.5 pr-3">Dimensions</th>
                      <th className="py-2.5 pr-3 text-right">Area (sq.ft)</th>
                      <th className="py-2.5 pr-3">Status</th>
                      <th className="py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {remnants.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2.5 pr-3 font-mono font-bold text-teal-700 dark:text-teal-400">
                          {r.remnantCode}
                        </td>
                        <td className="py-2.5 pr-3">
                          <p className="font-semibold text-foreground">{r.materialLabel}</p>
                          <p className="text-xs text-muted-foreground">
                            {r.thicknessMm ? `${r.thicknessMm}mm` : '—'}
                            {r.sourceVariant ? ` · ${r.sourceVariant.sku}` : ''}
                          </p>
                        </td>
                        <td className="py-2.5 pr-3 font-mono">
                          {r.widthInch}&quot; × {r.heightInch}&quot;
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono font-bold">
                          {r.areaSqFt.toFixed(2)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge
                            variant={
                              r.status === 'AVAILABLE'
                                ? 'success'
                                : r.status === 'CONSUMED'
                                  ? 'secondary'
                                  : 'warning'
                            }
                          >
                            {r.status}
                          </Badge>
                        </td>
                        <td className="py-2.5 text-right">
                          {r.status === 'AVAILABLE' && (
                            <div className="flex justify-end gap-1.5">
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                onClick={() => void handleUpdateRemnantStatus(r.id, 'CONSUMED')}
                              >
                                Mark Used
                              </Button>
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                onClick={() => void handleUpdateRemnantStatus(r.id, 'SOLD_SCRAP')}
                              >
                                Sold Scrap
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {section === 'CUSTODY' && (
          <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-foreground">
                  Customer-Owned Material Custody (Off-Balance-Sheet)
                </h3>
                <p className="text-sm text-muted-foreground">
                  Track metal sheets brought by job-work clients without inflating your own inventory balance sheet (1200).
                </p>
              </div>
              <Badge variant="info">{custodyLots.length} Custody Lots</Badge>
            </div>
            {custodyLots.length === 0 ? (
              <EmptyState
                icon={PackageCheck}
                title="No customer material lots in custody"
                description="When a customer brings their own MS/SS sheet for laser cutting, log it here for full auditability."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="py-2.5 pr-3">Lot Code</th>
                      <th className="py-2.5 pr-3">Customer</th>
                      <th className="py-2.5 pr-3">Material</th>
                      <th className="py-2.5 pr-3 text-right">Remaining / Total</th>
                      <th className="py-2.5 pr-3">Status</th>
                      <th className="py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {custodyLots.map((lot) => (
                      <tr key={lot.id}>
                        <td className="py-2.5 pr-3 font-mono font-bold text-teal-700 dark:text-teal-400">
                          {lot.lotCode}
                        </td>
                        <td className="py-2.5 pr-3">
                          <p className="font-semibold text-foreground">{lot.customerName}</p>
                          <p className="font-mono text-xs text-muted-foreground">{lot.customerPhone}</p>
                        </td>
                        <td className="py-2.5 pr-3">
                          <p className="text-foreground">{lot.materialDescription}</p>
                          <p className="text-xs text-muted-foreground">
                            {lot.sheetCount} sheet(s){lot.thicknessMm ? ` · ${lot.thicknessMm}mm` : ''}
                          </p>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono font-bold">
                          {lot.remainingAreaSqFt.toFixed(2)} / {lot.totalAreaSqFt.toFixed(2)} sq.ft
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge
                            variant={
                              lot.status === 'IN_CUSTODY'
                                ? 'info'
                                : lot.status === 'PARTIAL_USED'
                                  ? 'warning'
                                  : 'secondary'
                            }
                          >
                            {lot.status}
                          </Badge>
                        </td>
                        <td className="py-2.5 text-right">
                          {lot.remainingAreaSqFt > 0 && (
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              onClick={() => {
                                setMoveLot(lot);
                                setMoveAreaSqFt(String(Math.min(4, lot.remainingAreaSqFt)));
                              }}
                            >
                              Issue / Return
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {section === 'JOBS' && (viewMode === 'KANBAN' ? (
          <div className="grid gap-4 overflow-x-auto pb-2 lg:grid-cols-5">
            {KANBAN_STAGES.map((stage) => {
              const colJobs = jobs.filter((j) => j.status === stage);
              return (
                <div
                  key={stage}
                  className="flex min-w-60 flex-col rounded-xl border border-border bg-muted/40 p-3"
                >
                  <div className="mb-3 flex items-center justify-between px-1">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-foreground">
                      {stage.replace(/_/g, ' ')}
                    </span>
                    <Badge variant="secondary" className="font-mono font-bold">
                      {colJobs.length}
                    </Badge>
                  </div>
                  <div className="space-y-3">
                    {colJobs.length === 0 ? (
                      <p className="py-6 text-center text-sm text-muted-foreground">
                        Empty
                      </p>
                    ) : (
                      colJobs.map(renderJobCard)
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {(['ALL', ...KANBAN_STAGES] as const).map((s) => (
                <Button
                  key={s}
                  type="button"
                  size="sm"
                  variant={statusFilter === s ? 'default' : 'outline'}
                  onClick={() => setStatusFilter(s)}
                >
                  {s}
                </Button>
              ))}
            </div>
            {jobs.length === 0 ? (
              <EmptyState
                icon={Wrench}
                title="No MTO job tickets found"
                description="Create a custom fabrication ticket or wait for MAKE_TO_ORDER website orders."
              />
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {jobs.map(renderJobCard)}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Create MTO SlideOver */}
      <SlideOver
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Custom Fabrication / MTO Ticket"
        subtitle="Track registration text, acrylic dimensions, artwork URL & operator"
      >
        <form onSubmit={handleCreateJob} className="space-y-4 text-sm">
          <div>
            <Label className="mb-1.5 block">Job Title *</Label>
            <Input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Job Title (e.g., Bike Laser Number Plate — Dhaka Metro) *"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 block">Quantity</Label>
              <Input
                type="number"
                min={1}
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                placeholder="Quantity"
                className="font-mono"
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
          </div>
          <div>
            <Label className="mb-1.5 block">Custom Text / Registration</Label>
            <Input
              value={specPlateNo}
              onChange={(e) => setSpecPlateNo(e.target.value)}
              placeholder="Custom Text / Registration (Bangla OK)"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              value={specSize}
              onChange={(e) => setSpecSize(e.target.value)}
              placeholder="Dimensions (e.g., 7×4 inch)"
            />
            <Input
              value={specColor}
              onChange={(e) => setSpecColor(e.target.value)}
              placeholder="Material / Color (3mm Acrylic)"
            />
          </div>
          <Input
            value={artworkUrl}
            onChange={(e) => setArtworkUrl(e.target.value)}
            placeholder="Artwork SVG/PDF/Drive URL"
          />
          <div>
            <Label className="mb-1.5 block">Assigned Operator / Fabricator</Label>
            <AppSelect
              value={assignedEmpId}
              onValueChange={setAssignedEmpId}
              options={[
                { value: '', label: 'Assign Operator / Fabricator...' },
                ...employees.map((e) => ({
                  value: e.id,
                  label: `${e.fullName} (${e.employeeCode})`,
                })),
              ]}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting}>
              Queue MTO Job Ticket
            </Button>
          </div>
        </form>
      </SlideOver>

      {/* Issue Raw Material Sheet Modal */}
      <Modal
        open={Boolean(consumeJob)}
        onClose={() => setConsumeJob(null)}
        title={consumeJob ? `Issue Raw Material — ${consumeJob.jobNumber}` : ''}
        subtitle="Deducts FEFO/FIFO sheet stock and posts Dr 1210 WIP / Cr 1200 Raw Materials"
        size="sm"
      >
        <form onSubmit={handleConsumeMaterial} className="space-y-4 text-sm">
          <div>
            <Label className="mb-1.5 block">Material SKU *</Label>
            <AppSelect
              value={consumeVariantId}
              onValueChange={setConsumeVariantId}
              options={variants.map((v) => ({
                value: v.id,
                label: `${v.productName} (${v.sku})`,
              }))}
            />
          </div>
          <div>
            <Label className="mb-1.5 block">Quantity (supports decimal sq.ft / kg)</Label>
            <Input
              type="number"
              step="0.01"
              min={0.01}
              value={consumeQty}
              onChange={(e) => setConsumeQty(Number(e.target.value))}
              className="font-mono"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setConsumeJob(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting}>
              <Layers className="h-4 w-4" /> Deduct &amp; Charge Job
            </Button>
          </div>
        </form>
      </Modal>

      {/* Printable Shop-Floor Job Ticket Modal */}
      {printJob && (
        <Modal
          open={Boolean(printJob)}
          onClose={() => setPrintJob(null)}
          title={`Shop-Floor Job Ticket — ${printJob.jobNumber}`}
          size="md"
        >
          <div className="space-y-3 rounded-xl border-2 border-slate-900 bg-white p-5 text-sm text-slate-900">
            <div className="flex items-start justify-between border-b-2 border-slate-900 pb-3">
              <div>
                <p className="font-mono text-lg font-extrabold">{printJob.jobNumber}</p>
                <p className="text-base font-bold text-slate-900">{printJob.title}</p>
              </div>
              <StatusBadge status={printJob.status} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                Quantity: <strong>{printJob.quantity}</strong>
              </div>
              <div>
                Operator:{' '}
                <strong>{printJob.assignedEmployee?.fullName || 'Unassigned'}</strong>
              </div>
              {printJob.order && (
                <div className="col-span-2">
                  Order: <strong>{printJob.order.orderNumber}</strong> (
                  {printJob.order.customerName})
                </div>
              )}
            </div>
            {printJob.specsJson && (
              <div className="rounded-lg bg-slate-100 p-3 font-mono">
                {Object.entries(printJob.specsJson).map(([k, v]) => (
                  <div key={k} className="flex justify-between">
                    <span>{k}:</span>
                    <strong>{String(v)}</strong>
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-end pt-2 no-print">
              <Button type="button" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print Job Card
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Log Sheet Remnant Modal */}
      <Modal
        open={remnantModalOpen}
        onClose={() => setRemnantModalOpen(false)}
        title="Log Usable Sheet Offcut Remnant"
        subtitle="Record leftover sheet dimensions in inches — area in sq.ft calculates automatically."
        size="sm"
      >
        <form onSubmit={handleCreateRemnant} className="space-y-3 text-sm">
          <div>
            <Label className="mb-1 block">Material Description *</Label>
            <Input
              required
              placeholder="e.g. 1.2mm MS Sheet Leftover"
              value={remLabel}
              onChange={(e) => setRemLabel(e.target.value)}
            />
          </div>
          <div>
            <Label className="mb-1 block">Source Sheet Variant (optional)</Label>
            <AppSelect
              value={remVariantId}
              onValueChange={setRemVariantId}
              options={[
                { value: '', label: 'None / Generic Offcut' },
                ...variants.map((v) => ({ value: v.id, label: `${v.sku} — ${v.productName}` })),
              ]}
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label className="mb-1 block">Width (in) *</Label>
              <Input type="number" step="0.1" min={1} required value={remWidth} onChange={(e) => setRemWidth(e.target.value)} className="font-mono" />
            </div>
            <div>
              <Label className="mb-1 block">Height (in) *</Label>
              <Input type="number" step="0.1" min={1} required value={remHeight} onChange={(e) => setRemHeight(e.target.value)} className="font-mono" />
            </div>
            <div>
              <Label className="mb-1 block">Thickness (mm)</Label>
              <Input type="number" step="0.1" value={remThickness} onChange={(e) => setRemThickness(e.target.value)} className="font-mono" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label className="mb-1 block">Est. Value (৳)</Label>
              <Input type="number" min={0} value={remCostBdt} onChange={(e) => setRemCostBdt(e.target.value)} className="font-mono" />
            </div>
            <div>
              <Label className="mb-1 block">Rack / Note</Label>
              <Input value={remNote} onChange={(e) => setRemNote(e.target.value)} placeholder="Rack B-2" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setRemnantModalOpen(false)}>Cancel</Button>
            <Button type="submit" variant="brand" disabled={submitting}>Save Remnant</Button>
          </div>
        </form>
      </Modal>

      {/* Receive Customer Material Custody Modal */}
      <Modal
        open={custodyModalOpen}
        onClose={() => setCustodyModalOpen(false)}
        title="Receive Customer-Owned Sheet (Custody)"
        subtitle="Off-balance-sheet custody lot — tracked by sq.ft without touching Inventory GL 1200."
        size="sm"
      >
        <form onSubmit={handleCreateCustodyLot} className="space-y-3 text-sm">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label className="mb-1 block">Customer Name *</Label>
              <Input required value={custName} onChange={(e) => setCustName(e.target.value)} placeholder="Rahim Steel" />
            </div>
            <div>
              <Label className="mb-1 block">Phone *</Label>
              <Input required value={custPhone} onChange={(e) => setCustPhone(e.target.value)} placeholder="01712345678" />
            </div>
          </div>
          <div>
            <Label className="mb-1 block">Material Description *</Label>
            <Input required value={custDesc} onChange={(e) => setCustDesc(e.target.value)} placeholder="Customer 1.5mm SS Sheet 4x8" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label className="mb-1 block">Sheets</Label>
              <Input type="number" min={1} value={custSheets} onChange={(e) => setCustSheets(e.target.value)} className="font-mono" />
            </div>
            <div>
              <Label className="mb-1 block">Total sq.ft *</Label>
              <Input type="number" step="0.01" min={0.1} required value={custSqFt} onChange={(e) => setCustSqFt(e.target.value)} className="font-mono" />
            </div>
            <div>
              <Label className="mb-1 block">Thick (mm)</Label>
              <Input type="number" step="0.1" value={custThickness} onChange={(e) => setCustThickness(e.target.value)} className="font-mono" />
            </div>
          </div>
          <Input value={custNote} onChange={(e) => setCustNote(e.target.value)} placeholder="Optional storage note" />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCustodyModalOpen(false)}>Cancel</Button>
            <Button type="submit" variant="brand" disabled={submitting}>Log Custody Receipt</Button>
          </div>
        </form>
      </Modal>

      {/* Move Customer Custody Lot Modal */}
      <Modal
        open={Boolean(moveLot)}
        onClose={() => setMoveLot(null)}
        title={moveLot ? `Custody Movement — ${moveLot.lotCode}` : ''}
        subtitle={moveLot ? `Remaining: ${moveLot.remainingAreaSqFt.toFixed(2)} sq.ft (${moveLot.customerName})` : ''}
        size="sm"
      >
        <form onSubmit={handleMoveCustody} className="space-y-3 text-sm">
          <div>
            <Label className="mb-1 block">Movement Type</Label>
            <AppSelect
              value={moveType}
              onValueChange={(v) => setMoveType(v as 'CONSUMED_FOR_JOB' | 'RETURNED_TO_CUSTOMER' | 'WASTAGE')}
              options={[
                { value: 'CONSUMED_FOR_JOB', label: 'Consumed for Cutting Job' },
                { value: 'RETURNED_TO_CUSTOMER', label: 'Returned Remaining to Customer' },
                { value: 'WASTAGE', label: 'Kerf / Cutting Wastage' },
              ]}
            />
          </div>
          <div>
            <Label className="mb-1 block">Area (sq.ft) *</Label>
            <Input type="number" step="0.01" min={0.01} required value={moveAreaSqFt} onChange={(e) => setMoveAreaSqFt(e.target.value)} className="font-mono" />
          </div>
          <div>
            <Label className="mb-1 block">Link MTO Job (optional)</Label>
            <AppSelect
              value={moveJobId}
              onValueChange={setMoveJobId}
              options={[
                { value: '', label: 'None' },
                ...jobs.map((j) => ({ value: j.id, label: `${j.jobNumber} — ${j.title}` })),
              ]}
            />
          </div>
          <Input value={moveNote} onChange={(e) => setMoveNote(e.target.value)} placeholder="Note..." />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setMoveLot(null)}>Cancel</Button>
            <Button type="submit" variant="brand" disabled={submitting}>Record Movement</Button>
          </div>
        </form>
      </Modal>

      {/* Collect Job Due Payment Modal */}
      <Modal
        open={Boolean(payJob)}
        onClose={() => setPayJob(null)}
        title={payJob ? `Collect Payment — ${payJob.jobNumber}` : ''}
        subtitle="Posts Dr Cash/Bank/MFS and Cr 2200 (Pre-Delivery Advance) or Cr 1110 (Delivered Receivable)."
        size="sm"
      >
        <form onSubmit={handleRecordJobPayment} className="space-y-3 text-sm">
          <div>
            <Label className="mb-1 block">Amount Collected (৳) *</Label>
            <Input
              type="number"
              step="0.01"
              min={0.01}
              required
              value={payAmountBdt}
              onChange={(e) => setPayAmountBdt(e.target.value)}
              className="font-mono"
            />
          </div>
          <div>
            <Label className="mb-1 block">Deposit Account</Label>
            <AppSelect
              value={payAcctCode}
              onValueChange={setPayAcctCode}
              options={[
                { value: '1000', label: '1000 — Cash in Hand' },
                { value: '1010', label: '1010 — Bank Account' },
                { value: '1020', label: '1020 — MFS (bKash / Nagad)' },
              ]}
            />
          </div>
          <Input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Reference / TrxID (optional)" />
          <Input value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="Payment note (optional)" />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setPayJob(null)}>Cancel</Button>
            <Button type="submit" variant="brand" disabled={submitting}>Record Payment</Button>
          </div>
        </form>
      </Modal>

      {/* Printable Job Invoice Modal */}
      {invoiceData && (
        <Modal
          open={Boolean(invoiceData)}
          onClose={() => setInvoiceData(null)}
          title={`Fabrication Job Invoice — ${invoiceData.invoiceNumber}`}
          size="md"
        >
          <div className="space-y-4 rounded-xl border-2 border-slate-900 bg-white p-5 text-sm text-slate-900">
            <div className="flex items-start justify-between border-b-2 border-slate-900 pb-3">
              <div>
                <p className="text-lg font-extrabold">{invoiceData.business.name}</p>
                {invoiceData.business.address && (
                  <p className="text-xs text-slate-600">{invoiceData.business.address}</p>
                )}
                {invoiceData.business.phone && (
                  <p className="font-mono text-xs text-slate-700">{invoiceData.business.phone}</p>
                )}
              </div>
              <div className="text-right font-mono">
                <p className="text-base font-extrabold">{invoiceData.invoiceNumber}</p>
                <p className="text-xs text-slate-600">
                  {new Date(invoiceData.issuedAt).toLocaleDateString()}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <p className="text-xs uppercase text-slate-500">Customer</p>
                <p className="font-bold">{invoiceData.customer.name}</p>
                <p className="font-mono text-xs">{invoiceData.customer.phone}</p>
              </div>
              <div className="text-right">
                <p className="text-xs uppercase text-slate-500">Job Ticket</p>
                <p className="font-mono font-bold">{invoiceData.job.jobNumber}</p>
                <p className="text-xs">{invoiceData.job.title} (Qty {invoiceData.job.quantity})</p>
              </div>
            </div>
            <div className="divide-y divide-slate-200 rounded-lg border border-slate-300 p-3 font-mono">
              <div className="flex justify-between py-1.5">
                <span>Metal Sheet Material Charge</span>
                <span>{formatBdt(invoiceData.financials.sheetChargePoisha)}</span>
              </div>
              <div className="flex justify-between py-1.5">
                <span>Laser Cutting &amp; Fabrication Service</span>
                <span>{formatBdt(invoiceData.financials.cuttingChargePoisha)}</span>
              </div>
              <div className="flex justify-between py-1.5 font-extrabold">
                <span>Total Billed</span>
                <span>{formatBdt(invoiceData.financials.billedTotalPoisha)}</span>
              </div>
              <div className="flex justify-between py-1.5 text-emerald-700">
                <span>Total Paid</span>
                <span>{formatBdt(invoiceData.financials.paidPoisha)}</span>
              </div>
              <div className="flex justify-between py-1.5 text-base font-extrabold text-rose-700">
                <span>Balance Due</span>
                <span>{formatBdt(invoiceData.financials.duePoisha)}</span>
              </div>
            </div>
            <div className="flex justify-end pt-2 no-print">
              <Button type="button" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print Job Invoice
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </AppShell>
  );
}
