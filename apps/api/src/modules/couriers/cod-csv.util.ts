import { bdtToPoisha } from '@biznex/shared';

export interface ParsedCodCsvRow {
  rowNumber: number;
  identifier: string;
  codAmountPoisha: bigint;
  feePoisha: bigint;
  netPayablePoisha: bigint;
  statusRaw?: string;
}

export interface ParsedCodCsvResult {
  rows: ParsedCodCsvRow[];
  skippedRows: Array<{ rowNumber: number; reason: string }>;
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function normalizeHeader(h: string): string {
  return h
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function parseMoneyPoisha(raw?: string): bigint {
  if (!raw) return 0n;
  const cleaned = raw.replace(/[৳,\sBDTbdt]/g, '');
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return 0n;
  return bdtToPoisha(num);
}

/**
 * Parses Steadfast, Pathao, RedX or generic courier COD payout CSV text into integer poisha rows.
 */
export function parseCodPayoutCsv(csvText: string): ParsedCodCsvResult {
  const rawLines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);

  if (rawLines.length < 2) {
    return {
      rows: [],
      skippedRows:
        rawLines.length === 1
          ? [{ rowNumber: 1, reason: 'CSV contains only a header line and no data rows.' }]
          : [],
    };
  }

  const headers = splitCsvLine(rawLines[0]!).map(normalizeHeader);

  const findCol = (candidates: string[]) =>
    headers.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const idIdx = findCol([
    'consignment_id',
    'consignment',
    'tracking_code',
    'tracking_id',
    'tracking',
    'invoice',
    'order_number',
    'merchant_order_id',
  ]);
  const codIdx = findCol(['cod_amount', 'collected_amount', 'cod', 'total_cod', 'amount_to_collect']);
  const feeIdx = findCol(['delivery_charge', 'delivery_fee', 'total_fee', 'charge', 'fee']);
  const netIdx = findCol(['net_payable', 'net_amount', 'net_payout', 'payable', 'payout', 'net']);
  const statusIdx = findCol(['status', 'delivery_status']);

  const rows: ParsedCodCsvRow[] = [];
  const skippedRows: Array<{ rowNumber: number; reason: string }> = [];

  if (idIdx === -1) {
    return {
      rows: [],
      skippedRows: [
        {
          rowNumber: 1,
          reason:
            'Could not find consignment_id / tracking_code / invoice column in CSV header.',
        },
      ],
    };
  }

  for (let r = 1; r < rawLines.length; r++) {
    const cols = splitCsvLine(rawLines[r]!);
    const identifier = (cols[idIdx] || '').trim();
    if (!identifier) {
      skippedRows.push({ rowNumber: r + 1, reason: 'Missing consignment/tracking/invoice ID' });
      continue;
    }

    const codAmountPoisha = codIdx >= 0 ? parseMoneyPoisha(cols[codIdx]) : 0n;
    const feePoisha = feeIdx >= 0 ? parseMoneyPoisha(cols[feeIdx]) : 0n;
    let netPayablePoisha = netIdx >= 0 ? parseMoneyPoisha(cols[netIdx]) : 0n;

    if (netIdx === -1 && codAmountPoisha > 0n) {
      netPayablePoisha =
        codAmountPoisha > feePoisha ? codAmountPoisha - feePoisha : 0n;
    }

    if (netPayablePoisha === 0n && codAmountPoisha === 0n) {
      skippedRows.push({
        rowNumber: r + 1,
        reason: `Row for "${identifier}" has zero COD and zero Net Payable`,
      });
      continue;
    }

    rows.push({
      rowNumber: r + 1,
      identifier,
      codAmountPoisha,
      feePoisha,
      netPayablePoisha,
      statusRaw: statusIdx >= 0 ? cols[statusIdx] : undefined,
    });
  }

  return { rows, skippedRows };
}
