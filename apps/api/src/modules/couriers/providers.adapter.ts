import { CourierProvider } from '@biznex/database';
import { loggedFetch } from '@biznex/logger';
import { apiNestLogger } from '../../common/logging/logging.module';

const courierLogger = apiNestLogger.getLogger().child('CourierAdapter');

export interface CourierBookingPayload {
  invoice: string;
  recipientName: string;
  recipientPhone: string;
  recipientAddress: string;
  codAmountBdt: number;
  note?: string;
  itemDescription?: string;
  weightKg?: number;
}

export interface CourierBookingResponse {
  provider: CourierProvider;
  consignmentId: string;
  trackingCode: string;
  trackingUrl?: string;
  providerStatus: string;
  deliveryFeeBdt: number;
  raw: Record<string, unknown>;
}

export interface CourierLiveStatusResponse {
  provider: CourierProvider;
  providerStatus: string;
  normalizedStatus:
    | 'BOOKED'
    | 'IN_TRANSIT'
    | 'DELIVERED'
    | 'PARTIAL_DELIVERED'
    | 'RETURN_IN_TRANSIT'
    | 'RETURNED'
    | 'CANCELLED';
  raw: Record<string, unknown>;
}

export interface BDCourierScoreResult {
  success: boolean;
  phone: string;
  totalParcels: number;
  totalDelivered: number;
  totalCancelled: number;
  successRatePct: number | null;
  rawCourierData: Record<string, unknown>;
  error?: string;
}

export function normalizeCourierStatus(
  rawStatus?: string,
): CourierLiveStatusResponse['normalizedStatus'] {
  const s = (rawStatus || '').toLowerCase().trim();
  if (s.includes('partial')) return 'PARTIAL_DELIVERED';
  if (s === 'delivered' || s.includes('delivered_approval_pending')) return 'DELIVERED';
  if (s.includes('return') && s.includes('transit')) return 'RETURN_IN_TRANSIT';
  if (s.includes('return')) return 'RETURNED';
  if (s.includes('cancel')) return 'CANCELLED';
  if (
    s.includes('transit') ||
    s.includes('pickup') ||
    s.includes('picked') ||
    s.includes('assign') ||
    s.includes('hub') ||
    s.includes('hold')
  ) {
    return 'IN_TRANSIT';
  }
  return 'BOOKED';
}

