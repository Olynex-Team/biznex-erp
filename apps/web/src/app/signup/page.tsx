'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from '@/components/ui';
import { apiRequest, setStoredTokens } from '@/lib/api';

const PLAN_OPTIONS = [
  {
    code: 'STARTER',
    name: 'Starter D2C',
    price: '৳1,499/mo',
    desc: '1 Business · 1,500 orders/mo · POS & Couriers',
  },
  {
    code: 'GROWTH',
    name: 'Growth Multi-Brand',
    price: '৳3,999/mo',
    desc: '3 Businesses · 8,000 orders/mo · CFO Reports & B2B',
  },
  {
    code: 'PRO_MFG',
    name: 'Pro Manufacturing',
    price: '৳7,999/mo',
    desc: '8 Businesses · BOM, FEFO, MTO, Procurement & Payroll',
  },
  {
    code: 'ENTERPRISE',
    name: 'Enterprise Group',
    price: '৳14,999/mo',
    desc: 'Unlimited Businesses & Orders · White-Label Ready',
  },
] as const;

export default function SignupPage() {
  const router = useRouter();
  const [organizationName, setOrganizationName] = useState('');
  const [organizationSlug, setOrganizationSlug] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [planCode, setPlanCode] = useState<
    'STARTER' | 'GROWTH' | 'PRO_MFG' | 'ENTERPRISE'
  >('PRO_MFG');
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
      toast.success(
        'Welcome to Biznex ERP! Your 14-day Free Trial workspace is ready.',
      );
      router.replace('/mother/businesses/new');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Signup failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-10">
      <Card className="w-full max-w-2xl border-slate-800 shadow-2xl">
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 border-b border-border pb-5">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-600 text-lg font-extrabold text-white">
              B
            </div>
            <div>
              <CardTitle className="text-xl font-extrabold">
                Launch Your Biznex ERP Workspace
              </CardTitle>
              <CardDescription>
                14-Day Free Trial · Isolated Multi-Business Tenant · Bangladesh BDT &amp; Courier Ready
              </CardDescription>
            </div>
          </div>
          <Link
            href="/login"
            className="text-sm font-bold text-teal-700 hover:underline dark:text-teal-400"
          >
            Already have an account? Sign In
          </Link>
        </CardHeader>

        <CardContent className="pt-6">
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <p className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <Sparkles className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                Choose Your Trial Plan
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                {PLAN_OPTIONS.map((p) => {
                  const selected = planCode === p.code;
                  return (
                    <Button
                      key={p.code}
                      type="button"
                      variant="outline"
                      onClick={() => setPlanCode(p.code)}
                      className={`h-auto flex-col items-start justify-start whitespace-normal rounded-xl p-3.5 text-left ${
                        selected
                          ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-600 dark:bg-teal-950/35'
                          : 'border-border hover:border-teal-500/50'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="text-sm font-bold text-foreground">
                          {p.name}
                        </span>
                        <Badge variant="outline" className="font-mono text-teal-700 dark:text-teal-300">
                          {p.price}
                        </Badge>
                      </div>
                      <p className="mt-1 text-sm font-normal text-muted-foreground">
                        {p.desc}
                      </p>
                    </Button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="org-name">Company / Group Name *</Label>
                <Input
                  id="org-name"
                  required
                  value={organizationName}
                  onChange={(e) => handleOrgName(e.target.value)}
                  placeholder="e.g., Bengal Agro & Commerce Group"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="org-slug">Tenant Slug *</Label>
                <Input
                  id="org-slug"
                  required
                  value={organizationSlug}
                  onChange={(e) => setOrganizationSlug(e.target.value)}
                  placeholder="bengal-agro-group"
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="owner-name">Owner Full Name *</Label>
                <Input
                  id="owner-name"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Md. Tanvir Hasan"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="owner-phone">Phone (Bangladesh)</Label>
                <Input
                  id="owner-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="017XXXXXXXX"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="owner-email">Owner Email *</Label>
                <Input
                  id="owner-email"
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner@company.com"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="owner-pass">Password (min 8 chars) *</Label>
                <Input
                  id="owner-pass"
                  required
                  type="password"
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Strong password"
                />
              </div>
            </div>

            <Button
              type="submit"
              size="lg"
              disabled={submitting}
              className="w-full"
            >
              <CheckCircle2 className="h-4 w-4 text-teal-400" />
              <span>
                {submitting
                  ? 'Provisioning Isolated Tenant...'
                  : 'Create My Isolated ERP Tenant (14-Day Free Trial)'}
              </span>
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
