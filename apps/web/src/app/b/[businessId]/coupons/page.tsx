import { CouponsClient } from './CouponsClient';

export default async function CouponsPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <CouponsClient businessId={businessId} />;
}
