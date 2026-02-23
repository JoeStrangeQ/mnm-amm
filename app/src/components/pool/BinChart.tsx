'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import type { ChartBin } from '@/types';
import { BinBar } from './BinBar';
import { BinTooltip } from './BinTooltip';
import { formatPriceNumber } from '@/lib/format';
import { aggregateBins } from '@/lib/bin-aggregation';

interface BinChartProps {
  bins: ChartBin[];
  maxLiquidity: number;
  activeBinId: number;
  liveActiveBinId?: number | null;
  isLive?: boolean;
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
  liveActiveBinId,
  isLive = false,
  tokenXSymbol = 'X',
  tokenYSymbol = 'Y',
  className = '',
}: BinChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [pulsing, setPulsing] = useState(false);

  // Determine effective active bin (live overrides static)
  const effectiveBinId = liveActiveBinId != null ? liveActiveBinId : activeBinId;

  // Pulse animation when live bin changes
  useEffect(() => {
    if (liveActiveBinId == null) return;
    setPulsing(true);
    const t = setTimeout(() => setPulsing(false), 300);
    return () => clearTimeout(t);
  }, [liveActiveBinId]);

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

  const isAggregated = bins.length > 80;
  const displayBins = aggregateBins(bins, 80);
  const barWidth = PLOT_W / displayBins.length;

  // Find live active bin index (may differ from static isActive flag)
  const liveIndex = displayBins.findIndex((b) => b.binId === effectiveBinId);
  const staticIndex = displayBins.findIndex((b) => b.isActive);
  const activeIndex = liveIndex >= 0 ? liveIndex : staticIndex;
  const activeBin = activeIndex >= 0 ? displayBins[activeIndex] : undefined;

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

          {/* Smooth envelope curve connecting bar tops */}
          {(() => {
            const points = bins.map((bin, i) => {
              const totalValue = bin.valueY ?? (bin.liquidityX + bin.liquidityY);
              const h = maxLiquidity > 0 ? (totalValue / maxLiquidity) * PLOT_H : 0;
              return { x: i * barWidth + barWidth / 2, y: PLOT_H - h };
            });
            if (points.length < 2) return null;
            // Build cubic bezier path
            let d = `M ${points[0].x},${points[0].y}`;
            for (let i = 0; i < points.length - 1; i++) {
              const p0 = points[Math.max(i - 1, 0)];
              const p1 = points[i];
              const p2 = points[i + 1];
              const p3 = points[Math.min(i + 2, points.length - 1)];
              const cp1x = p1.x + (p2.x - p0.x) / 6;
              const cp1y = p1.y + (p2.y - p0.y) / 6;
              const cp2x = p2.x - (p3.x - p1.x) / 6;
              const cp2y = p2.y - (p3.y - p1.y) / 6;
              d += ` C ${cp1x},${cp1y} ${cp2x},${cp2y} ${p2.x},${p2.y}`;
            }
            return (
              <path
                d={d}
                fill="none"
                stroke="url(#grad-bin-y)"
                strokeWidth={1.5}
                strokeOpacity={0.3}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            );
          })()}

          {/* Bin count label when aggregated */}
          {isAggregated && (
            <text
              x={PLOT_W}
              y={-12}
              textAnchor="end"
              fill="var(--m-text-tertiary)"
              fontSize={10}
              fontFamily="'JetBrains Mono', monospace"
              opacity={0.7}
            >
              {bins.length.toLocaleString()} bins
            </text>
          )}

          {/* Bars */}
          {displayBins.map((bin, i) => (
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

          {/* Active bin dashed line — animated on live updates */}
          {activeIndex >= 0 && (
            <g
              style={{
                transform: `translateX(${activeIndex * barWidth + barWidth / 2}px)`,
                transition: 'transform 300ms ease-out',
              }}
            >
              <line
                x1={0}
                y1={0}
                x2={0}
                y2={PLOT_H}
                stroke="var(--m-accent)"
                strokeWidth={1}
                strokeDasharray="4 3"
                strokeOpacity={0.6}
                className="active-bin-line"
              />
              {/* Pulse circle on bin change */}
              <circle
                cx={0}
                cy={PLOT_H / 2}
                r={pulsing ? 6 : 4}
                fill="var(--m-accent)"
                fillOpacity={pulsing ? 0.5 : 0}
                style={{ transition: 'r 200ms ease-out, fill-opacity 200ms ease-out' }}
              />
              {activeBin && (
                <text
                  x={0}
                  y={-8}
                  textAnchor="middle"
                  fill="var(--m-accent)"
                  fontSize={11}
                  fontFamily="'JetBrains Mono', monospace"
                  style={{
                    transform: pulsing ? 'scale(1.1)' : 'scale(1)',
                    transformOrigin: 'center',
                    transition: 'transform 200ms ease-out',
                  }}
                >
                  {formatPriceNumber(activeBin.price)}
                </text>
              )}
              {/* LIVE indicator */}
              {isLive && (
                <g transform={`translate(${activeBin ? 0 : 0}, -20)`}>
                  <circle cx={-18} cy={-1} r={3} fill="#22c55e" />
                  <text
                    x={-10}
                    y={3}
                    fill="#22c55e"
                    fontSize={8}
                    fontFamily="'JetBrains Mono', monospace"
                    fontWeight="bold"
                  >
                    LIVE
                  </text>
                </g>
              )}
            </g>
          )}

          {/* X-axis price labels */}
          {displayBins
            .filter((_, i) => i % Math.max(1, Math.floor(displayBins.length / 5)) === 0)
            .map((bin) => {
              const idx = displayBins.indexOf(bin);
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
          {displayBins.length > 0 && (
            <>
              <text
                x={0}
                y={PLOT_H + 34}
                textAnchor="start"
                fill="var(--m-text-tertiary)"
                fontSize={9}
                fontFamily="'JetBrains Mono', monospace"
              >
                {formatPriceNumber(displayBins[0].price)}
              </text>
              <text
                x={PLOT_W}
                y={PLOT_H + 34}
                textAnchor="end"
                fill="var(--m-text-tertiary)"
                fontSize={9}
                fontFamily="'JetBrains Mono', monospace"
              >
                {formatPriceNumber(displayBins[displayBins.length - 1].price)}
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
