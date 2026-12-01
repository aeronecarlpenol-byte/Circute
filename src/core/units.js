/**
 * SI unit formatting and parsing utilities for Circute.
 */

const PREFIXES = [
  { exp: 9, symbol: 'G' },
  { exp: 6, symbol: 'M' },
  { exp: 3, symbol: 'k' },
  { exp: 0, symbol: '' },
  { exp: -3, symbol: 'm' },
  { exp: -6, symbol: 'µ' },
  { exp: -9, symbol: 'n' },
  { exp: -12, symbol: 'p' }
];

const PARSE_FACTORS = {
  G: 1e9,
  M: 1e6,
  k: 1e3,
  K: 1e3,
  m: 1e-3,
  u: 1e-6,
  'µ': 1e-6,
  n: 1e-9,
  p: 1e-12
};

/**
 * Format a numeric value with appropriate SI prefix.
 * @param {number} value
 * @param {string} unit
 * @param {number} sigFigs
 * @returns {string}
 */
export function formatValue(value, unit = '', sigFigs = 4) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  if (!Number.isFinite(value)) return value > 0 ? `∞ ${unit}`.trim() : `-∞ ${unit}`.trim();

  const abs = Math.abs(value);
  if (abs < 1e-15) {
    return `0 ${unit}`.trim();
  }

  for (const { exp, symbol } of PREFIXES) {
    const threshold = Math.pow(10, exp);
    if (abs >= threshold * 0.999999) {
      const scaled = value / threshold;
      const numStr = formatNumber(scaled, sigFigs);
      return `${numStr} ${symbol}${unit}`.trim();
    }
  }

  const scaled = value / 1e-12;
  return `${formatNumber(scaled, sigFigs)} p${unit}`.trim();
}

export function formatNumber(num, sigFigs = 4) {
  if (Math.abs(num) < 1e-15) return '0';
  const rounded = Number(num.toPrecision(sigFigs));
  // Avoid scientific notation for reasonable ranges
  if (Math.abs(rounded) >= 1e-4 && Math.abs(rounded) < 1e6) {
    return String(rounded);
  }
  return rounded.toExponential(Math.max(1, sigFigs - 1));
}

/**
 * Parse a user-entered string like "4.7k", "100m", "2.2µ", "12" into a number.
 * Returns NaN if invalid.
 */
export function parseSIValue(input) {
  if (typeof input === 'number') return input;
  if (typeof input !== 'string') return NaN;
  const cleaned = input.trim().replace(/[ΩVAWFHhz\s]+$/i, '');
  if (!cleaned) return NaN;

  const match = cleaned.match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([GMkKmuµnp])?$/);
  if (!match) return NaN;

  const num = parseFloat(match[1]);
  const prefix = match[2];
  if (!prefix) return num;
  const factor = PARSE_FACTORS[prefix];
  return factor ? num * factor : NaN;
}