export async function bookWithSteadfast(
  secrets: Record<string, string>,
  payload: CourierBookingPayload,
): Promise<CourierBookingResponse> {
  const baseUrl = (
    secrets.baseUrl || 'https://portal.packzy.com/api/v1'
  ).replace(/\/+$/, '');
  const apiKey = secrets.apiKey;
  const secretKey = secrets.secretKey;
  if (!apiKey || !secretKey) {
    throw new Error('Steadfast credentials missing apiKey or secretKey in vault.');
  }

  const res = await loggedFetch(
    courierLogger,
    `${baseUrl}/create_order`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Api-Key': apiKey,
        'Secret-Key': secretKey,
      },
      body: JSON.stringify({
        invoice: payload.invoice,
        recipient_name: payload.recipientName,
        recipient_phone: payload.recipientPhone,
        recipient_address: payload.recipientAddress,
        cod_amount: Math.round(payload.codAmountBdt),
        note: payload.note || '',
        ...(payload.itemDescription ? { item_description: payload.itemDescription } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    },
    { provider: 'STEADFAST', target: 'create_order' },
  );

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const consignment = (data.consignment || data) as Record<string, unknown>;
  if (!res.ok || !consignment.consignment_id) {
    throw new Error(
      `Steadfast booking failed (${res.status}): ${JSON.stringify(data).slice(0, 220)}`,
    );
  }

  const consignmentId = String(consignment.consignment_id);
  const trackingCode = String(consignment.tracking_code || consignmentId);
  return {
    provider: CourierProvider.STEADFAST,
    consignmentId,
    trackingCode,
    trackingUrl: `https://steadfast.com.bd/t/${trackingCode}`,
    providerStatus: String(consignment.status || 'in_review'),
    deliveryFeeBdt: Number(consignment.delivery_charge || 0),
    raw: data,
  };
}

export async function checkSteadfastLiveStatus(
  secrets: Record<string, string>,
  consignmentId: string,
): Promise<CourierLiveStatusResponse> {
  const baseUrl = (
    secrets.baseUrl || 'https://portal.packzy.com/api/v1'
  ).replace(/\/+$/, '');
  const res = await loggedFetch(
    courierLogger,
    `${baseUrl}/status_by_cid/${encodeURIComponent(consignmentId)}`,
    {
      headers: {
        'Api-Key': secrets.apiKey || '',
        'Secret-Key': secrets.secretKey || '',
      },
      signal: AbortSignal.timeout(12_000),
    },
    { provider: 'STEADFAST', target: 'status_by_cid' },
  );
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const rawStatus = String(data.delivery_status || data.status || 'in_review');
  return {
    provider: CourierProvider.STEADFAST,
    providerStatus: rawStatus,
    normalizedStatus: normalizeCourierStatus(rawStatus),
    raw: data,
  };
}

export async function bookWithPathao(
  secrets: Record<string, string>,
  payload: CourierBookingPayload,
): Promise<CourierBookingResponse> {
  const baseUrl = (
    secrets.baseUrl || 'https://api-hermes.pathao.com'
  ).replace(/\/+$/, '');
  const clientId = secrets.clientId || secrets.apiKey;
  const clientSecret = secrets.clientSecret || secrets.secretKey;
  const username = secrets.username;
  const password = secrets.password;
  const storeId = Number(secrets.storeId || 0);

  if (!clientId || !clientSecret || !username || !password || !storeId) {
    throw new Error(
      'Pathao credentials require clientId, clientSecret, username, password, and storeId in vault.',
    );
  }

  const tokenRes = await loggedFetch(
    courierLogger,
    `${baseUrl}/aladdin/api/v1/issue-token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        username,
        password,
        grant_type: 'password',
      }),
      signal: AbortSignal.timeout(12_000),
    },
    { provider: 'PATHAO', target: 'issue-token' },
  );
  const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
  };
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(`Pathao token auth failed (${tokenRes.status}).`);
  }

  const orderRes = await loggedFetch(
    courierLogger,
    `${baseUrl}/aladdin/api/v1/orders`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenJson.access_token}`,
      },
      body: JSON.stringify({
        store_id: storeId,
        merchant_order_id: payload.invoice,
        recipient_name: payload.recipientName,
        recipient_phone: payload.recipientPhone,
        recipient_address: payload.recipientAddress,
        delivery_type: 48,
        item_type: 2,
        special_instruction: payload.note || '',
        item_quantity: 1,
        item_weight: payload.weightKg || 0.5,
        amount_to_collect: Math.round(payload.codAmountBdt),
        item_description: payload.itemDescription || payload.invoice,
      }),
      signal: AbortSignal.timeout(15_000),
    },
    { provider: 'PATHAO', target: 'create_order' },
  );

  const data = (await orderRes.json().catch(() => ({}))) as {
    data?: Record<string, unknown>;
  };
  const d = data.data || (data as Record<string, unknown>);
  if (!orderRes.ok || !d.consignment_id) {
    throw new Error(
      `Pathao booking failed (${orderRes.status}): ${JSON.stringify(data).slice(0, 220)}`,
    );
  }

  const consignmentId = String(d.consignment_id);
  return {
    provider: CourierProvider.PATHAO,
    consignmentId,
    trackingCode: consignmentId,
    trackingUrl: `https://merchant.pathao.com/tracking?consignment_id=${consignmentId}`,
    providerStatus: String(d.order_status || 'Pending'),
    deliveryFeeBdt: Number(d.delivery_fee || 0),
    raw: data as Record<string, unknown>,
  };
}

