import { describe, expect, it } from 'vitest';
import { parseSmartOrderText } from './smart-order-parser';

const SAMPLE_CATALOG = [
  { id: 'v1', sku: 'KHM-GHEE-500', name: 'Organic Deshi Ghee', variantName: '500g Jar' },
  { id: 'v2', sku: 'CUT-WALL-01', name: 'CNC Metal Wall Art', variantName: 'Black Matte' },
];

describe('parseSmartOrderText', () => {
  it('extracts labeled Bangla WhatsApp order with Bangla digits and Dhaka delivery', () => {
    const text = `
নাম: মোঃ রাশেদ করিম
ফোন: ০১৭১১-২২৩৩৪৪
ঠিকানা: বাসা ১২, রোড ৫, উত্তরা সেক্টর ৭, ঢাকা
পণ্য: Organic Deshi Ghee ২টা
    `;
    const parsed = parseSmartOrderText(text, SAMPLE_CATALOG);
    expect(parsed.customerName).toBe('মোঃ রাশেদ করিম');
    expect(parsed.customerPhone).toBe('01711223344');
    expect(parsed.customerAddress).toContain('উত্তরা');
    expect(parsed.deliveryZone).toBe('DHAKA');
    expect(parsed.deliveryChargeBdt).toBe(70);
    expect(parsed.quantity).toBe(2);
    expect(parsed.matchedVariantId).toBe('v1');
    expect(parsed.confidence).toBe('HIGH');
  });

  it('handles unlabeled English message outside Dhaka and matches SKU', () => {
    const text = `
Tanvir Ahmed
+880 1819-554433
Station Road, Bogura Sadar
Need CUT-WALL-01 qty 3
    `;
    const parsed = parseSmartOrderText(text, SAMPLE_CATALOG);
    expect(parsed.customerName).toBe('Tanvir Ahmed');
    expect(parsed.customerPhone).toBe('01819554433');
    expect(parsed.customerAddress).toContain('Bogura');
    expect(parsed.deliveryZone).toBe('OUTSIDE_DHAKA');
    expect(parsed.deliveryChargeBdt).toBe(120);
    expect(parsed.quantity).toBe(3);
    expect(parsed.matchedVariantId).toBe('v2');
  });
});
