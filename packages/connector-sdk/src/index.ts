import { createHmac, timingSafeEqual } from 'node:crypto';

export interface BiznexConnectorConfig {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
}

export interface IngestOrderItemInput {
  externalSku: string;
  title: string;
  quantity: number;
  unitPriceBdt: number;
  variantLabel?: string;
  mtoSpec?: Record<string, unknown>;
}

export interface IngestOrderInput {
  externalOrderId: string;
  source?: 'WEBSITE' | 'LANDING_PAGE';
  customer: {
    name: string;
    phone: string;
    address: string;
    district?: string;
    upazila?: string;
  };
  items: IngestOrderItemInput[];
  deliveryChargeBdt: number;
  discountBdt?: number;
  paymentMethod?: 'COD' | 'BKASH' | 'NAGAD' | 'EPS' | 'SSLCOMMERZ' | 'BANK';
  advancePaidBdt?: number;
  note?: string;
  customerIp?: string;
  attribution?: {
    utmSource?: string;
    utmMedium?: string;
    utmCampaign?: string;
    utmContent?: string;
    fbclid?: string;
    landingPage?: string;
  };
}

export interface IngestAbandonedCheckoutInput {
  externalSessionId: string;
  customerName?: string;
  phone: string;
  address?: string;
  items: Array<{ externalSku: string; title: string; quantity: number; unitPriceBdt: number }>;
  landingPage?: string;
  utmCampaign?: string;
}

export interface StockQueryResponse {
  businessId: string;
  items: Array<{
    sku: string;
    quantityAvailable: number;
    inStock: boolean;
  }>;
}

export class BiznexConnectorClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  constructor(config: BiznexConnectorConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.apiKey = config.apiKey;
    this.timeoutMs = config.timeoutMs ?? 10_000;
  }

  private async request<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    idempotencyKey?: string,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Biznex-Api-Key': this.apiKey,
      };
      if (idempotencyKey) {
        headers['X-Idempotency-Key'] = idempotencyKey;
      }

      const res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Biznex API ${res.status}: ${errText || res.statusText}`);
      }
      return (await res.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  pushOrder(payload: IngestOrderInput) {
    return this.request<{ accepted: boolean; orderId: string; status: string }>(
      'POST',
      '/connect/orders',
      payload,
      payload.externalOrderId,
    );
  }

  pushAbandonedCheckout(payload: IngestAbandonedCheckoutInput) {
    return this.request<{ accepted: boolean }>(
      'POST',
      '/connect/abandoned',
      payload,
      payload.externalSessionId,
    );
  }

  getStock(skus: string[]) {
    const qs = encodeURIComponent(skus.join(','));
    return this.request<StockQueryResponse>('GET', `/connect/catalog/stock?skus=${qs}`);
  }
}

/**
 * Verifies an outbound Biznex ERP webhook signature (`X-Biznex-Signature: sha256=<hex>`).
 */
export function verifyBiznexWebhookSignature(
  rawBody: string | Buffer,
  signatureHeader: string | undefined,
  webhookSecret: string,
): boolean {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const providedHex = signatureHeader.slice('sha256='.length).trim();
  const expectedHex = createHmac('sha256', webhookSecret)
    .update(rawBody)
    .digest('hex');

  const a = Buffer.from(providedHex, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
