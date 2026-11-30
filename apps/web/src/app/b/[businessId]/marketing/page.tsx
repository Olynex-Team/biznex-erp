import React from 'react';
import { MarketingClient } from './MarketingClient';

export default async function MarketingPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <MarketingClient businessId={businessId} />;
}
