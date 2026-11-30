import { MtoClient } from './MtoClient';

export default async function MtoPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <MtoClient businessId={businessId} />;
}
