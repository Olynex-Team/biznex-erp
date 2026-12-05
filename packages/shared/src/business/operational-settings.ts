import { z } from 'zod';
import { normalizeBdPhone } from '../phone/bd-phone';

export const WhatsAppTemplatesSchema = z.object({
  confirmBn: z
    .string()
    .default(
      'আসসালামু আলাইকুম {name}, {businessName} থেকে আপনার অর্ডার #{orderNumber} (মোট ৳{total}) কনফার্ম করা হয়েছে। শীঘ্রই পার্সেল পাঠানো হবে।',
    ),
  noAnswerBn: z
    .string()
    .default(
      'আসসালামু আলাইকুম {name}, {businessName} থেকে আপনার অর্ডার #{orderNumber} কনফার্ম করার জন্য কল দিয়েছিলাম কিন্তু সংযোগ পাইনি। অনুগ্রহ করে এই নম্বরে রিপ্লাই দিন।',
    ),
  advancePaymentBn: z
    .string()
    .default(
      'আসসালামু আলাইকুম {name}, আপনার অর্ডার #{orderNumber} (মোট ৳{total}) প্রসেস করতে অনুগ্রহ করে ডেলিভারি চার্জ অগ্রিম পাঠিয়ে স্ক্রিনশট/TrxID দিন।',
    ),
  abandonedBn: z
    .string()
    .default(
      'আসসালামু আলাইকুম {name}, {businessName}-এ আপনি অর্ডার করার চেষ্টা করেছিলেন কিন্তু সম্পন্ন হয়নি। অর্ডারটি কনফার্ম করতে চাইলে আমাদের জানান!',
    ),
});

export const SmsTemplatesSchema = z.object({
  placed: z
    .string()
    .default(
      'Thanks {name}! Order #{orderNumber} (Tk {total}) received at {businessName}.',
    ),
  confirmed: z
    .string()
    .default(
      'Dear {name}, your order #{orderNumber} (Tk {total}) is confirmed by {businessName}.',
    ),
  dispatched: z
    .string()
    .default(
      'Dear {name}, order #{orderNumber} is shipped! Track: {trackingUrl} - {businessName}',
    ),
  delivered: z
    .string()
    .default(
      'Thank you {name} for receiving order #{orderNumber} from {businessName}!',
    ),
});

export const SmsAutomationRulesSchema = z.object({
  onOrderPlaced: z.boolean().default(false),
  onOrderConfirmed: z.boolean().default(false),
  onOrderDispatched: z.boolean().default(false),
  onOrderDelivered: z.boolean().default(false),
  templates: SmsTemplatesSchema.default({
    placed: 'Thanks {name}! Order #{orderNumber} (Tk {total}) received at {businessName}.',
    confirmed: 'Dear {name}, your order #{orderNumber} (Tk {total}) is confirmed by {businessName}.',
    dispatched: 'Dear {name}, order #{orderNumber} is shipped! Track: {trackingUrl} - {businessName}',
    delivered: 'Thank you {name} for receiving order #{orderNumber} from {businessName}!',
  }),
});

