'use client';

interface BacktestProgressProps {
  stage: string;
  percent: number;
}

export function BacktestProgress({ stage, percent }: BacktestProgressProps) {
  return (
    <div className="glass-card rounded-xl p-5 animate-slide-up" style={{ animationFillMode: 'both' }}>
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm text-m-text-secondary">{stage}</span>
        <span className="text-sm font-mono tabular-nums text-m-accent-hot">{percent}%</span>
      </div>
      <div className="h-2 rounded-full bg-white/[0.04] overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-300 ease-out"
          style={{
            width: `${percent}%`,
            background: 'linear-gradient(90deg, #A866DD, #B6D162)',
          }}
        />
      </div>
    </div>
  );
}
