import React from 'react';
import { ExpensesClient } from './ExpensesClient';

export default async function ExpensesPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <ExpensesClient businessId={businessId} />;
}
