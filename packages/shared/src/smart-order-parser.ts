import { normalizeBdPhone } from './phone/bd-phone';

const BANGLA_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

const DHAKA_KEYWORDS = [
  'dhaka',
  'uttara',
  'dhanmondi',
  'mirpur',
  'gulshan',
  'banani',
  'mohammadpur',
  'badda',
  'motijheel',
  'rampura',
  'khilgaon',
  'farmgate',
  'wari',
  'jatrabari',
  'bashundhara',
  'baridhara',
  'tejgaon',
  'moghbazar',
  'malibagh',
  'lalmatia',
  'savar',
  'keraniganj',
  'ঢাকা',
  'উত্তরা',
  'ধানমন্ডি',
  'মিরপুর',
  'গুলশান',
  'বনানী',
  'মোহাম্মদপুর',
  'বাড্ডা',
  'মতিঝিল',
  'রামপুরা',
  'খিলগাঁও',
  'বসুন্ধরা',
  'যাত্রাবাড়ী',
  'যাত্রাবাড়ী',
];

export interface SmartOrderCatalogCandidate {
  id: string;
  sku: string;
  name: string;
  variantName?: string;
}

export interface SmartParsedOrder {
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  deliveryZone: 'DHAKA' | 'OUTSIDE_DHAKA';
  deliveryChargeBdt: number;
  quantity: number;
  matchedVariantId?: string;
  matchedLabel?: string;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
}

function toAsciiDigits(value: string): string {
  return value.replace(/[০-৯]/g, (ch) => BANGLA_DIGITS[ch] ?? ch);
}

function extractPhoneCandidate(rawText: string): {
  phone: string;
  matchedSlice: string | null;
} {
  const ascii = toAsciiDigits(rawText);
  const phoneRegex = /(?:\+?88[\s-]?)?0?1[3-9](?:[\s-]?\d){8}/g;
  const matches = ascii.match(phoneRegex) || [];
  for (const m of matches) {
    const normalized = normalizeBdPhone(m);
    if (normalized) {
      return { phone: normalized, matchedSlice: m };
    }
  }
  return { phone: '', matchedSlice: null };
}

function extractQuantity(rawText: string, phoneStr: string): number {
  const cleaned = toAsciiDigits(rawText).replace(phoneStr || '__NO_PHONE__', ' ');
  const patterns = [
    /(?:qty|quantity|pcs|pc|pieces|piece|pice|টা|টি|পিস|কেজি|kg)\s*[:=-]?\s*(\d{1,3})/i,
    /(\d{1,3})\s*(?:pcs|pc|pieces|piece|pice|qty|x|টা|টি|পিস)/i,
    /\bx\s*(\d{1,3})\b/i,
  ];
  for (const re of patterns) {
    const m = cleaned.match(re);
    if (m && m[1]) {
      const qty = Number(m[1]);
      if (qty >= 1 && qty <= 200) return qty;
    }
  }
  return 1;
}

function stripLabeledPrefix(
  line: string,
  prefixes: RegExp,
): { matched: boolean; value: string } {
  const m = line.match(prefixes);
  if (!m) return { matched: false, value: line };
  return { matched: true, value: line.slice(m[0].length).trim() };
}

/**
 * Parses unstructured Bangladesh WhatsApp / Facebook Messenger order messages
 * (supports English + Bangla Unicode labels and Bangla numerals) into structured order fields.
 */
