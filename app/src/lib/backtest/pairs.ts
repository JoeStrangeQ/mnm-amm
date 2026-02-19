// ---------------------------------------------------------------------------
// Trading Pair Presets — CoinGecko ID mapping
// ---------------------------------------------------------------------------

export interface TradingPair {
  label: string;
  symbol: string;         // CoinGecko coin ID
  quoteId: string;        // CoinGecko quote currency ID (for price)
  quoteCurrency: string;  // vs_currency param
  description: string;
  category: 'major' | 'altcoin' | 'stablecoin';
}

export const TRADING_PAIRS: TradingPair[] = [
  { label: 'SOL/USD', symbol: 'solana', quoteId: 'usd', quoteCurrency: 'usd', description: 'Solana / USD', category: 'major' },
  { label: 'ETH/USD', symbol: 'ethereum', quoteId: 'usd', quoteCurrency: 'usd', description: 'Ethereum / USD', category: 'major' },
  { label: 'BTC/USD', symbol: 'bitcoin', quoteId: 'usd', quoteCurrency: 'usd', description: 'Bitcoin / USD', category: 'major' },
  { label: 'JUP/USD', symbol: 'jupiter-exchange-solana', quoteId: 'usd', quoteCurrency: 'usd', description: 'Jupiter / USD', category: 'altcoin' },
  { label: 'SOL/ETH', symbol: 'solana', quoteId: 'eth', quoteCurrency: 'eth', description: 'Solana / Ethereum', category: 'major' },
];

export const DEFAULT_PAIR = TRADING_PAIRS[0];
