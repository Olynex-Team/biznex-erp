import { SmsClient } from './SmsClient';

export default async function SmsAutomationPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <SmsClient businessId={businessId} />;
}
