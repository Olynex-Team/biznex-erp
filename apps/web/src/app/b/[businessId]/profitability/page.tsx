import { ProfitabilityClient } from './ProfitabilityClient';

export default async function ProfitabilityPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <ProfitabilityClient businessId={businessId} />;
}
