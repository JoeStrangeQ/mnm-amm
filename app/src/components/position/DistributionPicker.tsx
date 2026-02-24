'use client';

export type DistributionShape = 'flat' | 'bid-ask' | 'gaussian';

interface DistributionPickerProps {
  value: DistributionShape;
  onChange: (shape: DistributionShape) => void;
}

const SHAPES: { value: DistributionShape; label: string; desc: string; bars: number[] }[] = [
  {
    value: 'flat',
    label: 'Flat',
    desc: 'Uniform across all bins',
    bars: [1, 1, 1, 1, 1, 1, 1, 1, 1],
  },
  {
    value: 'bid-ask',
    label: 'Bid-Ask',
    desc: 'Heavier on edges (U-shape)',
    bars: [1, 0.6, 0.3, 0.15, 0.1, 0.15, 0.3, 0.6, 1],
  },
  {
    value: 'gaussian',
    label: 'Gaussian',
    desc: 'Bell curve at center',
    bars: [0.1, 0.25, 0.5, 0.8, 1, 0.8, 0.5, 0.25, 0.1],
  },
];

function MiniChart({ bars, active }: { bars: number[]; active: boolean }) {
  const w = 8;
  const gap = 2;
  const totalW = bars.length * (w + gap) - gap;
  const h = 28;
  return (
    <svg viewBox={`0 0 ${totalW} ${h}`} className="w-full h-7">
      {bars.map((v, i) => {
        const barH = Math.max(2, v * 24);
        return (
          <rect
            key={i}
            x={i * (w + gap)}
            y={h - barH}
            width={w}
            height={barH}
            rx={1}
            fill={active ? 'var(--m-accent)' : 'currentColor'}
            opacity={active ? 0.9 : 0.3}
          />
        );
      })}
    </svg>
  );
}

export function DistributionPicker({ value, onChange }: DistributionPickerProps) {
  return (
    <div>
      <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-3 flex items-center gap-2">
        <span className="w-1 h-4 bg-m-accent rounded-full" />
        Distribution Shape
      </div>
      <div className="grid grid-cols-3 gap-2">
        {SHAPES.map((shape) => {
          const selected = value === shape.value;
          return (
            <button
              key={shape.value}
              onClick={() => onChange(shape.value)}
              className={`rounded-lg px-3 py-3 text-left transition-all duration-150 border ${
                selected
                  ? 'border-m-accent/40 bg-m-accent/10 text-m-text-primary'
                  : 'border-white/[0.06] bg-white/[0.02] text-m-text-secondary hover:border-white/[0.12]'
              }`}
            >
              <MiniChart bars={shape.bars} active={selected} />
              <div className="text-xs font-medium mt-2">{shape.label}</div>
              <div className="text-[10px] text-m-text-tertiary mt-0.5">{shape.desc}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
