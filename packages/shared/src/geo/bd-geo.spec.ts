import { describe, expect, it } from 'vitest';
import {
  BD_DISTRICTS,
  buildWhatsAppUrl,
  calculateParcelWeightGrams,
  calculateShippingChargeBdt,
  getCancelReasonLabel,
  getUpazilasForDistrict,
  parseOperationalSettings,
  resolveShippingZone,
} from '../index';

describe('BD Geo, Shipping Zones & Operational Helpers', () => {
  it('contains all 64 Bangladesh districts with upazilas', () => {
    expect(BD_DISTRICTS.length).toBe(64);
    expect(getUpazilasForDistrict('Bogura')).toContain('Bogura Sadar');
    expect(getUpazilasForDistrict('Dhaka')).toContain('Savar');
  });

  it('resolves 3 shipping zones cleanly', () => {
    expect(resolveShippingZone('Dhaka', 'Dhaka Metro')).toBe('INSIDE_DHAKA');
    expect(resolveShippingZone('ঢাকা')).toBe('INSIDE_DHAKA');
    expect(resolveShippingZone('Gazipur')).toBe('SUB_DHAKA');
    expect(resolveShippingZone('Narayanganj')).toBe('SUB_DHAKA');
    expect(resolveShippingZone('Dhaka', 'Savar')).toBe('SUB_DHAKA');
    expect(resolveShippingZone('Bogura', 'Sherpur')).toBe('OUTSIDE_DHAKA');
  });

  it('calculates shipping charge using item custom overrides and free shipping threshold', () => {
    const standard = calculateShippingChargeBdt({
      district: 'Bogura',
      subtotalBdt: 1100,
      businessDefaults: {
        defaultInsideDhakaBdt: 80,
        defaultSubDhakaBdt: 100,
        defaultOutsideDhakaBdt: 130,
      },
    });
    expect(standard).toEqual({
      zone: 'OUTSIDE_DHAKA',
      chargeBdt: 130,
      freeShippingApplied: false,
    });

    const withOverride = calculateShippingChargeBdt({
      district: 'Dhaka',
      upazila: 'Dhaka Metro',
      subtotalBdt: 1100,
      items: [
        { deliveryRates: { isCustom: false } },
        { deliveryRates: { isCustom: true, insideDhaka: 60, subDhaka: 90, outsideDhaka: 150 } },
      ],
      businessDefaults: { defaultInsideDhakaBdt: 80 },
    });
    // Math.max(80, 60) = 80
    expect(withOverride.chargeBdt).toBe(80);

    const free = calculateShippingChargeBdt({
      district: 'Bogura',
      subtotalBdt: 2500,
      businessDefaults: { freeShippingMinOrderBdt: 2000 },
    });
    expect(free.chargeBdt).toBe(0);
    expect(free.freeShippingApplied).toBe(true);
  });

  it('calculates parcel weight with 500g per-unit fallback', () => {
    expect(
      calculateParcelWeightGrams([
        { weightGrams: 1200, quantity: 2 },
        { weightGrams: null, quantity: 1 },
      ]),
    ).toBe(2900);
  });

  it('parses partial operational settings and renders WhatsApp deep links', () => {
    const settings = parseOperationalSettings({
      defaultCourier: 'PATHAO',
      defaultOutsideDhakaBdt: 150,
    });
    expect(settings.defaultCourier).toBe('PATHAO');
    expect(settings.defaultOutsideDhakaBdt).toBe(150);
    expect(settings.defaultInsideDhakaBdt).toBe(80);

    const url = buildWhatsAppUrl(
      '01714-053051',
      'Hello {name}, order {orderNumber} total {total}',
      { name: 'Karim', orderNumber: 'KHM-001', total: 1250 },
    );
    expect(url).toContain('https://wa.me/8801714053051?text=');
    expect(decodeURIComponent(url)).toContain('Hello Karim, order KHM-001 total 1250');

    expect(getCancelReasonLabel('NO_ANSWER', 'bn')).toBe('ফোন রিসিভ করছে না');
  });
});