export const BusinessOperationalSettingsSchema = z.object({
  defaultCourier: z.enum(['STEADFAST', 'PATHAO', 'REDX', 'MANUAL']).default('STEADFAST'),
  autoBookCourierOnConfirm: z.boolean().default(false),
  defaultInsideDhakaBdt: z.number().min(0).default(80),
  defaultSubDhakaBdt: z.number().min(0).default(100),
  defaultOutsideDhakaBdt: z.number().min(0).default(130),
  freeShippingMinOrderBdt: z.number().min(0).default(0),
  duplicateWindowHours: z.number().int().min(1).max(720).default(24),
  fraudAutoRiskThresholdPct: z.number().min(0).max(100).default(60),
  invoiceFooterNote: z.string().max(400).default(''),
  capexRecoveryMode: z
    .enum(['REVENUE_PCT', 'PROFIT_PCT', 'SEPARATE_ONLY', 'FIXED_DEPRECIATION'])
    .default('REVENUE_PCT'),
  capexRecoveryPct: z.number().min(0).max(100).default(10),
  includeDepreciationInOperatingPnl: z.boolean().default(false),
  expenseApprovalThresholdBdt: z.number().min(0).default(0),
  poApprovalThresholdBdt: z.number().min(0).default(0),
  autoAlertPhone: z.string().max(30).default(''),
  enableLowStockAlerts: z.boolean().default(true),
  enableFefoExpiryAlerts: z.boolean().default(true),
  enableAutoCourierPolling: z.boolean().default(true),
  vatEnabled: z.boolean().default(false),
  binNumber: z.string().max(40).default(''),
  tinNumber: z.string().max(40).default(''),
  defaultVatRatePct: z.number().min(0).max(100).default(15),
  vatPricingMode: z.enum(['INCLUSIVE', 'EXCLUSIVE']).default('INCLUSIVE'),
  mushakSeriesPrefix: z.string().max(12).default('M63'),
  whatsappTemplates: WhatsAppTemplatesSchema.default({
    confirmBn:
      'আসসালামু আলাইকুম {name}, {businessName} থেকে আপনার অর্ডার #{orderNumber} (মোট ৳{total}) কনফার্ম করা হয়েছে। শীঘ্রই পার্সেল পাঠানো হবে।',
    noAnswerBn:
      'আসসালামু আলাইকুম {name}, {businessName} থেকে আপনার অর্ডার #{orderNumber} কনফার্ম করার জন্য কল দিয়েছিলাম কিন্তু সংযোগ পাইনি। অনুগ্রহ করে এই নম্বরে রিপ্লাই দিন।',
    advancePaymentBn:
      'আসসালামু আলাইকুম {name}, আপনার অর্ডার #{orderNumber} (মোট ৳{total}) প্রসেস করতে অনুগ্রহ করে ডেলিভারি চার্জ অগ্রিম পাঠিয়ে স্ক্রিনশট/TrxID দিন।',
    abandonedBn:
      'আসসালামু আলাইকুম {name}, {businessName}-এ আপনি অর্ডার করার চেষ্টা করেছিলেন কিন্তু সম্পন্ন হয়নি। অর্ডারটি কনফার্ম করতে চাইলে আমাদের জানান!',
  }),
  smsRules: SmsAutomationRulesSchema.default({
    onOrderPlaced: false,
    onOrderConfirmed: false,
    onOrderDispatched: false,
    onOrderDelivered: false,
    templates: {
      placed: 'Thanks {name}! Order #{orderNumber} (Tk {total}) received at {businessName}.',
      confirmed: 'Dear {name}, your order #{orderNumber} (Tk {total}) is confirmed by {businessName}.',
      dispatched: 'Dear {name}, order #{orderNumber} is shipped! Track: {trackingUrl} - {businessName}',
      delivered: 'Thank you {name} for receiving order #{orderNumber} from {businessName}!',
    },
  }),
});

export type BusinessOperationalSettings = z.infer<typeof BusinessOperationalSettingsSchema>;

export const DEFAULT_OPERATIONAL_SETTINGS: BusinessOperationalSettings =
  BusinessOperationalSettingsSchema.parse({});

export function parseOperationalSettings(raw: unknown): BusinessOperationalSettings {
  if (!raw || typeof raw !== 'object') {
    return DEFAULT_OPERATIONAL_SETTINGS;
  }
  const obj = raw as Record<string, unknown>;
  const parsed = BusinessOperationalSettingsSchema.safeParse({
    ...DEFAULT_OPERATIONAL_SETTINGS,
    ...obj,
    whatsappTemplates: {
      ...DEFAULT_OPERATIONAL_SETTINGS.whatsappTemplates,
      ...(typeof obj.whatsappTemplates === 'object' && obj.whatsappTemplates
        ? (obj.whatsappTemplates as Record<string, unknown>)
        : {}),
    },
    smsRules: {
      ...DEFAULT_OPERATIONAL_SETTINGS.smsRules,
      ...(typeof obj.smsRules === 'object' && obj.smsRules
        ? (obj.smsRules as Record<string, unknown>)
        : {}),
      templates: {
        ...DEFAULT_OPERATIONAL_SETTINGS.smsRules.templates,
        ...(typeof obj.smsRules === 'object' &&
        obj.smsRules &&
        typeof (obj.smsRules as Record<string, unknown>).templates === 'object' &&
        (obj.smsRules as Record<string, unknown>).templates
          ? ((obj.smsRules as Record<string, unknown>).templates as Record<string, unknown>)
          : {}),
      },
    },
  });
  return parsed.success ? parsed.data : DEFAULT_OPERATIONAL_SETTINGS;
}

export function renderMessageTemplate(
  template: string,
  vars: Record<string, string | number | null | undefined>,
): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key: string) => {
    const val = vars[key];
    return val === null || val === undefined ? '' : String(val);
  });
}

/**
 * Generates a ready-to-open WhatsApp deep link (`https://wa.me/8801...`) with prefilled message text.
 */
export function buildWhatsAppUrl(
  rawPhone: string,
  template: string,
  vars: Record<string, string | number | null | undefined> = {},
): string {
  const normalized = normalizeBdPhone(rawPhone);
  const digits = normalized ? `88${normalized}` : rawPhone.replace(/[^\d]/g, '');
  const message = renderMessageTemplate(template, vars).trim();
  const base = `https://wa.me/${digits}`;
  return message ? `${base}?text=${encodeURIComponent(message)}` : base;
}
