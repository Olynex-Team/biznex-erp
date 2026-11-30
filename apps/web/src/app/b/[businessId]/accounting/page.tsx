import { AccountingClient } from './AccountingClient';

export default async function AccountingPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <AccountingClient businessId={businessId} />;
}
