import { ReportsHubClient } from './ReportsHubClient';

export default async function BusinessReportsPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <ReportsHubClient businessId={businessId} />;
}
