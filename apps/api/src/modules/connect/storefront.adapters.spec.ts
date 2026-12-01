import { describe, expect, it } from 'vitest';
import { signWebhookPayload } from '../../common/webhooks/webhook-signature.util';
import {
  parseShopifyOrderPayload,
  parseWooCommerceOrderPayload,
} from './storefront.adapters';

describe('WooCommerce & Shopify Storefront Webhook Adapters', () => {
  it('normalizes a WooCommerce order.created payload including UTM meta_data', () => {
    const parsed = parseWooCommerceOrderPayload({
      id: 4821,
      payment_method: 'cod',
      total: '1580.00',
      shipping_total: '80.00',
      discount_total: '100.00',
      customer_ip_address: '103.42.1.5',
      billing: {
        first_name: 'Karim',
        last_name: 'Mia',
        phone: '+8801711223344',
        address_1: 'House 12, Road 4',
        city: 'Dhaka',
      },
      line_items: [
        { sku: 'KHM-HONEY-500', name: 'Sundarban Honey 500g', quantity: 2, price: 800 },
      ],
      meta_data: [
        { key: 'utm_source', value: 'facebook' },
        { key: 'utm_campaign', value: 'winter_honey_2026' },
      ],
    });

    expect(parsed.externalOrderId).toBe('wc-4821');
    expect(parsed.customerName).toBe('Karim Mia');
    expect(parsed.items[0]!.sku).toBe('KHM-HONEY-500');
    expect(parsed.deliveryChargeBdt).toBe(80);
    expect(parsed.discountBdt).toBe(100);
    expect(parsed.paymentMethod).toBe('COD');
    expect(parsed.advancePaidBdt).toBe(0);
    expect(parsed.attribution?.utmCampaign).toBe('winter_honey_2026');
  });

  it('normalizes a Shopify orders/create payload with paid bKash & landing_site UTMs', () => {
    const parsed = parseShopifyOrderPayload({
      id: 9910023,
      financial_status: 'paid',
      total_price: '2450.00',
      total_discounts: '50.00',
      payment_gateway_names: ['bKash Checkout'],
      total_shipping_price_set: { shop_money: { amount: '120.00' } },
      landing_site: '/products/plate?utm_source=meta&utm_campaign=cutnex_bike&fbclid=fb123',
      shipping_address: {
        name: 'Tanvir Ahmed',
        phone: '01812345678',
        address1: 'Mirpur 10',
        city: 'Dhaka',
      },
      line_items: [
        {
          sku: 'CTX-BIKE-BLK',
          title: 'Laser Cut Bike Plate',
          variant_title: 'Gloss Black',
          quantity: 1,
          price: '2380.00',
        },
      ],
    });

    expect(parsed.externalOrderId).toBe('sh-9910023');
    expect(parsed.paymentMethod).toBe('BKASH');
    expect(parsed.advancePaidBdt).toBe(2450);
    expect(parsed.items[0]!.variantLabel).toBe('Gloss Black');
    expect(parsed.attribution?.utmSource).toBe('meta');
    expect(parsed.attribution?.fbclid).toBe('fb123');
  });

  it('generates HMAC webhook headers in sha256=<hex> format for connected storefronts', () => {
    const payload = JSON.stringify({ event: 'order.dispatched', trackingCode: 'SF-123' });
    const sig = signWebhookPayload(payload, 'whsec_khamari_test_key');

    expect(sig.startsWith('sha256=')).toBe(true);
    expect(sig.length).toBe('sha256='.length + 64);
  });
});
