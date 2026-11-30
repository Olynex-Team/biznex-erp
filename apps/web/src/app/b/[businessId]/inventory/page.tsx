import React from 'react';
import { InventoryClient } from './InventoryClient';

export default async function InventoryPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <InventoryClient businessId={businessId} />;
}
