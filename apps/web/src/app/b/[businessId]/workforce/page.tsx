import { WorkforceClient } from './WorkforceClient';

export default async function WorkforcePage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <WorkforceClient businessId={businessId} />;
}
