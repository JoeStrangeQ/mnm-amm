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

/** SVG path for a rect with only the top two corners rounded */
function roundedTopRect(x: number, y: number, w: number, h: number, r: number): string {
  if (h <= 0 || w <= 0) return '';
  const cr = Math.min(r, h / 2, w / 2); // clamp radius
  const bottom = y + h;
  return `M ${x},${bottom} V ${y + cr} Q ${x},${y} ${x + cr},${y} H ${x + w - cr} Q ${x + w},${y} ${x + w},${y + cr} V ${bottom} Z`;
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

  const totalValue = bin.valueY ?? (bin.liquidityX + bin.liquidityY);
  const totalHeight = (totalValue / maxLiquidity) * maxHeight;

  const barBottom = maxHeight;
  const gap = 1;
  const barWidth = Math.max(width - gap, 1);
  const R = 4; // top corner radius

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

  const hasOnlyX = bin.liquidityX > 0 && bin.liquidityY === 0;
  const hasOnlyY = bin.liquidityY > 0 && bin.liquidityX === 0;
  const hasBoth = bin.liquidityX > 0 && bin.liquidityY > 0;

  // Single-asset bin
  if (hasOnlyX || hasOnlyY) {
    const fill = hasOnlyX ? 'url(#grad-bin-x)' : 'url(#grad-bin-y)';
    const barY = barBottom - totalHeight;
    return (
      <g
        onMouseEnter={() => onHover(bin, x + barWidth / 2, barY)}
        onMouseLeave={onLeave}
        style={{ cursor: 'pointer' }}
      >
        <path
          d={roundedTopRect(x, barY, barWidth, totalHeight, R)}
          fill={fill}
          opacity={binOpacity}
          style={{ transition: 'd 600ms var(--m-ease-flow), opacity 350ms' }}
        />
        {bin.isActive && (
          <path
            d={roundedTopRect(x - 1, barY - 2, barWidth + 2, totalHeight + 2, R)}
            fill="none"
            stroke="var(--m-accent)"
            strokeWidth={1.5}
            strokeDasharray="3 2"
            className="active-bin-line"
            style={{
              transition: 'd 600ms var(--m-ease-flow)',
              filter: 'drop-shadow(0 0 4px rgba(168, 102, 221, 0.4))',
            }}
          />
        )}
      </g>
    );
  }

  // Active/mixed bin: Y on bottom, X on top
  const xValueY = bin.liquidityX * bin.price;
  const yValueY = bin.liquidityY;
  const splitTotal = xValueY + yValueY || 1;
  const yHeight = (yValueY / splitTotal) * totalHeight;
  const xHeight = (xValueY / splitTotal) * totalHeight;

  const xBarY = barBottom - yHeight - xHeight;

  return (
    <g
      onMouseEnter={() => onHover(bin, x + barWidth / 2, xBarY)}
      onMouseLeave={onLeave}
      style={{ cursor: 'pointer' }}
    >
      {/* Token Y (bottom half) — flat top */}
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

      {/* Token X (top half) — rounded top */}
      <path
        d={roundedTopRect(x, xBarY, barWidth, Math.max(xHeight, 0), R)}
        fill="url(#grad-bin-x)"
        opacity={binOpacity}
        style={{ transition: 'd 600ms var(--m-ease-flow), opacity 350ms' }}
      />

      {/* Split line */}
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
        <path
          d={roundedTopRect(x - 1, xBarY - 2, barWidth + 2, totalHeight + 2, R)}
          fill="none"
          stroke="var(--m-accent)"
          strokeWidth={1.5}
          strokeDasharray="3 2"
          className="active-bin-line"
          style={{
            transition: 'd 600ms var(--m-ease-flow)',
            filter: 'drop-shadow(0 0 4px rgba(168, 102, 221, 0.4))',
          }}
        />
      )}
    </g>
  );
}
