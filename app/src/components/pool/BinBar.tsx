'use client';

import type { ChartBin } from '@/types';

interface BinBarProps {
  bin: ChartBin;
  x: number;
  width: number;
  maxHeight: number;
  maxLiquidity: number;
  onHover: (bin: ChartBin, x: number, y: number) => void;
  onLeave: () => void;
  index?: number;
  activeBinIndex?: number;
}

export function BinBar({
  bin,
  x,
  width,
  maxHeight,
  maxLiquidity,
  onHover,
  onLeave,
  index = 0,
  activeBinIndex = -1,
}: BinBarProps) {
  if (maxLiquidity === 0) return null;

  const totalLiq = bin.liquidityX + bin.liquidityY;
  const yHeight = (bin.liquidityY / maxLiquidity) * maxHeight;
  const xHeight = (bin.liquidityX / maxLiquidity) * maxHeight;
  const totalHeight = yHeight + xHeight;

  const shiftYHeight = (bin.shiftLiquidityY / maxLiquidity) * maxHeight;
  const shiftXHeight = (bin.shiftLiquidityX / maxLiquidity) * maxHeight;

  const barBottom = maxHeight;
  const gap = 1;
  const barWidth = Math.max(width - gap, 1);

  // Determine opacity based on distance from active bin
  let binOpacity = 0.2; // distant
  if (bin.isActive) {
    binOpacity = 1;
  } else if (activeBinIndex >= 0) {
    const dist = Math.abs(index - activeBinIndex);
    if (dist <= 2) binOpacity = 0.5; // adjacent
    else if (dist <= 5) binOpacity = 0.3;
  }

  // For empty bins
  if (totalLiq === 0) {
    return (
      <g
        onMouseEnter={() => onHover(bin, x + barWidth / 2, barBottom)}
        onMouseLeave={onLeave}
        style={{ cursor: 'pointer' }}
      >
        <rect
          x={x}
          y={barBottom - 2}
          width={barWidth}
          height={2}
          fill="var(--m-bin-empty)"
          rx={1}
        />
      </g>
    );
  }

  return (
    <g
      onMouseEnter={() => onHover(bin, x + barWidth / 2, barBottom - totalHeight)}
      onMouseLeave={onLeave}
      style={{ cursor: 'pointer' }}
    >
      {/* Token Y (teal/hot) -- bottom */}
      <rect
        x={x}
        y={barBottom - yHeight}
        width={barWidth}
        height={Math.max(yHeight, 0)}
        fill="url(#grad-bin-y)"
        opacity={binOpacity}
        rx={1}
        style={{ transition: 'y 600ms var(--m-ease-flow), height 600ms var(--m-ease-flow), opacity 350ms' }}
      />
      {/* Shift Y overlay */}
      {shiftYHeight > 0 && (
        <rect
          x={x}
          y={barBottom - shiftYHeight}
          width={barWidth}
          height={Math.max(shiftYHeight, 0)}
          fill="url(#grad-bin-y)"
          opacity={binOpacity * 0.4}
          rx={1}
          style={{ transition: 'y 600ms var(--m-ease-flow), height 600ms var(--m-ease-flow)' }}
        />
      )}

      {/* Token X (cyan/accent) -- on top of Y */}
      <rect
        x={x}
        y={barBottom - yHeight - xHeight}
        width={barWidth}
        height={Math.max(xHeight, 0)}
        fill="url(#grad-bin-x)"
        opacity={binOpacity}
        rx={1}
        style={{ transition: 'y 600ms var(--m-ease-flow), height 600ms var(--m-ease-flow), opacity 350ms' }}
      />
      {/* Shift X overlay */}
      {shiftXHeight > 0 && (
        <rect
          x={x}
          y={barBottom - yHeight - shiftXHeight}
          width={barWidth}
          height={Math.max(shiftXHeight, 0)}
          fill="url(#grad-bin-x)"
          opacity={binOpacity * 0.4}
          rx={1}
          style={{ transition: 'y 600ms var(--m-ease-flow), height 600ms var(--m-ease-flow)' }}
        />
      )}

      {/* Active bin glow outline */}
      {bin.isActive && (
        <rect
          x={x - 1}
          y={barBottom - totalHeight - 2}
          width={barWidth + 2}
          height={totalHeight + 2}
          fill="none"
          stroke="var(--m-accent)"
          strokeWidth={1.5}
          strokeDasharray="3 2"
          rx={1}
          className="active-bin-line"
          style={{
            transition: 'y 600ms var(--m-ease-flow), height 600ms var(--m-ease-flow)',
            filter: 'drop-shadow(0 0 4px rgba(168, 102, 221, 0.4))',
          }}
        />
      )}
    </g>
  );
}
