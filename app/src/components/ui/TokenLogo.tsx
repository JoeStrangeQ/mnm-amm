'use client';

const TOKEN_COLORS: Record<string, [string, string]> = {
  SOL: ['#F7931A', '#FFC107'],
  USDC: ['#2775CA', '#3B9BED'],
  USDT: ['#26A17B', '#50C878'],
};

const DEFAULT_GRADIENT: [string, string] = ['#A866DD', '#B6D162'];

const SIZES = {
  sm: 24,
  md: 32,
  lg: 40,
} as const;

interface TokenLogoProps {
  mint?: string;
  symbol: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function TokenLogo({ symbol, size = 'md', className = '' }: TokenLogoProps) {
  const px = SIZES[size];
  const [from, to] = TOKEN_COLORS[symbol] ?? DEFAULT_GRADIENT;
  const fontSize = size === 'sm' ? 9 : size === 'md' ? 11 : 13;
  const displayText = symbol.slice(0, 2).toUpperCase();

  return (
    <div
      className={`inline-flex items-center justify-center rounded-full shrink-0 ring-1 ring-white/10 ${className}`}
      style={{
        width: px,
        height: px,
        background: `linear-gradient(135deg, ${from}, ${to})`,
        boxShadow: `inset 0 1px 2px rgba(0,0,0,0.2), 0 0 0 1px rgba(255,255,255,0.05)`,
      }}
    >
      <span
        className="font-mono font-bold text-white leading-none select-none"
        style={{ fontSize }}
      >
        {displayText}
      </span>
    </div>
  );
}
