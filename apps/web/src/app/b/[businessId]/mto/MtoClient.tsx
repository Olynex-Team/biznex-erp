'use client';

import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Columns3,
  ExternalLink,
  Layers,
  LayoutGrid,
  Plus,
  Printer,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt } from '@biznex/shared';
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
  dueDate?: string | null;
  note?: string | null;
  createdAt: string;
  order?: { orderNumber: string; customerName: string; customerPhone: string } | null;
  variant?: { sku: string; variantName: string; product: { name: string } } | null;
  assignedEmployee?: { id: string; employeeCode: string; fullName: string } | null;
  materialUsages: Array<{
    id: string;
    quantityUsed: number;
    totalCostPoisha: string;
    variant: { sku: string; product: { name: string } };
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
  const [jobs, setJobs] = useState<MtoJobRow[]>([]);
  const [viewMode, setViewMode] = useState<'KANBAN' | 'GRID'>('KANBAN');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [variants, setVariants] = useState<VariantOption[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [submitting, setSubmitting] = useState(false);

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
      const [jobRes, prodRes, empRes] = await Promise.all([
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
      ]);

      setJobs(jobRes);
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
                {formatBdt(job.totalCostPoisha)}
              </strong>
            </div>
            {job.materialUsages.length > 0 && (
              <p className="mt-1 text-xs text-muted-foreground">
                Issued:{' '}
                {job.materialUsages
                  .map((u) => `${u.variant.sku} ×${u.quantityUsed}`)
                  .join(', ')}
              </p>
            )}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5 border-t border-border pt-2.5">
          <div className="flex gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setConsumeJob(job)}
            >
              + Sheet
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
          }
        />

        {viewMode === 'KANBAN' ? (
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
        )}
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
            <Label className="mb-1.5 block">Quantity</Label>
            <Input
              type="number"
              min={1}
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
    </AppShell>
  );
}
