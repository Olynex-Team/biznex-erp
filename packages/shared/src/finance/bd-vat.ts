export type VatPricingMode = 'NONE' | 'INCLUSIVE' | 'EXCLUSIVE';

export interface VatBreakdown {
  mode: VatPricingMode;
  vatRatePct: number;
  taxableValuePoisha: bigint;
  vatAmountPoisha: bigint;
  grossTotalPoisha: bigint;
}

/**
 * Pure Bangladesh NBR VAT calculator in exact integer poisha.
 * Guarantees: taxableValuePoisha + vatAmountPoisha === grossTotalPoisha.
 *
 * - EXCLUSIVE: taxable = baseAmount; VAT = round(base * rate / 100); gross = taxable + VAT.
 * - INCLUSIVE: gross = baseAmount; VAT = round(gross * rate / (100 + rate)); taxable = gross - VAT.
 * - NONE (or rate <= 0): taxable = baseAmount; VAT = 0; gross = baseAmount.
 */
export function calculateBdVat(params: {
  amountPoisha: bigint;
  vatRatePct: number;
  mode: VatPricingMode;
}): VatBreakdown {
  const safeAmount = params.amountPoisha > 0n ? params.amountPoisha : 0n;
  const safeRate =
    Number.isFinite(params.vatRatePct) && params.vatRatePct > 0
      ? Math.min(100, Math.round(params.vatRatePct * 100) / 100)
      : 0;

  if (params.mode === 'NONE' || safeRate <= 0 || safeAmount === 0n) {
    return {
      mode: safeRate <= 0 ? 'NONE' : params.mode,
      vatRatePct: 0,
      taxableValuePoisha: safeAmount,
      vatAmountPoisha: 0n,
      grossTotalPoisha: safeAmount,
    };
  }

  // Convert rate % to basis points (e.g., 15% -> 1500, 7.5% -> 750) for exact integer division
  const rateBps = BigInt(Math.round(safeRate * 100));
  const hundredBps = 10_000n;

  if (params.mode === 'EXCLUSIVE') {
    const vatAmountPoisha = (safeAmount * rateBps + hundredBps / 2n) / hundredBps;
    return {
      mode: 'EXCLUSIVE',
      vatRatePct: safeRate,
      taxableValuePoisha: safeAmount,
      vatAmountPoisha,
      grossTotalPoisha: safeAmount + vatAmountPoisha,
    };
  }

  // INCLUSIVE: VAT = round(gross * rateBps / (10000 + rateBps))
  const denom = hundredBps + rateBps;
  const vatAmountPoisha = (safeAmount * rateBps + denom / 2n) / denom;
  const taxableValuePoisha = safeAmount - vatAmountPoisha;
  return {
    mode: 'INCLUSIVE',
    vatRatePct: safeRate,
    taxableValuePoisha,
    vatAmountPoisha,
    grossTotalPoisha: safeAmount,
  };
}

export interface MushakLineInput {
  description: string;
  hsCode?: string;
  unit?: string;
  quantity: number;
  lineAmountPoisha: bigint; // Entered line total (inclusive or exclusive per mode)
  vatRatePct: number;
  sdRatePct?: number;
}

export interface MushakLineComputed {
  sl: number;
  description: string;
  hsCode: string;
  unit: string;
  quantity: number;
  unitPriceExclVatPoisha: string;
  taxableValuePoisha: string;
  sdRatePct: number;
  sdAmountPoisha: string;
  vatRatePct: number;
  vatAmountPoisha: string;
  totalInclVatPoisha: string;
}

export function computeMushak63Lines(
  items: MushakLineInput[],
  mode: Exclude<VatPricingMode, 'NONE'>,
): {
  lines: MushakLineComputed[];
  taxableValuePoisha: bigint;
  sdAmountPoisha: bigint;
  vatAmountPoisha: bigint;
  grossTotalPoisha: bigint;
} {
  let totalTaxable = 0n;
  let totalSd = 0n;
  let totalVat = 0n;
  let totalGross = 0n;

  const lines: MushakLineComputed[] = items.map((item, idx) => {
    const qty = Math.max(1, item.quantity);
    const sdRate = Math.max(0, item.sdRatePct ?? 0);
    const baseBreakdown = calculateBdVat({
      amountPoisha: item.lineAmountPoisha,
      vatRatePct: item.vatRatePct,
      mode,
    });

    const sdBps = BigInt(Math.round(sdRate * 100));
    const sdAmount =
      sdBps > 0n
        ? (baseBreakdown.taxableValuePoisha * sdBps + 5_000n) / 10_000n
        : 0n;

    // If SD applies in EXCLUSIVE mode, NBR charges VAT on (Taxable Value + SD)
    const vatCalc =
      mode === 'EXCLUSIVE' && sdAmount > 0n
        ? calculateBdVat({
            amountPoisha: baseBreakdown.taxableValuePoisha + sdAmount,
            vatRatePct: item.vatRatePct,
            mode: 'EXCLUSIVE',
          })
        : baseBreakdown;

    const lineTaxable = baseBreakdown.taxableValuePoisha;
    const lineVat = vatCalc.vatAmountPoisha;
    const lineGross = lineTaxable + sdAmount + lineVat;
    const unitExcl = qty > 0 ? lineTaxable / BigInt(qty) : lineTaxable;

    totalTaxable += lineTaxable;
    totalSd += sdAmount;
    totalVat += lineVat;
    totalGross += lineGross;

    return {
      sl: idx + 1,
      description: item.description,
      hsCode: item.hsCode?.trim() || '',
      unit: item.unit?.trim() || 'pcs',
      quantity: qty,
      unitPriceExclVatPoisha: unitExcl.toString(),
      taxableValuePoisha: lineTaxable.toString(),
      sdRatePct: sdRate,
      sdAmountPoisha: sdAmount.toString(),
      vatRatePct: item.vatRatePct,
      vatAmountPoisha: lineVat.toString(),
      totalInclVatPoisha: lineGross.toString(),
    };
  });

  return {
    lines,
    taxableValuePoisha: totalTaxable,
    sdAmountPoisha: totalSd,
    vatAmountPoisha: totalVat,
    grossTotalPoisha: totalGross,
  };
}
