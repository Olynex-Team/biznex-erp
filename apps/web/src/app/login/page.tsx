'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  BarChart3,
  Boxes,
  CheckCircle2,
  ShieldCheck,
  Truck,
} from 'lucide-react';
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

interface LoginResponse {
  requiresTwoFactor?: boolean;
  message?: string;
  accessToken?: string;
  refreshToken?: string;
  user?: {
    isSuperAdmin: boolean;
    businesses: Array<{ id: string }>;
  };
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('admin@biznex.local');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [needs2fa, setNeeds2fa] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiRequest<LoginResponse>('/auth/login', {
        method: 'POST',
        auth: false,
        body: {
          email,
          password,
          deviceType: 'WEB',
          deviceName:
            typeof navigator !== 'undefined'
              ? navigator.userAgent.slice(0, 80)
              : 'Web',
          ...(needs2fa && totpCode ? { totpCode } : {}),
        },
      });

      if (res.requiresTwoFactor) {
        setNeeds2fa(true);
        toast.info(res.message || 'Enter your 6-digit 2FA authenticator code.');
        return;
      }

      if (res.accessToken && res.refreshToken) {
        setStoredTokens(res.accessToken, res.refreshToken);
        toast.success('Signed in to Biznex ERP');
        if (res.user?.isSuperAdmin) {
          router.replace('/mother');
        } else if (res.user?.businesses?.[0]) {
          router.replace(`/b/${res.user.businesses[0].id}`);
        } else {
          router.replace('/mother');
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-12">
      {/* Left Enterprise Showcase */}
      <div className="hidden flex-col justify-between bg-slate-950 p-10 text-slate-100 lg:col-span-6 lg:flex xl:p-14">
        <div>
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-teal-400 to-teal-600 text-lg font-extrabold text-slate-950 shadow-md">
              B
            </div>
            <div>
              <p className="text-lg font-extrabold tracking-tight text-white">
                Biznex ERP
              </p>
              <p className="text-sm text-slate-400">
                Enterprise Multi-Business Commerce &amp; Manufacturing Suite
              </p>
            </div>
          </div>

          <div className="mt-14 max-w-lg space-y-4">
            <Badge className="bg-teal-500/15 text-teal-300 ring-1 ring-teal-500/30">
              Bangladesh Ready · BDT (৳) · Asia/Dhaka
            </Badge>
            <h2 className="text-3xl font-extrabold leading-tight tracking-tight text-white">
              From Raw Materials &amp; Imports to Real Net Profit.
            </h2>
            <p className="text-base leading-relaxed text-slate-400">
              Run isolated D2C brands, food/perishable FEFO batches, bespoke
              make-to-order workshops, quick POS counters, and wholesale B2B
              dealers under one unified Mother Command Ledger.
            </p>
          </div>

          <div className="mt-10 grid max-w-lg gap-3.5 sm:grid-cols-2">
            {(
              [
                {
                  icon: Boxes,
                  title: 'BOM, FEFO & MTO',
                  desc: 'Batch expiry, custom job specs & FIFO stock valuation.',
                },
                {
                  icon: Truck,
                  title: 'Steadfast · Pathao · RedX',
                  desc: 'Smart fraud shield, 4×6 Bangla labels & COD CSV payout.',
                },
                {
                  icon: BarChart3,
                  title: 'True Unit Economics',
                  desc: 'Auto double-entry ledger, ad CPA & reorder forecasting.',
                },
                {
                  icon: CheckCircle2,
                  title: 'Zero-Mix Multi-Brand',
                  desc: 'Strictly isolated workspaces with role-based staff RBAC.',
                },
              ] as const
            ).map(({ icon: Icon, title, desc }) => (
              <div
                key={title}
                className="rounded-xl border border-slate-800 bg-slate-900/70 p-4"
              >
                <Icon className="h-5 w-5 text-teal-400" />
                <p className="mt-2 text-sm font-bold text-white">{title}</p>
                <p className="mt-1 text-sm leading-snug text-slate-400">
                  {desc}
                </p>
              </div>
            ))}
          </div>
        </div>

        <p className="text-sm text-slate-500">
          Integer poisha double-entry accounting · Automated BullMQ background sync
        </p>
      </div>

      {/* Right Sign-In Card */}
      <div className="flex items-center justify-center bg-background px-4 py-12 lg:col-span-6">
        <Card className="w-full max-w-md border-border shadow-xl">
          <CardHeader className="space-y-1.5 pb-4">
            <div className="mb-2 flex items-center gap-2.5 lg:hidden">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-600 text-base font-extrabold text-white">
                B
              </div>
              <span className="text-base font-extrabold text-foreground">
                Biznex ERP
              </span>
            </div>
            <CardTitle className="text-xl font-extrabold">
              Sign In to Workspace
            </CardTitle>
            <CardDescription>
              Single login across Mother Command &amp; your assigned businesses.
            </CardDescription>
          </CardHeader>

          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="login-email">Email Address</Label>
                <Input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@biznex.local"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="login-password">Password</Label>
                <Input
                  id="login-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                />
              </div>

              {needs2fa && (
                <div className="space-y-1.5 rounded-xl border border-teal-200 bg-teal-50/70 p-3 dark:border-teal-900 dark:bg-teal-950/35">
                  <Label
                    htmlFor="login-totp"
                    className="flex items-center gap-1.5 text-teal-800 dark:text-teal-300"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    Authenticator 6-Digit Code
                  </Label>
                  <Input
                    id="login-totp"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={totpCode}
                    onChange={(e) =>
                      setTotpCode(e.target.value.replace(/\D/g, ''))
                    }
                    placeholder="000000"
                    className="text-center font-mono text-lg tracking-widest"
                  />
                </div>
              )}

              <Button
                type="submit"
                size="lg"
                disabled={submitting}
                className="w-full"
              >
                <span>{submitting ? 'Signing in...' : 'Sign In to Workspace'}</span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </form>

            <div className="mt-6 border-t border-border pt-4 text-center text-sm text-muted-foreground">
              Launching a new company on Biznex SaaS?{' '}
              <Link
                href="/signup"
                className="font-bold text-teal-700 hover:underline dark:text-teal-400"
              >
                Start 14-Day Free Trial
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