export async function bookWithRedx(
  secrets: Record<string, string>,
  payload: CourierBookingPayload,
): Promise<CourierBookingResponse> {
  const baseUrl = (
    secrets.baseUrl || 'https://openapi.redx.com.bd/v1.0.0-beta'
  ).replace(/\/+$/, '');
  const token = secrets.apiKey || secrets.token;
  if (!token) {
    throw new Error('RedX credentials require apiKey/token in vault.');
  }

  const res = await loggedFetch(
    courierLogger,
    `${baseUrl}/parcel`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'API-ACCESS-TOKEN': `Bearer ${token}`,
      },
      body: JSON.stringify({
        customer_name: payload.recipientName,
        customer_phone: payload.recipientPhone,
        delivery_area: secrets.defaultDeliveryArea || 'Dhaka',
        delivery_area_id: Number(secrets.defaultDeliveryAreaId || 1),
        customer_address: payload.recipientAddress,
        merchant_invoice_id: payload.invoice,
        cash_collection_amount: Math.round(payload.codAmountBdt),
        parcel_weight: Math.round((payload.weightKg || 0.5) * 1000),
        instruction: payload.note || '',
        value: Math.round(payload.codAmountBdt),
      }),
      signal: AbortSignal.timeout(15_000),
    },
    { provider: 'REDX', target: 'create_parcel' },
  );

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || !data.tracking_id) {
    throw new Error(
      `RedX booking failed (${res.status}): ${JSON.stringify(data).slice(0, 220)}`,
    );
  }

  const trackingId = String(data.tracking_id);
  return {
    provider: CourierProvider.REDX,
    consignmentId: trackingId,
    trackingCode: trackingId,
    trackingUrl: `https://redx.com.bd/track-global-parcel/?trackingId=${trackingId}`,
    providerStatus: 'pickup-pending',
    deliveryFeeBdt: Number(data.delivery_charge || 0),
    raw: data,
  };
}

