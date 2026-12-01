import { CustomersClient } from './CustomersClient';

export default async function BusinessCustomersPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <CustomersClient businessId={businessId} />;
}
