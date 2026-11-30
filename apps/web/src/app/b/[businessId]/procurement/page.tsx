import React, { Suspense } from 'react';
import { ProcurementClient } from './ProcurementClient';

export default async function ProcurementPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return (
    <Suspense fallback={<div className="p-8 text-sm text-muted-foreground">Loading procurement workspace...</div>}>
      <ProcurementClient businessId={businessId} />
    </Suspense>
  );
}
