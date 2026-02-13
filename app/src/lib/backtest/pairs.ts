// ---------------------------------------------------------------------------
// Trading Pair Presets — Binance symbol mapping
// ---------------------------------------------------------------------------

export interface TradingPair {
  label: string;
  symbol: string;         // Binance symbol
  description: string;
  category: 'major' | 'altcoin' | 'stablecoin';
}

export const TRADING_PAIRS: TradingPair[] = [
  { label: 'SOL/USDC', symbol: 'SOLUSDC', description: 'Solana / USD Coin', category: 'major' },
  { label: 'SOL/USDT', symbol: 'SOLUSDT', description: 'Solana / Tether', category: 'major' },
  { label: 'ETH/USDT', symbol: 'ETHUSDT', description: 'Ethereum / Tether', category: 'major' },
  { label: 'BTC/USDT', symbol: 'BTCUSDT', description: 'Bitcoin / Tether', category: 'major' },
  { label: 'JUP/USDT', symbol: 'JUPUSDT', description: 'Jupiter / Tether', category: 'altcoin' },
  { label: 'USDC/USDT', symbol: 'USDCUSDT', description: 'USDC / Tether (stablecoin)', category: 'stablecoin' },
];

export const DEFAULT_PAIR = TRADING_PAIRS[0];
