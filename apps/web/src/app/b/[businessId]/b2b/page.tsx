import { B2bClient } from './B2bClient';

export default async function B2bPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <B2bClient businessId={businessId} />;
}
