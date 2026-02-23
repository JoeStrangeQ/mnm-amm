import type { ChartBin } from '@/types';

/**
 * Aggregates consecutive bins into buckets when there are too many to render individually.
 * Each bucket sums liquidityX/Y/valueY, averages price, and is active if any constituent bin was.
 */
export function aggregateBins(bins: ChartBin[], maxBuckets: number = 80): ChartBin[] {
  if (bins.length <= maxBuckets || maxBuckets <= 0) return bins;
  if (bins.length === 0) return [];

  const bucketSize = bins.length / maxBuckets;
  const result: ChartBin[] = [];

  for (let i = 0; i < maxBuckets; i++) {
    const start = Math.floor(i * bucketSize);
    const end = Math.floor((i + 1) * bucketSize);
    const slice = bins.slice(start, end);
    if (slice.length === 0) continue;

    let liquidityX = 0;
    let liquidityY = 0;
    let valueY = 0;
    let priceSum = 0;
    let isActive = false;
    let shiftLiquidityX = 0;
    let shiftLiquidityY = 0;

    for (const bin of slice) {
      liquidityX += bin.liquidityX;
      liquidityY += bin.liquidityY;
      valueY += bin.valueY ?? 0;
      priceSum += bin.price;
      if (bin.isActive) isActive = true;
      shiftLiquidityX += bin.shiftLiquidityX;
      shiftLiquidityY += bin.shiftLiquidityY;
    }

    const aggregated: ChartBin = {
      binId: slice[0].binId,
      liquidityX,
      liquidityY,
      shiftLiquidityX,
      shiftLiquidityY,
      price: priceSum / slice.length,
      isActive,
      valueY,
    };

    result.push(aggregated);
  }

  return result;
}
