import React, { Suspense } from 'react';
import { BusinessWorkspaceClient } from './BusinessWorkspaceClient';

export default async function BusinessWorkspacePage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return (
    <Suspense fallback={<div className="p-8 text-sm text-muted-foreground">Loading business workspace...</div>}>
      <BusinessWorkspaceClient businessId={businessId} />
    </Suspense>
  );
}
