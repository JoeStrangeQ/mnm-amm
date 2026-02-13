'use client';

import { useRef, useEffect, useState } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  LineController,
  BarController,
  PolarAreaController,
  BarElement,
  LineElement,
  PointElement,
  ArcElement,
  RadialLinearScale,
  Filler,
  Tooltip,
  Legend,
} from 'chart.js';
import { Chart } from 'react-chartjs-2';

// Register all Chart.js components once (controllers + scales + elements)
ChartJS.register(
  LineController,
  BarController,
  PolarAreaController,
  CategoryScale,
  LinearScale,
  RadialLinearScale,
  BarElement,
  LineElement,
  PointElement,
  ArcElement,
  Filler,
  Tooltip,
  Legend,
);

// Global defaults
ChartJS.defaults.color = '#888';
ChartJS.defaults.borderColor = 'rgba(255,255,255,0.06)';

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 640);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);
  return isMobile;
}

interface BacktestChartProps {
  config: any;
  title: string;
  subtitle?: string;
  height?: number;
}

export function BacktestChart({ config, title, subtitle, height = 300 }: BacktestChartProps) {
  const chartRef = useRef<ChartJS>(null);
  const isMobile = useIsMobile();

  useEffect(() => {
    return () => {
      chartRef.current?.destroy();
    };
  }, []);

  if (!config) return null;

  // Reduce chart height on mobile for better scroll experience
  const effectiveHeight = isMobile ? Math.min(height, 220) : height;

  return (
    <div className="glass-card rounded-xl p-4 sm:p-5">
      <div className="text-xs sm:text-sm font-heading font-semibold text-m-text-primary mb-0.5">
        {title}
      </div>
      {subtitle && (
        <div className="text-[11px] sm:text-xs text-m-text-tertiary mb-3 sm:mb-4 leading-relaxed">
          {subtitle}
        </div>
      )}
      <div style={{ height: effectiveHeight }}>
        <Chart ref={chartRef} type={config.type} data={config.data} options={config.options} />
      </div>
    </div>
  );
}
