import React from 'react';
import { PosClient } from './PosClient';

export default async function PosPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <PosClient businessId={businessId} />;
}
