import BN from 'bn.js';
import { PublicKey } from '@solana/web3.js';

export interface ChartBin {
  binId: number;
  price: number;
  liquidityX: number;
  liquidityY: number;
  shiftLiquidityX: number;
  shiftLiquidityY: number;
  isActive: boolean;
  /** Total value in quote token (Y) terms: liquidityX * price + liquidityY */
  valueY?: number;
}

export interface ChartData {
  bins: ChartBin[];
  maxLiquidity: number;
}

export interface SwapFormState {
  amountIn: string;
  swapXtoY: boolean;
  slippageBps: number;
}

export interface PoolDisplayData {
  address: string;
  activeBinId: number;
  activePrice: number;
  binStep: number;
  lpFeeBps: number;
  protocolFeeBps: number;
  totalLiquidityX: string;
  totalLiquidityY: string;
  mintX: string;
  mintY: string;
  isPaused: boolean;
  shiftEnabled: boolean;
  shiftDefaultMode: number;
}

export interface PositionDisplayData {
  address: PublicKey;
  lowerBinId: number;
  upperBinId: number;
  lowerPrice: number;
  upperPrice: number;
  shiftMode: number;
  feesOwedX: BN;
  feesOwedY: BN;
  totalShares: BN;
}
