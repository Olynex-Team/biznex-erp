'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest, setStoredTokens } from '@/lib/api';

const PLAN_OPTIONS = [
  { code: 'STARTER', name: 'Starter D2C', price: '৳1,499/mo', desc: '1 Business · 1,500 orders/mo · POS & Couriers' },
  { code: 'GROWTH', name: 'Growth Multi-Brand', price: '৳3,999/mo', desc: '3 Businesses · 8,000 orders/mo · CFO Reports & B2B' },
  { code: 'PRO_MFG', name: 'Pro Manufacturing', price: '৳7,999/mo', desc: '8 Businesses · BOM, FEFO, MTO, Procurement & Payroll' },
  { code: 'ENTERPRISE', name: 'Enterprise Group', price: '৳14,999/mo', desc: 'Unlimited Businesses & Orders · White-Label Ready' },
] as const;

export default function SignupPage() {
  const router = useRouter();
  const [organizationName, setOrganizationName] = useState('');
  const [organizationSlug, setOrganizationSlug] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [planCode, setPlanCode] = useState<'STARTER' | 'GROWTH' | 'PRO_MFG' | 'ENTERPRISE'>('PRO_MFG');
  const [submitting, setSubmitting] = useState(false);

  function handleOrgName(val: string) {
    setOrganizationName(val);
    setOrganizationSlug(
      val
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40),
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiRequest<{ accessToken: string; refreshToken: string }>(
        '/auth/signup',
        {
          method: 'POST',
          auth: false,
          body: {
            organizationName,
            organizationSlug,
            fullName,
            email,
            phone: phone || undefined,
            password,
            planCode,
          },
        },
      );
      setStoredTokens(res.accessToken, res.refreshToken);
      toast.success('Welcome to Biznex ERP! Your 14-day Free Trial workspace is ready.');
      router.replace('/mother/businesses/new');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Signup failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-10">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-white p-8 shadow-2xl">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-600 text-lg font-extrabold text-white">
              B
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">
                Launch Your Biznex ERP Workspace
              </h1>
              <p className="text-xs text-slate-500">
                14-Day Free Trial · Isolated Multi-Business Cloud Tenant · Bangladesh BDT &amp; Courier Ready
              </p>
            </div>
          </div>
          <Link
            href="/login"
            className="text-xs font-semibold text-teal-700 hover:underline"
          >
            Already have an account? Sign In
          </Link>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Plan Picker */}
          <div>
            <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
              <Sparkles className="h-3.5 w-3.5 text-teal-600" /> Choose Your Trial Plan
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {PLAN_OPTIONS.map((p) => {
                const selected = planCode === p.code;
                return (
                  <button
                    key={p.code}
                    type="button"
                    onClick={() => setPlanCode(p.code)}
                    className={`rounded-xl border p-3 text-left transition ${
                      selected
                        ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-600'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">{p.name}</span>
                      <span className="font-mono text-xs font-extrabold text-teal-700">
                        {p.price}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">{p.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 text-xs sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">
                Company / Group Name *
              </span>
              <input
                required
                value={organizationName}
                onChange={(e) => handleOrgName(e.target.value)}
                placeholder="e.g., Bengal Agro & Commerce Group"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">
                Tenant Slug *
              </span>
              <input
                required
                value={organizationSlug}
                onChange={(e) => setOrganizationSlug(e.target.value)}
                placeholder="bengal-agro-group"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">
                Owner Full Name *
              </span>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Md. Tanvir Hasan"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">
                Phone (Bangladesh)
              </span>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="017XXXXXXXX"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">
                Owner Email *
              </span>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@company.com"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">
                Password (min 8 chars) *
              </span>
              <input
                required
                type="password"
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Strong password"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 py-3 text-sm font-bold text-white transition hover:bg-slate-800 disabled:opacity-60"
          >
            <CheckCircle2 className="h-4 w-4 text-teal-400" />
            {submitting
              ? 'Provisioning Isolated Tenant...'
              : 'Create My Isolated ERP Tenant (14-Day Free Trial)'}
          </button>
        </form>
      </div>
    </div>
  );
}
