const BANGLA_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

/**
 * Normalizes any Bangladesh phone input (including Bangla digits, +880, 880, spaces/dashes)
 * into canonical 11-digit `01XXXXXXXXX` format. Returns null if invalid.
 */
export function normalizeBdPhone(raw: string): string | null {
  if (!raw) return null;
  const ascii = raw
    .trim()
    .replace(/[০-৯]/g, (ch) => BANGLA_DIGITS[ch] ?? ch)
    .replace(/[^\d]/g, '');

  let digits = ascii;
  if (digits.startsWith('880') && digits.length === 13) {
    digits = digits.slice(2);
  } else if (digits.startsWith('88') && digits.length === 13) {
    digits = digits.slice(2);
  } else if (digits.length === 10 && digits.startsWith('1')) {
    digits = `0${digits}`;
  }

  if (!/^01[3-9]\d{8}$/.test(digits)) {
    return null;
  }
  return digits;
}
