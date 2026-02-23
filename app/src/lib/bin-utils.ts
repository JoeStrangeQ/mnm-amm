import { getPriceFromBinId, priceToDecimal } from '@sdk/math';
import type { BinArray } from '@sdk/types';
import type { ChartBin, ChartData } from '@/types';

export function binArrayToChartData(
  binArray: BinArray,
  binStep: number,
  activeBinId: number,
  decimalMultiplier: number = 1,
  decimalsX: number = 9,
  decimalsY: number = 6
): ChartData {
  return binArraysToChartData([binArray], binStep, activeBinId, decimalMultiplier, decimalsX, decimalsY);
}

/**
 * Convert multiple BinArrays into unified chart data.
 * Handles positions that span multiple BinArray boundaries.
 */
export function binArraysToChartData(
  binArrays: BinArray[],
  binStep: number,
  activeBinId: number,
  decimalMultiplier: number = 1,
  decimalsX: number = 9,
  decimalsY: number = 6
): ChartData {
  const bins: ChartBin[] = [];
  let maxLiquidity = 0;

  const divX = Math.pow(10, decimalsX);
  const divY = Math.pow(10, decimalsY);

  for (const binArray of binArrays) {
    for (let i = 0; i < 64; i++) {
      const bin = binArray.bins[i];
      if (!bin) continue;

      const binId = binArray.index * 64 + i;
      const priceQ64 = getPriceFromBinId(binId, binStep);
      const price = priceToDecimal(priceQ64) * decimalMultiplier;

      const liquidityX = safeToNumber(bin.liquidityX) / divX;
      const liquidityY = safeToNumber(bin.liquidityY) / divY;
      const shiftLiquidityX = safeToNumber(bin.shiftLiquidityX) / divX;
      const shiftLiquidityY = safeToNumber(bin.shiftLiquidityY) / divY;
      const isActive = binId === activeBinId;

      const totalValueY = liquidityX * price + liquidityY;
      if (totalValueY === 0 && !isActive) continue;
      if (totalValueY > maxLiquidity) maxLiquidity = totalValueY;

      bins.push({
        binId, price, liquidityX, liquidityY,
        shiftLiquidityX, shiftLiquidityY, isActive,
        valueY: totalValueY,
      });
    }
  }

  // Sort by binId for consistent display
  bins.sort((a, b) => a.binId - b.binId);
  return { bins, maxLiquidity };
}

function safeToNumber(bn: any): number {
  if (!bn) return 0;
  try {
    return typeof bn.toNumber === 'function' ? bn.toNumber() : Number(bn);
  } catch {
    return Number(bn.toString());
  }
}
