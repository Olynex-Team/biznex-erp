import { createHmac, timingSafeEqual } from 'node:crypto';

export interface ConnectorRequestLogEvent {
  client: 'connector' | 'mobile';
  method: string;
  path: string;
  requestId: string;
  statusCode?: number;
  durationMs: number;
  ok: boolean;
  retried?: boolean;
  error?: string;
}

export type ConnectorRequestLogger = (event: ConnectorRequestLogEvent) => void;

export interface BiznexConnectorConfig {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
  onRequestLog?: ConnectorRequestLogger;
  debug?: boolean;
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
  paymentStatus?: 'UNPAID' | 'PARTIAL' | 'PAID' | 'REFUNDED';
  transactionId?: string;
  couponCode?: string;
  parcelWeightGrams?: number;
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

export interface CatalogProductVariantDto {
  id: string;
  sku: string;
  barcode: string | null;
  variantName: string;
  attributes: Record<string, unknown> | null;
  retailPriceBdt: number;
  compareAtPriceBdt: number | null;
  weightGrams: number | null;
  quantityAvailable: number;
  inStock: boolean;
}

export interface CatalogProductDto {
  id: string;
  name: string;
  slug: string;
  category: string | null;
  description: string | null;
  imageUrl: string | null;
  galleryUrls: string[];
  collections: string[];
  tags: string[];
  deliveryRates: Record<string, unknown> | null;
  packageTiers: unknown[] | null;
  optionDefinitions: unknown[] | null;
  sourcingMode: string;
  isBundle: boolean;
  variants: CatalogProductVariantDto[];
}

export interface CatalogProductsResponse {
  businessId: string;
  count: number;
  products: CatalogProductDto[];
}

export interface FraudCheckResponse {
  normalizedPhone: string;
  riskStatus: 'SAFE' | 'WARNING' | 'RISK' | 'BLOCKED';
  totalParcels: number;
  totalDelivered: number;
  totalCancelled: number;
  successRatePct: number | null;
  blacklistMatches: Array<Record<string, unknown>>;
  providerNote: string | null;
  checkedAt: string | null;
}

export interface ValidateCouponInput {
  code: string;
  subtotalBdt: number;
  deliveryChargeBdt?: number;
  customerPhone?: string;
  productIds?: string[];
  categories?: string[];
}

export interface ValidateCouponResponse {
  valid: boolean;
  reason: string | null;
  discountBdt: number;
  freeShipping: boolean;
  effectiveShippingDiscountBdt: number;
  coupon: Record<string, unknown> | null;
}

export interface OrderTrackingResponse {
  orderNumber: string;
  externalOrderId: string | null;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  totalBdt: number;
  deliveryChargeBdt: number;
  discountBdt: number;
  createdAt: string;
  updatedAt: string;
  items: Array<{
    sku: string;
    title: string;
    variantLabel: string | null;
    quantity: number;
    unitPriceBdt: number;
    lineTotalBdt: number;
  }>;
  shipment: {
    provider: string;
    consignmentId: string | null;
    trackingCode: string | null;
    trackingUrl: string | null;
    status: string;
    providerStatus: string | null;
    dispatchedAt: string | null;
    deliveredAt: string | null;
    lastSyncedAt: string | null;
  } | null;
}

function createSdkRequestId(): string {
  try {
    if (
      typeof globalThis.crypto !== 'undefined' &&
      typeof globalThis.crypto.randomUUID === 'function'
    ) {
      return globalThis.crypto.randomUUID();
    }
  } catch {
    // Fallback below
  }
  return `sdk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function emitSdkLog(
  event: ConnectorRequestLogEvent,
  onRequestLog?: ConnectorRequestLogger,
  debug?: boolean,
) {
  if (onRequestLog) {
    onRequestLog(event);
    return;
  }
  if (debug) {
    const status = event.statusCode !== undefined ? String(event.statusCode) : 'ERR';
    const dur = `${Math.round(event.durationMs)}ms`;
    const errPart = event.error ? ` err="${event.error}"` : '';
    const retryPart = event.retried ? ' [RETRIED]' : '';
    console.debug(
      `[biznex-sdk:${event.client}] ${event.method} ${event.path} ${status} ${dur}${retryPart} req=${event.requestId}${errPart}`,
    );
  }
}

export class BiznexConnectorClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly onRequestLog?: ConnectorRequestLogger;
  private readonly debug?: boolean;

  constructor(config: BiznexConnectorConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.apiKey = config.apiKey;
    this.timeoutMs = config.timeoutMs ?? 10_000;
    this.onRequestLog = config.onRequestLog;
    this.debug = config.debug;
  }

  private async request<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    idempotencyKey?: string,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const requestId = createSdkRequestId();
    const startedAt = Date.now();

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Biznex-Api-Key': this.apiKey,
        'X-Request-Id': requestId,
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

      const serverReqId = res.headers.get('X-Request-Id') || requestId;

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        emitSdkLog(
          {
            client: 'connector',
            method,
            path,
            requestId: serverReqId,
            statusCode: res.status,
            durationMs: Date.now() - startedAt,
            ok: false,
            error: errText || res.statusText,
          },
          this.onRequestLog,
          this.debug,
        );
        throw new Error(`Biznex API ${res.status}: ${errText || res.statusText}`);
      }

      emitSdkLog(
        {
          client: 'connector',
          method,
          path,
          requestId: serverReqId,
          statusCode: res.status,
          durationMs: Date.now() - startedAt,
          ok: true,
        },
        this.onRequestLog,
        this.debug,
      );
      return (await res.json()) as T;
    } catch (err) {
      if (!(err instanceof Error && err.message.startsWith('Biznex API '))) {
        emitSdkLog(
          {
            client: 'connector',
            method,
            path,
            requestId,
            durationMs: Date.now() - startedAt,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          },
          this.onRequestLog,
          this.debug,
        );
      }
      throw err;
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

  getCatalogProducts(params?: {
    search?: string;
    category?: string;
    collection?: string;
    limit?: number;
  }) {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.category) qs.set('category', params.category);
    if (params?.collection) qs.set('collection', params.collection);
    if (params?.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<CatalogProductsResponse>(
      'GET',
      `/connect/catalog/products${suffix}`,
    );
  }

  checkFraud(phone: string, forceRefresh = false) {
    return this.request<FraudCheckResponse>('POST', '/connect/fraud/check', {
      phone,
      forceRefresh,
    });
  }

  validateCoupon(payload: ValidateCouponInput) {
    return this.request<ValidateCouponResponse>(
      'POST',
      '/connect/coupons/validate',
      payload,
    );
  }

  trackOrder(orderReference: string) {
    return this.request<OrderTrackingResponse>(
      'GET',
      `/connect/orders/${encodeURIComponent(orderReference)}/track`,
    );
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
  private readonly onRequestLog?: ConnectorRequestLogger;
  private readonly debug?: boolean;

  constructor(config: {
    baseUrl: string;
    storage: MobileTokenStorage;
    onRequestLog?: ConnectorRequestLogger;
    debug?: boolean;
  }) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.storage = config.storage;
    this.onRequestLog = config.onRequestLog;
    this.debug = config.debug;
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
    auth = true,
  ): Promise<T> {
    const requestId = createSdkRequestId();
    const startedAt = Date.now();
    let retried = false;

    const run = async (token: string | null) =>
      fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'X-Request-Id': requestId,
          ...(auth && token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });

    try {
      let accessToken = auth ? await this.storage.getAccessToken() : null;
      let res = await run(accessToken);

      if (res.status === 401 && auth) {
        const refreshToken = await this.storage.getRefreshToken();
        if (refreshToken) {
          const refreshRes = await fetch(`${this.baseUrl}/auth/refresh`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Request-Id': requestId,
            },
            body: JSON.stringify({ refreshToken }),
          });
          if (refreshRes.ok) {
            retried = true;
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

      const serverReqId = res.headers.get('X-Request-Id') || requestId;

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        emitSdkLog(
          {
            client: 'mobile',
            method,
            path,
            requestId: serverReqId,
            statusCode: res.status,
            durationMs: Date.now() - startedAt,
            ok: false,
            retried,
            error: text || res.statusText,
          },
          this.onRequestLog,
          this.debug,
        );
        throw new Error(`Biznex Mobile API ${res.status}: ${text || res.statusText}`);
      }

      emitSdkLog(
        {
          client: 'mobile',
          method,
          path,
          requestId: serverReqId,
          statusCode: res.status,
          durationMs: Date.now() - startedAt,
          ok: true,
          retried,
        },
        this.onRequestLog,
        this.debug,
      );
      return (await res.json()) as T;
    } catch (err) {
      if (!(err instanceof Error && err.message.startsWith('Biznex Mobile API '))) {
        emitSdkLog(
          {
            client: 'mobile',
            method,
            path,
            requestId,
            durationMs: Date.now() - startedAt,
            ok: false,
            retried,
            error: err instanceof Error ? err.message : String(err),
          },
          this.onRequestLog,
          this.debug,
        );
      }
      throw err;
    }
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
