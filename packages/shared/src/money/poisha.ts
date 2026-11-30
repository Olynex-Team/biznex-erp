/**
 * Integer Poisha Monetary Engine (100 poisha = 1 BDT)
 * Enforces zero floating-point drift across double-entry ledgers,
 * inventory batch costing, courier COD reconciliation, and P&L.
 */

export const POISHA_PER_BDT = 100n;

/**
 * Converts a BDT amount (number or numeric string like "1250.50") to exact integer poisha.
 */
export function bdtToPoisha(bdt: number | string): bigint {
  if (typeof bdt === 'number') {
    if (!Number.isFinite(bdt)) {
      throw new Error(`Invalid BDT numeric value: ${bdt}`);
    }
    return BigInt(Math.round(bdt * 100));
  }

  const trimmed = bdt.trim().replace(/,/g, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(trimmed)) {
    throw new Error(`Invalid BDT string format: "${bdt}"`);
  }

  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [wholePart = '0', fracPart = ''] = unsigned.split('.');
  const paddedFrac = fracPart.padEnd(2, '0').slice(0, 2);
  const value = BigInt(wholePart) * POISHA_PER_BDT + BigInt(paddedFrac);
  return negative ? -value : value;
}

/**
 * Converts integer poisha to a displayable BDT number (2 decimal places).
 */
export function poishaToBdt(poisha: bigint | number | string): number {
  const value = typeof poisha === 'bigint' ? poisha : BigInt(poisha);
  return Number(value) / 100;
}

/**
 * Formats integer poisha in Bangladeshi Taka (৳) using South Asian lakh/crore grouping.
 */
export function formatBdt(
  poisha: bigint | number | string,
  options?: { showDecimals?: boolean; currencySymbol?: string },
): string {
  const symbol = options?.currencySymbol ?? '৳';
  const showDecimals = options?.showDecimals ?? false;
  const amount = poishaToBdt(poisha);
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(Math.abs(amount));
  return `${amount < 0 ? '-' : ''}${symbol}${formatted}`;
}

export function sumPoisha(values: ReadonlyArray<bigint>): bigint {
  return values.reduce((acc, v) => acc + v, 0n);
}

/**
 * Applies a basis-points rate (e.g., 100 bps = 1.00% COD fee) with half-up rounding.
 */
export function applyBasisPoints(amountPoisha: bigint, bps: number): bigint {
  if (!Number.isInteger(bps) || bps < 0) {
    throw new Error(`Basis points must be a non-negative integer, got ${bps}`);
  }
  const scaled = amountPoisha * BigInt(bps);
  const half = 5000n;
  return scaled >= 0n ? (scaled + half) / 10000n : (scaled - half) / 10000n;
}

export interface BalancedJournalLineInput {
  accountCode: string;
  debitPoisha: bigint;
  creditPoisha: bigint;
  description?: string;
}

/**
 * Core Double-Entry Accounting Invariant:
 * Every posted journal entry MUST have >= 2 lines, non-negative sides,
 * exclusive debit-or-credit per line, and SUM(debitPoisha) === SUM(creditPoisha) > 0.
 */
export function assertBalancedJournalLines(
  lines: ReadonlyArray<BalancedJournalLineInput>,
): { totalDebitPoisha: bigint; totalCreditPoisha: bigint } {
  if (lines.length < 2) {
    throw new Error('Double-entry journal requires at least 2 lines.');
  }

  let totalDebit = 0n;
  let totalCredit = 0n;

  for (const line of lines) {
    if (line.debitPoisha < 0n || line.creditPoisha < 0n) {
      throw new Error(
        `Negative journal line amount on account ${line.accountCode}.`,
      );
    }
    if (line.debitPoisha > 0n && line.creditPoisha > 0n) {
      throw new Error(
        `Journal line on account ${line.accountCode} cannot carry both debit and credit.`,
      );
    }
    if (line.debitPoisha === 0n && line.creditPoisha === 0n) {
      throw new Error(
        `Zero-value journal line is not allowed on account ${line.accountCode}.`,
      );
    }
    totalDebit += line.debitPoisha;
    totalCredit += line.creditPoisha;
  }

  if (totalDebit !== totalCredit) {
    throw new Error(
      `Unbalanced journal entry: debit (${totalDebit} poisha) != credit (${totalCredit} poisha).`,
    );
  }

  return { totalDebitPoisha: totalDebit, totalCreditPoisha: totalCredit };
}

/**
 * Converts BigInt fields recursively to string for JSON API serialization.
 */
export function serializePoishaJson<T>(payload: T): unknown {
  return JSON.parse(
    JSON.stringify(payload, (_key, value) =>
      typeof value === 'bigint' ? value.toString() : value,
    ),
  );
}
