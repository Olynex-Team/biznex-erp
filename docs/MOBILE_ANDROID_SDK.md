# Biznex ERP — Mobile Android APK & Storefront Integration Guide

## 1. OpenAPI Schema Export (Flutter / Dart & React Native)

Every Biznex ERP REST endpoint (`/api/v1/*`) is versioned and auto-documented via OpenAPI 3.0 at:
- Interactive Swagger UI: `http://localhost:4000/api/docs`
- Raw OpenAPI JSON spec: `http://localhost:4000/api/docs-json`

### Generate Flutter (Dart) SDK for Android APK
```bash
npx @openapitools/openapi-generator-cli generate \
  -i http://localhost:4000/api/docs-json \
  -g dart-dio \
  -o ./mobile-flutter/packages/biznex_api_client
```

### Use Official React Native / Expo TypeScript SDK (`@biznex/connector-sdk`)
```ts
import { BiznexMobileClient } from '@biznex/connector-sdk';
import * as SecureStore from 'expo-secure-store';

export const biznexMobile = new BiznexMobileClient({
  baseUrl: 'https://api.your-domain.com/api/v1',
  storage: {
    getAccessToken: () => SecureStore.getItemAsync('biznex_access'),
    getRefreshToken: () => SecureStore.getItemAsync('biznex_refresh'),
    setTokens: async (a, r) => {
      await SecureStore.setItemAsync('biznex_access', a);
      await SecureStore.setItemAsync('biznex_refresh', r);
    },
    clearTokens: async () => {
      await SecureStore.deleteItemAsync('biznex_access');
      await SecureStore.deleteItemAsync('biznex_refresh');
    },
  },
});

// 1. Login from Android APK (issues 15m JWT + 30d rotating Refresh Token)
await biznexMobile.login({
  email: 'admin@biznex.local',
  password: '...',
  deviceType: 'ANDROID',
  deviceName: 'Warehouse Scanner #1',
});

// 2. Owner Mother Pulse Home Screen
const pulse = await biznexMobile.getOwnerPulse();

// 3. Warehouse Barcode Scanner lookup & one-tap action
const found = await biznexMobile.scanBarcode(businessId, '8901234567890');
await biznexMobile.executeBarcodeAction(businessId, {
  code: '8901234567890',
  action: 'MARK_ORDER_PACKED',
});
```

---

## 2. WooCommerce & Shopify Native Webhook Setup

Generate a Website Connector API Key inside **Business Settings → Website Connectors**, then configure:

- **WooCommerce** (*WooCommerce → Settings → Advanced → Webhooks → Add Webhook*):
  - Topic: `Order created`
  - Delivery URL: `https://api.your-domain.com/api/v1/connect/woocommerce/orders?apiKey=YOUR_KEY`
- **Shopify** (*Settings → Notifications → Webhooks → Create webhook*):
  - Event: `Order creation` (JSON)
  - URL: `https://api.your-domain.com/api/v1/connect/shopify/orders?apiKey=YOUR_KEY`
- **Custom Next.js / Express Storefronts** (`@biznex/connector-sdk`):
  - `POST /api/v1/connect/orders` (header `X-Biznex-Api-Key`)
  - `POST /api/v1/connect/abandoned`
  - `POST /api/v1/connect/returns`
  - `GET /api/v1/connect/catalog/stock?skus=SKU1,SKU2`
