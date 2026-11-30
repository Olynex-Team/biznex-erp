'use client';

import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  ExternalLink,
  Layers,
  Plus,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import { apiRequest } from '@/lib/api';

type MtoStatus =
  | 'QUEUED'
  | 'FABRICATING'
  | 'QC_PASSED'
  | 'READY_TO_SHIP'
  | 'DELIVERED'
  | 'CANCELLED';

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

const NEXT_STAGE: Partial<Record<MtoStatus, MtoStatus>> = {
  QUEUED: 'FABRICATING',
  FABRICATING: 'QC_PASSED',
  QC_PASSED: 'READY_TO_SHIP',
  READY_TO_SHIP: 'DELIVERED',
};

export function MtoClient({ businessId }: { businessId: string }) {
  const [jobs, setJobs] = useState<MtoJobRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [variants, setVariants] = useState<VariantOption[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Create MTO form
  const [title, setTitle] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [artworkUrl, setArtworkUrl] = useState('');
  const [specPlateNo, setSpecPlateNo] = useState('');
  const [specSize, setSpecSize] = useState('');
  const [specColor, setSpecColor] = useState('');
  const [assignedEmpId, setAssignedEmpId] = useState('');
  const [dueDate, setDueDate] = useState('');

  // Consume raw sheet inline panel
  const [consumeJobId, setConsumeJobId] = useState<string | null>(null);
  const [consumeVariantId, setConsumeVariantId] = useState('');
  const [consumeQty, setConsumeQty] = useState(1);

  async function load() {
    try {
      const [jobRes, prodRes, empRes] = await Promise.all([
        apiRequest<MtoJobRow[]>(
          `/businesses/${businessId}/production/mto${
            statusFilter !== 'ALL' ? `?status=${statusFilter}` : ''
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
          flat.push({ id: v.id, sku: v.sku, productName: p.name, variantName: v.variantName });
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
  }, [businessId, statusFilter]);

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
    if (!consumeJobId || !consumeVariantId) return;
    setSubmitting(true);
    try {
      await apiRequest(
        `/businesses/${businessId}/production/mto/${consumeJobId}/consume`,
        {
          method: 'POST',
          body: {
            variantId: consumeVariantId,
            quantity: Number(consumeQty),
          },
        },
      );
      toast.success('Raw material sheet issued & job cost updated (Dr 1210 WIP / Cr 1200 Raw)');
      setConsumeJobId(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Material issue failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">
              Custom Make-to-Order (MTO) Shop-Floor Tickets
            </h2>
            <p className="text-xs text-slate-500">
              Auto-spawned from MAKE_TO_ORDER customer orders (e.g., laser-cut number plates, custom signage) or created manually.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {(['ALL', 'QUEUED', 'FABRICATING', 'QC_PASSED', 'READY_TO_SHIP', 'DELIVERED'] as const).map(
              (s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={`rounded-lg px-2.5 py-1.5 font-bold transition ${
                    statusFilter === s
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {s}
                </button>
              ),
            )}
          </div>
        </div>

        {/* Manual MTO Creation Form */}
        <form
          onSubmit={handleCreateJob}
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
        >
          <div className="mb-3 flex items-center gap-2">
            <Wrench className="h-4 w-4 text-teal-600" />
            <h3 className="text-sm font-bold text-slate-900">
              Create Custom Fabrication / MTO Ticket
            </h3>
          </div>
          <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Job Title (e.g., Bike Laser Number Plate — Dhaka Metro) *"
              className="rounded-lg border border-slate-300 px-3 py-2 lg:col-span-2"
            />
            <input
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(Number(e.target.value))}
              placeholder="Quantity"
              className="rounded-lg border border-slate-300 px-3 py-2"
            />
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2"
            />
            <input
              value={specPlateNo}
              onChange={(e) => setSpecPlateNo(e.target.value)}
              placeholder="Custom Text / Registration (Bangla OK)"
              className="rounded-lg border border-slate-300 px-3 py-2"
            />
            <input
              value={specSize}
              onChange={(e) => setSpecSize(e.target.value)}
              placeholder="Dimensions (e.g., 7×4 inch)"
              className="rounded-lg border border-slate-300 px-3 py-2"
            />
            <input
              value={specColor}
              onChange={(e) => setSpecColor(e.target.value)}
              placeholder="Material / Finish (e.g., 3mm Gloss Black Acrylic)"
              className="rounded-lg border border-slate-300 px-3 py-2"
            />
            <input
              value={artworkUrl}
              onChange={(e) => setArtworkUrl(e.target.value)}
              placeholder="Artwork SVG/PDF/Drive URL"
              className="rounded-lg border border-slate-300 px-3 py-2"
            />
            <select
              value={assignedEmpId}
              onChange={(e) => setAssignedEmpId(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 lg:col-span-2"
            >
              <option value="">Assign Operator / Fabricator (Optional)...</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.fullName} ({e.employeeCode})
                </option>
              ))}
            </select>
            <div className="flex justify-end lg:col-span-2">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-5 py-2 font-bold text-white hover:bg-teal-700"
              >
                <Plus className="h-4 w-4" /> Queue MTO Job Ticket
              </button>
            </div>
          </div>
        </form>

        {/* Consume Raw Sheet Bar */}
        {consumeJobId && (
          <form
            onSubmit={handleConsumeMaterial}
            className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-teal-500 bg-teal-50/60 p-4 text-xs"
          >
            <Layers className="h-4 w-4 text-teal-700" />
            <span className="font-bold text-teal-950">Issue Raw Material / Sheet:</span>
            <select
              required
              value={consumeVariantId}
              onChange={(e) => setConsumeVariantId(e.target.value)}
              className="min-w-60 rounded-lg border border-slate-300 bg-white px-3 py-1.5"
            >
              {variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.productName} ({v.sku})
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              value={consumeQty}
              onChange={(e) => setConsumeQty(Number(e.target.value))}
              className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            />
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-4 py-1.5 font-bold text-white hover:bg-teal-800"
            >
              Deduct &amp; Charge Job
            </button>
            <button
              type="button"
              onClick={() => setConsumeJobId(null)}
              className="text-slate-500 hover:text-slate-900"
            >
              Cancel
            </button>
          </form>
        )}

        {/* MTO Job Cards Grid */}
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {jobs.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-400 md:col-span-2 xl:col-span-3">
              No custom MTO job tickets found for this filter.
            </div>
          ) : (
            jobs.map((job) => {
              const nextStage = NEXT_STAGE[job.status];
              return (
                <div
                  key={job.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-[11px] font-bold text-teal-700">
                          {job.jobNumber}
                        </span>
                        <h4 className="mt-0.5 text-sm font-bold text-slate-900">
                          {job.title}
                        </h4>
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          job.status === 'READY_TO_SHIP' || job.status === 'DELIVERED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : job.status === 'FABRICATING'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-sky-100 text-sky-800'
                        }`}
                      >
                        {job.status}
                      </span>
                    </div>

                    {job.order && (
                      <p className="mt-1 text-xs text-slate-500">
                        Order <strong>{job.order.orderNumber}</strong> · {job.order.customerName} ({job.order.customerPhone})
                      </p>
                    )}

                    {/* Custom Specs Box */}
                    {job.specsJson && (
                      <div className="mt-3 rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-700">
                        {Object.entries(job.specsJson).map(([k, v]) => (
                          <div key={k} className="flex justify-between gap-2">
                            <span className="font-semibold text-slate-500">{k}:</span>
                            <span className="font-mono font-semibold text-slate-900">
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
                        className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline"
                      >
                        <ExternalLink className="h-3.5 w-3.5" /> Open Artwork File
                      </a>
                    )}

                    {/* Material Consumption */}
                    <div className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-600">
                      <div className="flex justify-between">
                        <span>Qty: {job.quantity}</span>
                        <span>
                          Job Cost:{' '}
                          <strong className="font-mono text-slate-900">
                            {formatBdt(job.totalCostPoisha)}
                          </strong>
                        </span>
                      </div>
                      {job.materialUsages.length > 0 && (
                        <p className="mt-1 text-slate-500">
                          Consumed:{' '}
                          {job.materialUsages
                            .map((u) => `${u.variant.sku} ×${u.quantityUsed}`)
                            .join(', ')}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => setConsumeJobId(job.id)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      + Issue Sheet
                    </button>
                    {nextStage && (
                      <button
                        type="button"
                        onClick={() => handleAdvanceStage(job, nextStage)}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
                      >
                        Move to {nextStage} <ArrowRight className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </AppShell>
  );
}
