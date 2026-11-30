import { PaymentMethod } from '@biznex/database';

export interface NormalizedStorefrontOrder {
  externalOrderId: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  district?: string;
  upazila?: string;
  customerIp?: string;
  customerNote?: string;
  items: Array<{
    sku: string;
    title: string;
    quantity: number;
    unitPriceBdt: number;
    variantLabel?: string;
  }>;
  deliveryChargeBdt: number;
  discountBdt: number;
  paymentMethod: PaymentMethod;
  advancePaidBdt: number;
  attribution?: {
    utmSource?: string;
    utmMedium?: string;
    utmCampaign?: string;
    utmContent?: string;
    fbclid?: string;
    landingPage?: string;
  };
}

function mapGatewayToPaymentMethod(raw?: string): PaymentMethod {
  const s = (raw || '').toLowerCase();
  if (!s || s.includes('cod') || s.includes('cash_on_delivery') || s === 'manual') {
    return PaymentMethod.COD;
  }
  if (s.includes('bkash')) return PaymentMethod.BKASH;
  if (s.includes('nagad')) return PaymentMethod.NAGAD;
  if (s.includes('sslcommerz')) return PaymentMethod.SSLCOMMERZ;
  if (s.includes('eps')) return PaymentMethod.EPS;
  return PaymentMethod.BANK;
}

/**
 * Parses a native WooCommerce v3 `order.created` / `order.updated` webhook JSON payload
 * into Biznex ERP's canonical order creation shape.
 */
export function parseWooCommerceOrderPayload(
  payload: Record<string, unknown>,
): NormalizedStorefrontOrder {
  const id = String(payload.id ?? payload.number ?? Date.now());
  const billing = (payload.billing as Record<string, unknown>) || {};
  const shipping = (payload.shipping as Record<string, unknown>) || {};

  const firstName = String(shipping.first_name || billing.first_name || '').trim();
  const lastName = String(shipping.last_name || billing.last_name || '').trim();
  const customerName = `${firstName} ${lastName}`.trim() || 'WooCommerce Customer';
  const customerPhone = String(billing.phone || shipping.phone || '01700000000').trim();

  const addrParts = [
    shipping.address_1 || billing.address_1,
    shipping.address_2 || billing.address_2,
    shipping.city || billing.city,
    shipping.state || billing.state,
  ]
    .map((p) => String(p || '').trim())
    .filter(Boolean);
  const customerAddress = addrParts.join(', ') || 'Bangladesh';

  const rawItems = Array.isArray(payload.line_items)
    ? (payload.line_items as Array<Record<string, unknown>>)
    : [];

  const items = rawItems.map((item, idx) => {
    const qty = Math.max(1, Number(item.quantity || 1));
    const unitPrice =
      item.price !== undefined
        ? Number(item.price)
        : Number(item.subtotal || item.total || 0) / qty;
    return {
      sku: String(item.sku || `WC-${item.product_id || idx + 1}`).trim().toUpperCase(),
      title: String(item.name || 'WooCommerce Product').trim(),
      quantity: qty,
      unitPriceBdt: Number.isFinite(unitPrice) && unitPrice >= 0 ? unitPrice : 0,
    };
  });

  const paymentMethod = mapGatewayToPaymentMethod(String(payload.payment_method || ''));
  const totalBdt = Number(payload.total || 0);
  const isPaidOnline =
    paymentMethod !== PaymentMethod.COD &&
    (Boolean(payload.date_paid) || payload.status === 'processing' || payload.status === 'completed');

  const metaArr = Array.isArray(payload.meta_data)
    ? (payload.meta_data as Array<{ key?: string; value?: unknown }>)
    : [];
  const metaVal = (k: string) => {
    const found = metaArr.find((m) => m.key === k || m.key === `_${k}`);
    return found?.value ? String(found.value) : undefined;
  };

  return {
    externalOrderId: `wc-${id}`,
    customerName,
    customerPhone,
    customerAddress,
    district: String(shipping.city || billing.city || '').trim() || undefined,
    customerIp: payload.customer_ip_address ? String(payload.customer_ip_address) : undefined,
    customerNote: payload.customer_note ? String(payload.customer_note) : undefined,
    items:
      items.length > 0
        ? items
        : [{ sku: 'WC-ITEM', title: 'WooCommerce Order Item', quantity: 1, unitPriceBdt: totalBdt }],
    deliveryChargeBdt: Math.max(0, Number(payload.shipping_total || 0)),
    discountBdt: Math.max(0, Number(payload.discount_total || 0)),
    paymentMethod,
    advancePaidBdt: isPaidOnline ? Math.max(0, totalBdt) : 0,
    attribution: {
      utmSource: metaVal('utm_source'),
      utmMedium: metaVal('utm_medium'),
      utmCampaign: metaVal('utm_campaign'),
      utmContent: metaVal('utm_content'),
      fbclid: metaVal('fbclid'),
    },
  };
}

