import { ProductionClient } from './ProductionClient';

export default async function ProductionPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <ProductionClient businessId={businessId} />;
}
