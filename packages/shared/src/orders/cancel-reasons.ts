export interface OrderCancelReason {
  code: string;
  labelEn: string;
  labelBn: string;
  isFraudSignal?: boolean;
}

export const ORDER_CANCEL_REASONS: ReadonlyArray<OrderCancelReason> = [
  { code: 'NO_ANSWER', labelEn: 'No Answer / Phone Unreachable', labelBn: 'ফোন রিসিভ করছে না' },
  { code: 'SWITCHED_OFF', labelEn: 'Wrong Number / Switched Off', labelBn: 'ভুল নম্বর / ফোন বন্ধ' },
  { code: 'DUPLICATE', labelEn: 'Duplicate Order', labelBn: 'ডুপ্লিকেট অর্ডার' },
  { code: 'CUSTOMER_REFUSED', labelEn: 'Customer Changed Mind', labelBn: 'কাস্টমার নিতে চাচ্ছে না' },
  { code: 'PRICE_HIGH', labelEn: 'Price Objection', labelBn: 'দাম বেশি বলছে' },
  { code: 'DELIVERY_CHARGE', labelEn: 'Delivery Charge Issue', labelBn: 'ডেলিভারি চার্জ নিয়ে সমস্যা' },
  { code: 'ORDER_LATER', labelEn: 'Will Order Later', labelBn: 'পরে অর্ডার করবে' },
  { code: 'OUT_OF_STOCK', labelEn: 'Out of Stock', labelBn: 'স্টক শেষ' },
  { code: 'FAKE_ORDER', labelEn: 'Fake / Prank Order', labelBn: 'ফেক অর্ডার', isFraudSignal: true },
  { code: 'OTHER', labelEn: 'Other Reason', labelBn: 'অন্যান্য কারণ' },
];

export function getCancelReasonLabel(
  code?: string | null,
  locale: 'en' | 'bn' = 'en',
): string {
  if (!code) return locale === 'bn' ? 'অনির্ধারিত' : 'Unspecified';
  const match = ORDER_CANCEL_REASONS.find((r) => r.code === code);
  if (!match) return code;
  return locale === 'bn' ? match.labelBn : match.labelEn;
}