export function parseSmartOrderText(
  rawText: string,
  catalog: SmartOrderCatalogCandidate[] = [],
): SmartParsedOrder {
  const text = (rawText || '').trim();
  if (!text) {
    return {
      customerName: '',
      customerPhone: '',
      customerAddress: '',
      deliveryZone: 'OUTSIDE_DHAKA',
      deliveryChargeBdt: 120,
      quantity: 1,
      confidence: 'LOW',
    };
  }

  const { phone } = extractPhoneCandidate(text);
  const quantity = extractQuantity(text, phone);

  const rawLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const lines =
    rawLines.length === 1 && rawLines[0] && rawLines[0].includes(',')
      ? rawLines[0]
          .split(',')
          .map((l) => l.trim())
          .filter(Boolean)
      : rawLines;

  let customerName = '';
  const addressParts: string[] = [];
  const leftoverLines: string[] = [];

  for (const line of lines) {
    const nameMatch = stripLabeledPrefix(
      line,
      /^(?:name|customer\s*name|cust|নাম|কাস্টমার)\s*[:\-–=]\s*/i,
    );
    if (nameMatch.matched && nameMatch.value) {
      customerName = nameMatch.value;
      continue;
    }

    const phoneMatch = stripLabeledPrefix(
      line,
      /^(?:phone|mobile|mob|cell|contact|ফোন|মোবাইল|নাম্বার|নম্বর)\s*[:\-–=]\s*/i,
    );
    if (phoneMatch.matched) {
      continue;
    }

    const addrMatch = stripLabeledPrefix(
      line,
      /^(?:address|addr|location|delivery\s*address|ঠিকানা|লোকেশন)\s*[:\-–=]\s*/i,
    );
    if (addrMatch.matched && addrMatch.value) {
      addressParts.push(addrMatch.value);
      continue;
    }

    const productMatch = stripLabeledPrefix(
      line,
      /^(?:product|item|sku|order|পণ্য|অর্ডার)\s*[:\-–=]\s*/i,
    );
    if (productMatch.matched) {
      continue;
    }

    // Remove pure phone lines
    const asciiDigitsOnly = toAsciiDigits(line).replace(/[^\d]/g, '');
    if (
      phone &&
      asciiDigitsOnly.length >= 10 &&
      normalizeBdPhone(asciiDigitsOnly) === phone
    ) {
      continue;
    }

    leftoverLines.push(line);
  }

  // Fallback heuristics when customer didn't write explicit "Name:" / "Address:" labels
  const cleanLeftovers = leftoverLines.filter((line) => {
    const lower = line.toLowerCase();
    // Skip lines that only describe SKU / qty when catalog matches cleanly
    if (/^\d{1,2}\s*(pcs|pc|টা|টি|পিস)$/i.test(toAsciiDigits(lower))) {
      return false;
    }
    return true;
  });

  if (!customerName && cleanLeftovers.length > 0) {
    // Pick first short line (<= 4 words, no digits) as customer name
    const idx = cleanLeftovers.findIndex(
      (l) => !/\d/.test(toAsciiDigits(l)) && l.split(/\s+/).length <= 4,
    );
    if (idx >= 0) {
      customerName = cleanLeftovers[idx] ?? '';
      cleanLeftovers.splice(idx, 1);
    }
  }

  if (addressParts.length === 0 && cleanLeftovers.length > 0) {
    addressParts.push(...cleanLeftovers);
  }

  const customerAddress = addressParts.join(', ').trim();

  const lowerAll = text.toLowerCase();
  const isDhaka = DHAKA_KEYWORDS.some((kw) => lowerAll.includes(kw));
  const deliveryZone: 'DHAKA' | 'OUTSIDE_DHAKA' = isDhaka
    ? 'DHAKA'
    : 'OUTSIDE_DHAKA';
  const deliveryChargeBdt = isDhaka ? 70 : 120;

  // Match SKU or product name from catalog
  let matchedVariantId: string | undefined;
  let matchedLabel: string | undefined;
  let bestScore = 0;

  for (const cand of catalog) {
    let score = 0;
    const skuLower = cand.sku.toLowerCase();
    if (skuLower.length >= 3 && lowerAll.includes(skuLower)) {
      score += 100;
    }

    const nameTokens = `${cand.name} ${cand.variantName || ''}`
      .toLowerCase()
      .split(/[\s\-_/()]+/)
      .filter((tok) => tok.length >= 3);

    for (const tok of nameTokens) {
      if (lowerAll.includes(tok)) {
        score += 15;
      }
    }

    if (score > bestScore && score >= 30) {
      bestScore = score;
      matchedVariantId = cand.id;
      matchedLabel = `${cand.name}${cand.variantName ? ` — ${cand.variantName}` : ''} (${cand.sku})`;
    }
  }

  let confidence: 'HIGH' | 'MEDIUM' | 'LOW' = 'LOW';
  if (phone && customerAddress && customerName) {
    confidence = 'HIGH';
  } else if (phone && (customerAddress || customerName)) {
    confidence = 'MEDIUM';
  }

  return {
    customerName,
    customerPhone: phone,
    customerAddress,
    deliveryZone,
    deliveryChargeBdt,
    quantity,
    matchedVariantId,
    matchedLabel,
    confidence,
  };
}
