import BN from 'bn.js';
import { priceToDecimal } from '@sdk/math';
import { TOKEN_SYMBOLS } from './constants';

export function formatAddress(addr: string): string {
  if (addr.length <= 8) return addr;
  return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
}

export function formatBN(bn: BN, decimals = 9): string {
  const str = bn.toString();
  if (str.length <= decimals) {
    const padded = str.padStart(decimals + 1, '0');
    const whole = padded.slice(0, padded.length - decimals);
    const frac = padded.slice(padded.length - decimals).replace(/0+$/, '');
    return frac ? `${whole}.${frac}` : whole;
  }
  const whole = str.slice(0, str.length - decimals);
  const frac = str.slice(str.length - decimals).replace(/0+$/, '');
  const formattedWhole = Number(whole).toLocaleString('en-US');
  return frac ? `${formattedWhole}.${frac}` : formattedWhole;
}

export function formatPrice(priceQ64: BN): string {
  const decimal = priceToDecimal(priceQ64);
  if (decimal < 0.001) return '$' + decimal.toExponential(3);
  if (decimal < 1) return '$' + decimal.toFixed(4);
  if (decimal < 1000) return '$' + decimal.toFixed(2);
  return '$' + decimal.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function formatPriceNumber(price: number): string {
  if (price < 0.001) return '$' + price.toExponential(3);
  if (price < 1) return '$' + price.toFixed(4);
  if (price < 1000) return '$' + price.toFixed(2);
  return '$' + price.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

/** Format a number without currency prefix — for showing token amounts / values */
export function formatValue(n: number): string {
  if (n === 0) return '0';
  if (n < 0.000001) return n.toExponential(3);
  if (n < 0.001) return n.toFixed(6);
  if (n < 1) return n.toFixed(4);
  if (n < 1000) return n.toFixed(2);
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function formatUsd(n: number): string {
  if (n === 0) return '$0.00';
  const abs = Math.abs(n);
  // For small prices, show enough significant digits
  const maxFrac = abs >= 1 ? 2 : Math.max(2, -Math.floor(Math.log10(abs)) + 3);
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: Math.min(maxFrac, 10) })}`;
}

export function getTokenSymbol(mint: string, fallback?: string): string {
  return TOKEN_SYMBOLS[mint] || fallback || formatAddress(mint);
}

export function formatCompact(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString('en-US');
}

export function formatTvl(bn: BN, decimals = 9): string {
  const str = bn.toString();
  if (str === '0') return '$0.00';
  
  let decimalValue: number;
  if (str.length <= decimals) {
    const padded = str.padStart(decimals + 1, '0');
    const whole = padded.slice(0, padded.length - decimals);
    const frac = padded.slice(padded.length - decimals);
    decimalValue = parseFloat(`${whole}.${frac}`);
  } else {
    const whole = str.slice(0, str.length - decimals);
    const frac = str.slice(str.length - decimals);
    decimalValue = parseFloat(`${whole}.${frac}`);
  }
  
  // Format as USD with appropriate precision
  if (decimalValue >= 1_000_000) {
    return `$${(decimalValue / 1_000_000).toFixed(1)}M`;
  } else if (decimalValue >= 1_000) {
    return `$${(decimalValue / 1_000).toFixed(1)}K`;
  } else {
    return `$${decimalValue.toFixed(2)}`;
  }
}

export function formatTokenAmount(bn: BN, decimals = 9): string {
  const str = bn.toString();
  if (str === '0') return '0.00';
  
  let decimalValue: number;
  if (str.length <= decimals) {
    const padded = str.padStart(decimals + 1, '0');
    const whole = padded.slice(0, padded.length - decimals);
    const frac = padded.slice(padded.length - decimals);
    decimalValue = parseFloat(`${whole}.${frac}`);
  } else {
    const whole = str.slice(0, str.length - decimals);
    const frac = str.slice(str.length - decimals);
    decimalValue = parseFloat(`${whole}.${frac}`);
  }
  
  // Format token amounts to 2 decimal places
  if (decimalValue >= 1_000_000) {
    return `${(decimalValue / 1_000_000).toFixed(1)}M`;
  } else if (decimalValue >= 1_000) {
    return `${(decimalValue / 1_000).toFixed(1)}K`;
  } else {
    return decimalValue.toFixed(2);
  }
}
