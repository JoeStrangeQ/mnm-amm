'use client';

import { useState, useRef, useCallback } from 'react';
import type { ChartBin } from '@/types';
import { BinBar } from './BinBar';
import { BinTooltip } from './BinTooltip';
import { formatPriceNumber } from '@/lib/format';

interface BinChartProps {
  bins: ChartBin[];
  maxLiquidity: number;
  activeBinId: number;
  tokenXSymbol?: string;
  tokenYSymbol?: string;
  className?: string;
}

const CHART_W = 800;
const CHART_H = 360;
const PADDING = { top: 30, right: 20, bottom: 40, left: 20 };
const PLOT_W = CHART_W - PADDING.left - PADDING.right;
const PLOT_H = CHART_H - PADDING.top - PADDING.bottom;

export function BinChart({
  bins,
  maxLiquidity,
  activeBinId,
  tokenXSymbol = 'X',
  tokenYSymbol = 'Y',
  className = '',
}: BinChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [tooltip, setTooltip] = useState<{
    bin: ChartBin;
    x: number;
    y: number;
  } | null>(null);

  const handleHover = useCallback(
    (bin: ChartBin, svgX: number, svgY: number) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const scaleX = rect.width / CHART_W;
      const scaleY = rect.height / CHART_H;
      setTooltip({
        bin,
        x: (PADDING.left + svgX) * scaleX,
        y: (PADDING.top + svgY) * scaleY,
      });
    },
    []
  );

  const handleLeave = useCallback(() => setTooltip(null), []);

  if (bins.length === 0) {
    return (
      <div
        className={`flex items-center justify-center h-64 text-m-text-tertiary ${className}`}
      >
        No liquidity data
      </div>
    );
  }

  const barWidth = PLOT_W / bins.length;
  const activeBin = bins.find((b) => b.isActive);
  const activeIndex = bins.findIndex((b) => b.isActive);

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <svg
        viewBox={`0 0 ${CHART_W} ${CHART_H}`}
        className="w-full h-auto"
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          {/* VDL cyan/teal gradients */}
          <linearGradient id="grad-bin-y" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--m-accent-hot)" />
            <stop offset="100%" stopColor="#9ABB4E" />
          </linearGradient>
          <linearGradient id="grad-bin-x" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--m-accent)" />
            <stop offset="100%" stopColor="#8A4FC0" />
          </linearGradient>
          {activeIndex >= 0 && (
            <radialGradient
              id="active-glow"
              cx="50%"
              cy="50%"
              r="50%"
            >
              <stop offset="0%" stopColor="var(--m-accent)" stopOpacity="0.15" />
              <stop offset="100%" stopColor="var(--m-accent)" stopOpacity="0" />
            </radialGradient>
          )}
        </defs>

        <g transform={`translate(${PADDING.left}, ${PADDING.top})`}>
          {/* Grid lines */}
          {[0.25, 0.5, 0.75].map((frac) => (
            <line
              key={frac}
              x1={0}
              y1={PLOT_H * (1 - frac)}
              x2={PLOT_W}
              y2={PLOT_H * (1 - frac)}
              stroke="var(--m-border)"
              strokeOpacity={0.5}
            />
          ))}

          {/* Active bin ambient glow */}
          {activeIndex >= 0 && (
            <circle
              cx={activeIndex * barWidth + barWidth / 2}
              cy={PLOT_H * 0.5}
              r={barWidth * 2.5}
              fill="url(#active-glow)"
              className="animate-pulse-glow"
              style={{ animationDuration: '3s' }}
            />
          )}

          {/* Bars */}
          {bins.map((bin, i) => (
            <BinBar
              key={bin.binId}
              bin={bin}
              x={i * barWidth}
              width={barWidth}
              maxHeight={PLOT_H}
              maxLiquidity={maxLiquidity}
              onHover={handleHover}
              onLeave={handleLeave}
              index={i}
              activeBinIndex={activeIndex}
            />
          ))}

          {/* Active bin dashed line */}
          {activeIndex >= 0 && (
            <>
              <line
                x1={activeIndex * barWidth + barWidth / 2}
                y1={0}
                x2={activeIndex * barWidth + barWidth / 2}
                y2={PLOT_H}
                stroke="var(--m-accent)"
                strokeWidth={1}
                strokeDasharray="4 3"
                strokeOpacity={0.6}
                className="active-bin-line"
              />
              {activeBin && (
                <text
                  x={activeIndex * barWidth + barWidth / 2}
                  y={-8}
                  textAnchor="middle"
                  fill="var(--m-accent)"
                  fontSize={11}
                  fontFamily="'JetBrains Mono', monospace"
                >
                  {formatPriceNumber(activeBin.price)}
                </text>
              )}
            </>
          )}

          {/* X-axis price labels */}
          {bins
            .filter((_, i) => i % Math.max(1, Math.floor(bins.length / 5)) === 0)
            .map((bin) => {
              const idx = bins.indexOf(bin);
              return (
                <text
                  key={bin.binId}
                  x={idx * barWidth + barWidth / 2}
                  y={PLOT_H + 20}
                  textAnchor="middle"
                  fill="var(--m-text-tertiary)"
                  fontSize={10}
                  fontFamily="'JetBrains Mono', monospace"
                >
                  {formatPriceNumber(bin.price)}
                </text>
              );
            })}

          {/* Edge prices */}
          {bins.length > 0 && (
            <>
              <text
                x={0}
                y={PLOT_H + 34}
                textAnchor="start"
                fill="var(--m-text-tertiary)"
                fontSize={9}
                fontFamily="'JetBrains Mono', monospace"
              >
                {formatPriceNumber(bins[0].price)}
              </text>
              <text
                x={PLOT_W}
                y={PLOT_H + 34}
                textAnchor="end"
                fill="var(--m-text-tertiary)"
                fontSize={9}
                fontFamily="'JetBrains Mono', monospace"
              >
                {formatPriceNumber(bins[bins.length - 1].price)}
              </text>
            </>
          )}
        </g>
      </svg>

      {/* Tooltip overlay */}
      <BinTooltip
        bin={tooltip?.bin ?? null}
        x={tooltip?.x ?? 0}
        y={tooltip?.y ?? 0}
        tokenXSymbol={tokenXSymbol}
        tokenYSymbol={tokenYSymbol}
      />
    </div>
  );
}
