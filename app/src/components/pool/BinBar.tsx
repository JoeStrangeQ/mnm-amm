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

  // Use USD-normalized value for bar height (maxLiquidity is also in USD terms)
  const totalValue = bin.valueY ?? (bin.liquidityX + bin.liquidityY);
  const totalHeight = (totalValue / maxLiquidity) * maxHeight;

  const barBottom = maxHeight;
  const gap = 1;
  const barWidth = Math.max(width - gap, 1);

  // Determine opacity based on distance from active bin
  let binOpacity = 0.2;
  if (bin.isActive) {
    binOpacity = 1;
  } else if (activeBinIndex >= 0) {
    const dist = Math.abs(index - activeBinIndex);
    if (dist <= 2) binOpacity = 0.5;
    else if (dist <= 5) binOpacity = 0.3;
  }

  // For empty bins
  if (totalValue === 0) {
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

  // DLMM bin coloring:
  // - Bins below active: contain only token Y → use Y gradient
  // - Bins above active: contain only token X → use X gradient
  // - Active bin: may contain both → show split
  const hasOnlyX = bin.liquidityX > 0 && bin.liquidityY === 0;
  const hasOnlyY = bin.liquidityY > 0 && bin.liquidityX === 0;
  const hasBoth = bin.liquidityX > 0 && bin.liquidityY > 0;

  // Single-asset bin: render as one solid bar
  if (hasOnlyX || hasOnlyY) {
    const fill = hasOnlyX ? 'url(#grad-bin-x)' : 'url(#grad-bin-y)';
    return (
      <g
        onMouseEnter={() => onHover(bin, x + barWidth / 2, barBottom - totalHeight)}
        onMouseLeave={onLeave}
        style={{ cursor: 'pointer' }}
      >
        <rect
          x={x}
          y={barBottom - totalHeight}
          width={barWidth}
          height={Math.max(totalHeight, 0)}
          fill={fill}
          opacity={binOpacity}
          rx={1}
          style={{ transition: 'y 600ms var(--m-ease-flow), height 600ms var(--m-ease-flow), opacity 350ms' }}
        />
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

  // Active/mixed bin: show Y on bottom, X on top with a visible split line
  // Use USD-proportional split: X valued at bin price, Y as-is
  const xValueY = bin.liquidityX * bin.price; // X in quote (Y) terms
  const yValueY = bin.liquidityY;
  const splitTotal = xValueY + yValueY || 1;
  const yHeight = (yValueY / splitTotal) * totalHeight;
  const xHeight = (xValueY / splitTotal) * totalHeight;

  return (
    <g
      onMouseEnter={() => onHover(bin, x + barWidth / 2, barBottom - totalHeight)}
      onMouseLeave={onLeave}
      style={{ cursor: 'pointer' }}
    >
      {/* Token Y (bottom half) */}
      <rect
        x={x}
        y={barBottom - yHeight}
        width={barWidth}
        height={Math.max(yHeight, 0)}
        fill="url(#grad-bin-y)"
        opacity={binOpacity}
        rx={0}
        style={{ transition: 'y 600ms var(--m-ease-flow), height 600ms var(--m-ease-flow), opacity 350ms' }}
      />

      {/* Token X (top half) */}
      <rect
        x={x}
        y={barBottom - yHeight - xHeight}
        width={barWidth}
        height={Math.max(xHeight, 0)}
        fill="url(#grad-bin-x)"
        opacity={binOpacity}
        rx={0}
        style={{ transition: 'y 600ms var(--m-ease-flow), height 600ms var(--m-ease-flow), opacity 350ms' }}
      />

      {/* Split line between X and Y in mixed bins */}
      {hasBoth && yHeight > 0 && xHeight > 0 && (
        <line
          x1={x}
          y1={barBottom - yHeight}
          x2={x + barWidth}
          y2={barBottom - yHeight}
          stroke="rgba(0,0,0,0.3)"
          strokeWidth={0.5}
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
