import React from 'react';
import { CatalogClient } from './CatalogClient';

export default async function CatalogPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <CatalogClient businessId={businessId} />;
}
