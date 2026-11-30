import React from 'react';
import { CouriersClient } from './CouriersClient';

export default async function CouriersPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <CouriersClient businessId={businessId} />;
}
