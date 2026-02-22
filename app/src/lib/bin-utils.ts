import { getPriceFromBinId, priceToDecimal } from '@sdk/math';
import type { BinArray } from '@sdk/types';
import type { ChartBin, ChartData } from '@/types';

export function binArrayToChartData(
  binArray: BinArray,
  binStep: number,
  activeBinId: number,
  decimalMultiplier: number = 1
): ChartData {
  const bins: ChartBin[] = [];
  let maxLiquidity = 0;

  for (let i = 0; i < 64; i++) {
    const bin = binArray.bins[i];
    if (!bin) continue;

    const binId = binArray.index * 64 + i;
    const priceQ64 = getPriceFromBinId(binId, binStep);
    const price = priceToDecimal(priceQ64) * decimalMultiplier;

    const liquidityX = safeToNumber(bin.liquidityX);
    const liquidityY = safeToNumber(bin.liquidityY);
    const shiftLiquidityX = safeToNumber(bin.shiftLiquidityX);
    const shiftLiquidityY = safeToNumber(bin.shiftLiquidityY);
    const isActive = binId === activeBinId;

    const total = liquidityX + liquidityY;

    if (total === 0 && !isActive) continue;

    if (total > maxLiquidity) maxLiquidity = total;

    bins.push({
      binId,
      price,
      liquidityX,
      liquidityY,
      shiftLiquidityX,
      shiftLiquidityY,
      isActive,
    });
  }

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
