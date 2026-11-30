import React from 'react';
import { BusinessWorkspaceClient } from './BusinessWorkspaceClient';

export default async function BusinessWorkspacePage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <BusinessWorkspaceClient businessId={businessId} />;
}
