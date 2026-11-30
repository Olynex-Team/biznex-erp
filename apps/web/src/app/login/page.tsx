'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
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
          deviceName: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 80) : 'Web',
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
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-white p-8 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-600 text-lg font-extrabold text-white">
            B
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Biznex ERP</h1>
            <p className="text-xs text-slate-500">
              From Raw Materials to Real Profit
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Email Address
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@biznex.local"
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>

          {needs2fa && (
            <div className="rounded-lg border border-teal-200 bg-teal-50 p-3">
              <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-teal-900">
                <ShieldCheck className="h-4 w-4 text-teal-700" />
                Authenticator 6-Digit Code
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                placeholder="000000"
                className="w-full rounded-lg border border-teal-300 bg-white px-3 py-2 text-center font-mono text-lg tracking-widest text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-slate-900 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
          >
            {submitting ? 'Signing in...' : 'Sign In to Workspace'}
          </button>
        </form>

        <p className="mt-6 text-center text-[11px] text-slate-400">
          Single login across all assigned businesses · Role-based access control
        </p>
        <div className="mt-3 border-t border-slate-100 pt-3 text-center text-xs text-slate-600">
          Launching a new company on Biznex SaaS?{' '}
          <Link href="/signup" className="font-bold text-teal-700 hover:underline">
            Start 14-Day Free Trial
          </Link>
        </div>
      </div>
    </div>
  );
}
