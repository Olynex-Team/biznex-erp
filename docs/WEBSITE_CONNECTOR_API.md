# Website Connector Integration Guide (`@biznex/connector-sdk`)

Biznex ERP connects to your existing websites (Next.js, Express, WooCommerce, etc.) via **Bidirectional Order & Stock Sync (SKU-Mapped)**. Each connected website retains 100% control over its own frontend UI, landing pages, Bengali copy, and custom builders.

## 1. Provisioning Keys

1. In Biznex ERP, create a fresh business (or open an existing business workspace → **Website & Courier Vault**).
2. Add your website domain (e.g., `https://khamariagro.com`) to generate:
   - **`BIZNEX_API_KEY`** (`bzn_live_...`) — stored hashed (SHA-256) in Biznex ERP.
   - **`BIZNEX_WEBHOOK_SECRET`** (`whsec_...`) — encrypted with AES-256-GCM in Biznex ERP, used to sign outbound webhooks (`X-Biznex-Signature: sha256=<hex>`).

## 2. Pushing Online Orders (Website → Biznex ERP)

```ts
import { BiznexConnectorClient } from '@biznex/connector-sdk';

const biznex = new BiznexConnectorClient({
  baseUrl: process.env.BIZNEX_API_URL!, // e.g. https://erp.yourdomain.com/api/v1
  apiKey: process.env.BIZNEX_API_KEY!,
});

await biznex.pushOrder({
  externalOrderId: order.orderId,
  source: 'WEBSITE',
  customer: {
    name: order.customerName,
    phone: order.phone,
    address: order.address,
    district: order.district,
  },
  items: [
    {
      externalSku: 'KHM-NIRANI-STD',
      title: 'Smart Nirani Weeding Machine',
      quantity: 1,
      unitPriceBdt: 1100,
    },
  ],
  deliveryChargeBdt: 120,
  paymentMethod: 'COD',
  attribution: {
    utmSource: 'facebook',
    utmCampaign: 'nirani-winter-2026',
  },
});
```

## 3. Verifying Outbound Webhooks (Biznex ERP → Website)

```ts
import { verifyBiznexWebhookSignature } from '@biznex/connector-sdk';

export async function POST(req: Request) {
  const rawBody = await req.text();
  const sig = req.headers.get('x-biznex-signature') ?? undefined;

  if (!verifyBiznexWebhookSignature(rawBody, sig, process.env.BIZNEX_WEBHOOK_SECRET!)) {
    return new Response('Invalid signature', { status: 401 });
  }

  const event = JSON.parse(rawBody);
  // Handle event.type: 'order.status_changed' | 'stock.updated'
  return Response.json({ received: true });
}
```
