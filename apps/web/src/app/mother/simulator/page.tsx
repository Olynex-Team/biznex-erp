'use client';

import React from 'react';
import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/ui';
import { ProfitSimulator } from '@/components/ProfitSimulator';

export default function SimulatorPage() {
  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          title="E-Commerce & Manufacturing Profit Simulator"
          subtitle="Stress-test selling price, BOM cost, ad CPA, return charges, and delivery rates before launching campaigns."
          badge="Exact Poisha Math"
        />
        <ProfitSimulator />
      </div>
    </AppShell>
  );
}
