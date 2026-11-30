import React, { Suspense } from 'react';
import { OrdersClient } from './OrdersClient';

export default async function OrdersPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return (
    <Suspense fallback={<div className="p-8 text-sm text-muted-foreground">Loading orders workspace...</div>}>
      <OrdersClient businessId={businessId} />
    </Suspense>
  );
}
