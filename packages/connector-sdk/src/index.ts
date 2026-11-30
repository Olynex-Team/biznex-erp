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

  submitReturn(payload: {
    orderReference: string;
    reason: string;
    customerPhone?: string;
  }) {
    return this.request<{
      accepted: boolean;
      deduplicated: boolean;
      orderNumber: string;
      inspectionId: string;
    }>('POST', '/connect/returns', payload, `ret-${payload.orderReference}`);
  }
}

export interface MobileTokenStorage {
  getAccessToken(): Promise<string | null> | string | null;
  getRefreshToken(): Promise<string | null> | string | null;
  setTokens(accessToken: string, refreshToken: string): Promise<void> | void;
  clearTokens(): Promise<void> | void;
}

/**
 * Lightweight zero-dependency Mobile SDK for React Native / Expo / Android APK clients.
 * Handles stateless JWT + rotating Refresh Token authentication (deviceType: 'ANDROID' | 'IOS'),
 * Owner Mother Pulse, Moderator Order Intake, and Warehouse Barcode Scanner actions.
 */
export class BiznexMobileClient {
  private readonly baseUrl: string;
  private readonly storage: MobileTokenStorage;

  constructor(config: { baseUrl: string; storage: MobileTokenStorage }) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.storage = config.storage;
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
    auth = true,
  ): Promise<T> {
    const run = async (token: string | null) =>
      fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(auth && token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });

    let accessToken = auth ? await this.storage.getAccessToken() : null;
    let res = await run(accessToken);

    if (res.status === 401 && auth) {
      const refreshToken = await this.storage.getRefreshToken();
      if (refreshToken) {
        const refreshRes = await fetch(`${this.baseUrl}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        });
        if (refreshRes.ok) {
          const rotated = (await refreshRes.json()) as {
            accessToken: string;
            refreshToken: string;
          };
          await this.storage.setTokens(rotated.accessToken, rotated.refreshToken);
          accessToken = rotated.accessToken;
          res = await run(accessToken);
        } else {
          await this.storage.clearTokens();
        }
      }
    }

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Biznex Mobile API ${res.status}: ${text || res.statusText}`);
    }
    return (await res.json()) as T;
  }

  async login(params: {
    email: string;
    password: string;
    totpCode?: string;
    deviceType?: 'ANDROID' | 'IOS';
    deviceName?: string;
  }) {
    const res = await this.request<{
      requiresTwoFactor?: boolean;
      accessToken?: string;
      refreshToken?: string;
      user?: Record<string, unknown>;
    }>(
      'POST',
      '/auth/login',
      {
        ...params,
        deviceType: params.deviceType ?? 'ANDROID',
      },
      false,
    );
    if (res.accessToken && res.refreshToken) {
      await this.storage.setTokens(res.accessToken, res.refreshToken);
    }
    return res;
  }

  getBootstrap() {
    return this.request<Record<string, unknown>>('GET', '/mobile/bootstrap');
  }

  getOwnerPulse() {
    return this.request<Record<string, unknown>>('GET', '/mobile/owner-pulse');
  }

  scanBarcode(businessId: string, code: string) {
    return this.request<Record<string, unknown>>(
      'GET',
      `/mobile/businesses/${businessId}/barcode/${encodeURIComponent(code)}`,
    );
  }

  executeBarcodeAction(
    businessId: string,
    payload: {
      code: string;
      action: 'RECEIVE_STOCK' | 'DAMAGE_WRITE_OFF' | 'MARK_ORDER_PACKED';
      quantity?: number;
      unitCostBdt?: number;
      note?: string;
    },
  ) {
    return this.request<Record<string, unknown>>(
      'POST',
      `/mobile/businesses/${businessId}/barcode/quick-action`,
      payload,
    );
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
