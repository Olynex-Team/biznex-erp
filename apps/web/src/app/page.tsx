'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { getStoredTokens } from '@/lib/api';

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    const { accessToken } = getStoredTokens();
    router.replace(accessToken ? '/mother' : '/login');
  }, [router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
      Redirecting to Biznex ERP...
    </div>
  );
}
