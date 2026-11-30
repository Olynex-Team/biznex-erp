import { ProcurementClient } from './ProcurementClient';

export default async function ProcurementPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <ProcurementClient businessId={businessId} />;
}
