'use client';

import React from 'react';
import { AppShell } from '@/components/AppShell';
import { ProfitSimulator } from '@/components/ProfitSimulator';

export default function SimulatorPage() {
  return (
    <AppShell>
      <ProfitSimulator />
    </AppShell>
  );
}
