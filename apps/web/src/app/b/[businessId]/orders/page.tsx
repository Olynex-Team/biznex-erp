import React from 'react';
import { OrdersClient } from './OrdersClient';

export default async function OrdersPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <OrdersClient businessId={businessId} />;
}