export async function checkPathaoLiveStatus(
  secrets: Record<string, string>,
  consignmentId: string,
): Promise<CourierLiveStatusResponse> {
  const baseUrl = (
    secrets.baseUrl || 'https://api-hermes.pathao.com'
  ).replace(/\/+$/, '');
  const clientId = secrets.clientId || secrets.apiKey;
  const clientSecret = secrets.clientSecret || secrets.secretKey;
  const username = secrets.username;
  const password = secrets.password;

  if (!clientId || !clientSecret || !username || !password) {
    throw new Error('Pathao credentials missing in vault.');
  }

  const tokenRes = await loggedFetch(
    courierLogger,
    `${baseUrl}/aladdin/api/v1/issue-token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        username,
        password,
        grant_type: 'password',
      }),
      signal: AbortSignal.timeout(12_000),
    },
    { provider: 'PATHAO', target: 'issue-token' },
  );
  const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
  };
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(`Pathao token auth failed (${tokenRes.status}).`);
  }

  const res = await loggedFetch(
    courierLogger,
    `${baseUrl}/aladdin/api/v1/orders/${encodeURIComponent(consignmentId)}/info`,
    {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      signal: AbortSignal.timeout(12_000),
    },
    { provider: 'PATHAO', target: 'order-info' },
  );
  const data = (await res.json().catch(() => ({}))) as {
    data?: Record<string, unknown>;
  };
  const d = data.data || (data as Record<string, unknown>);
  const rawStatus = String(d.order_status || d.order_status_slug || 'Pending');
  return {
    provider: CourierProvider.PATHAO,
    providerStatus: rawStatus,
    normalizedStatus: normalizeCourierStatus(rawStatus),
    raw: data as Record<string, unknown>,
  };
}

export async function checkRedxLiveStatus(
  secrets: Record<string, string>,
  trackingId: string,
): Promise<CourierLiveStatusResponse> {
  const baseUrl = (
    secrets.baseUrl || 'https://openapi.redx.com.bd/v1.0.0-beta'
  ).replace(/\/+$/, '');
  const token = secrets.apiKey || secrets.token;
  if (!token) {
    throw new Error('RedX credentials require apiKey/token in vault.');
  }

  const res = await loggedFetch(
    courierLogger,
    `${baseUrl}/parcel/info/${encodeURIComponent(trackingId)}`,
    {
      headers: { 'API-ACCESS-TOKEN': `Bearer ${token}` },
      signal: AbortSignal.timeout(12_000),
    },
    { provider: 'REDX', target: 'parcel-info' },
  );
  const data = (await res.json().catch(() => ({}))) as {
    parcel?: Record<string, unknown>;
  };
  const parcel = data.parcel || (data as Record<string, unknown>);
  const rawStatus = String(parcel.status || 'pickup-pending');
  return {
    provider: CourierProvider.REDX,
    providerStatus: rawStatus,
    normalizedStatus: normalizeCourierStatus(rawStatus),
    raw: data as Record<string, unknown>,
  };
}

export async function queryBDCourierFraud(
  secrets: Record<string, string> | null,
  normalizedPhone: string,
): Promise<BDCourierScoreResult> {
  const apiKey = secrets?.apiKey || process.env.BDCOURIER_API_KEY;
  const baseUrl = (
    secrets?.baseUrl ||
    process.env.BDCOURIER_BASE_URL ||
    'https://bdcourier.com/api'
  ).replace(/\/+$/, '');

  if (!apiKey) {
    return {
      success: false,
      phone: normalizedPhone,
      totalParcels: 0,
      totalDelivered: 0,
      totalCancelled: 0,
      successRatePct: null,
      rawCourierData: {},
      error: 'BDCourier API key not configured in business vault.',
    };
  }

  try {
    const res = await loggedFetch(
      courierLogger,
      `${baseUrl}/courier-check`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({ phone: normalizedPhone }),
        signal: AbortSignal.timeout(10_000),
      },
      { provider: 'BDCOURIER', target: 'courier-check' },
    );

    if (!res.ok) {
      return {
        success: false,
        phone: normalizedPhone,
        totalParcels: 0,
        totalDelivered: 0,
        totalCancelled: 0,
        successRatePct: null,
        rawCourierData: {},
        error: `BDCourier returned HTTP ${res.status}`,
      };
    }

    const json = (await res.json()) as Record<string, unknown>;
    const courierData = (json.courierData ||
      json.courier_data ||
      json.data ||
      json) as Record<string, Record<string, unknown>>;

    let totalParcels = 0;
    let totalDelivered = 0;
    let totalCancelled = 0;

    for (const name of [
      'steadfast',
      'pathao',
      'redx',
      'paperfly',
      'parceldex',
      'carrybee',
    ]) {
      const cd = courierData?.[name];
      if (!cd) continue;
      totalParcels += Number(
        cd.total_parcel ?? cd.total_parcels ?? cd.total ?? 0,
      );
      totalDelivered += Number(
        cd.success_parcel ?? cd.total_delivered ?? cd.delivered ?? cd.success ?? 0,
      );
      totalCancelled += Number(
        cd.cancelled_parcel ?? cd.total_cancelled ?? cd.cancelled ?? cd.returned ?? 0,
      );
    }

    const summary = courierData?.summary as Record<string, unknown> | undefined;
    if (totalParcels === 0 && summary) {
      totalParcels = Number(summary.total_parcel ?? 0);
      totalDelivered = Number(summary.success_parcel ?? 0);
      totalCancelled = Number(summary.cancelled_parcel ?? 0);
    }

    const successRatePct =
      totalParcels > 0
        ? Math.round((totalDelivered / totalParcels) * 10000) / 100
        : null;

    return {
      success: true,
      phone: normalizedPhone,
      totalParcels,
      totalDelivered,
      totalCancelled,
      successRatePct,
      rawCourierData: courierData,
    };
  } catch (err) {
    return {
      success: false,
      phone: normalizedPhone,
      totalParcels: 0,
      totalDelivered: 0,
      totalCancelled: 0,
      successRatePct: null,
      rawCourierData: {},
      error: err instanceof Error ? err.message : 'BDCourier request failed',
    };
  }
}
