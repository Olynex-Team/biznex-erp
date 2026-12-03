import { OperationsHubClient } from './OperationsHubClient';

export default async function OperationsHubPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <OperationsHubClient businessId={businessId} />;
}