/**
 * Parses a native Shopify Admin `orders/create` webhook JSON payload
 * into Biznex ERP's canonical order creation shape.
 */
export function parseShopifyOrderPayload(
  payload: Record<string, unknown>,
): NormalizedStorefrontOrder {
  const id = String(payload.id ?? payload.order_number ?? Date.now());
  const shipping = (payload.shipping_address as Record<string, unknown>) || {};
  const billing = (payload.billing_address as Record<string, unknown>) || {};
  const customer = (payload.customer as Record<string, unknown>) || {};

  const customerName =
    String(
      shipping.name ||
        billing.name ||
        `${customer.first_name || ''} ${customer.last_name || ''}`.trim() ||
        'Shopify Customer',
    ).trim();

  const customerPhone = String(
    payload.phone || shipping.phone || billing.phone || customer.phone || '01700000000',
  ).trim();

  const addrParts = [
    shipping.address1 || billing.address1,
    shipping.address2 || billing.address2,
    shipping.city || billing.city,
    shipping.province || billing.province,
  ]
    .map((p) => String(p || '').trim())
    .filter(Boolean);
  const customerAddress = addrParts.join(', ') || 'Bangladesh';

  const rawItems = Array.isArray(payload.line_items)
    ? (payload.line_items as Array<Record<string, unknown>>)
    : [];

  const items = rawItems.map((item, idx) => ({
    sku: String(item.sku || `SH-${item.variant_id || item.product_id || idx + 1}`)
      .trim()
      .toUpperCase(),
    title: String(item.title || item.name || 'Shopify Product').trim(),
    variantLabel: item.variant_title ? String(item.variant_title) : undefined,
    quantity: Math.max(1, Number(item.quantity || 1)),
    unitPriceBdt: Math.max(0, Number(item.price || 0)),
  }));

  const shippingSet = payload.total_shipping_price_set as
    | { shop_money?: { amount?: string | number } }
    | undefined;
  const deliveryChargeBdt = Math.max(
    0,
    Number(shippingSet?.shop_money?.amount ?? 0),
  );
  const discountBdt = Math.max(0, Number(payload.total_discounts || 0));
  const totalBdt = Math.max(0, Number(payload.total_price || 0));

  const gateways = Array.isArray(payload.payment_gateway_names)
    ? (payload.payment_gateway_names as string[]).join(',')
    : '';
  const paymentMethod = mapGatewayToPaymentMethod(gateways);
  const isPaid = String(payload.financial_status || '').toLowerCase() === 'paid';

  // Extract UTM query params from landing_site if present
  const attribution: NormalizedStorefrontOrder['attribution'] = {};
  if (typeof payload.landing_site === 'string' && payload.landing_site) {
    attribution.landingPage = payload.landing_site;
    try {
      const url = new URL(payload.landing_site, 'https://store.local');
      attribution.utmSource = url.searchParams.get('utm_source') || undefined;
      attribution.utmMedium = url.searchParams.get('utm_medium') || undefined;
      attribution.utmCampaign = url.searchParams.get('utm_campaign') || undefined;
      attribution.utmContent = url.searchParams.get('utm_content') || undefined;
      attribution.fbclid = url.searchParams.get('fbclid') || undefined;
    } catch {
      // Ignore malformed landing_site URL
    }
  }

  return {
    externalOrderId: `sh-${id}`,
    customerName,
    customerPhone,
    customerAddress,
    district: String(shipping.city || billing.city || '').trim() || undefined,
    customerIp: payload.browser_ip ? String(payload.browser_ip) : undefined,
    customerNote: payload.note ? String(payload.note) : undefined,
    items:
      items.length > 0
        ? items
        : [{ sku: 'SH-ITEM', title: 'Shopify Order Item', quantity: 1, unitPriceBdt: totalBdt }],
    deliveryChargeBdt,
    discountBdt,
    paymentMethod,
    advancePaidBdt: isPaid ? totalBdt : 0,
    attribution,
  };
}
