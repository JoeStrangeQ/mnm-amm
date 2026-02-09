import BN from "bn.js";
import { SwapResult } from "./types";

/**
 * Q64.64 fixed-point constant representing 1.0.
 *
 * In Q64.64 format, the integer part occupies the upper 64 bits and the
 * fractional part occupies the lower 64 bits. So 1.0 = 2^64.
 */
export const Q64_ONE = new BN(1).shln(64);

/**
 * Multiply two Q64.64 fixed-point numbers: result = (a * b) >> 64.
 *
 * BN.js handles arbitrarily large intermediates natively, so we do not
 * need the split-multiplication trick used in the on-chain Rust code.
 *
 * @param a - First Q64.64 operand
 * @param b - Second Q64.64 operand
 * @returns Product in Q64.64 format
 */
export function q64Mul(a: BN, b: BN): BN {
  return a.mul(b).shrn(64);
}

/**
 * Divide two Q64.64 fixed-point numbers: result = (a << 64) / b.
 *
 * Returns BN max value (2^128 - 1) on division by zero, matching the
 * on-chain saturating behavior.
 *
 * @param a - Numerator in Q64.64 format
 * @param b - Denominator in Q64.64 format
 * @returns Quotient in Q64.64 format
 */
export function q64Div(a: BN, b: BN): BN {
  if (b.isZero()) {
    // Saturate: return u128::MAX equivalent
    return new BN(1).shln(128).subn(1);
  }
  return a.shln(64).div(b);
}

/**
 * Binary exponentiation in Q64.64 fixed-point.
 *
 * Computes base^exp where base is in Q64.64 format and exp is a
 * non-negative integer. Uses the square-and-multiply algorithm for
 * O(log exp) performance.
 *
 * @param base - Base value in Q64.64 format
 * @param exp - Non-negative integer exponent
 * @returns Result in Q64.64 format
 */
function powQ64(base: BN, exp: number): BN {
  if (exp === 0) {
    return Q64_ONE.clone();
  }

  let result = Q64_ONE.clone();
  let b = base.clone();
  let e = exp;

  while (e > 0) {
    if (e & 1) {
      result = q64Mul(result, b);
    }
    b = q64Mul(b, b);
    e >>= 1;
  }

  return result;
}

/**
 * Compute the price for a given bin using Q64.64 fixed-point arithmetic.
 *
 * price = (1 + binStep / 10000) ^ binId
 *
 * For negative binId, computes the reciprocal: 1 / base^|binId|.
 *
 * @param binId - Signed bin ID (i32 range)
 * @param binStep - Bin step in basis points (e.g. 10 = 0.10%)
 * @returns Price in Q64.64 fixed-point format
 */
export function getPriceFromBinId(binId: number, binStep: number): BN {
  // base = 1 + binStep/10000 in Q64.64
  const base = Q64_ONE.add(Q64_ONE.muln(binStep).divn(10000));

  if (binId === 0) {
    return Q64_ONE.clone();
  }

  const absExp = Math.abs(binId);
  const result = powQ64(base, absExp);

  if (binId < 0) {
    // For negative exponents: 1/result in Q64.64
    return q64Div(Q64_ONE, result);
  }

  return result;
}

/**
 * Compute the output of a single-bin swap.
 *
 * Mirrors the on-chain `compute_swap_amount` logic exactly:
 * - If swapXtoY: user sends X, receives Y at the given price.
 * - If !swapXtoY: user sends Y, receives X at the given price.
 * - Output is capped by available liquidity in the bin.
 *
 * @param amountIn - Amount of input token (raw u64 value, not Q64.64)
 * @param liquidityX - Available X liquidity in the bin
 * @param liquidityY - Available Y liquidity in the bin
 * @param price - Bin price in Q64.64 format
 * @param swapXtoY - Direction: true = sell X for Y, false = sell Y for X
 * @returns SwapResult with amountOut and amountConsumed
 */
export function computeSwapAmount(
  amountIn: BN,
  liquidityX: BN,
  liquidityY: BN,
  price: BN,
  swapXtoY: boolean
): SwapResult {
  if (swapXtoY) {
    // User sends X, receives Y.
    // amountYOut = amountIn * price (Q64.64 mul shifts right by 64)
    const amountYOutFull = q64Mul(amountIn, price);
    const amountYOut = BN.min(amountYOutFull, liquidityY);

    let amountXConsumed: BN;
    if (amountYOut.eq(liquidityY)) {
      // Consumed all Y; compute how much X that cost: cost = liquidityY / price
      const cost = q64Div(liquidityY, price);
      amountXConsumed = BN.min(cost, amountIn);
    } else {
      amountXConsumed = amountIn.clone();
    }

    return { amountOut: amountYOut, amountConsumed: amountXConsumed };
  } else {
    // User sends Y, receives X.
    // amountXOut = amountIn / price
    const amountXOutFull = q64Div(amountIn, price);
    const amountXOut = BN.min(amountXOutFull, liquidityX);

    let amountYConsumed: BN;
    if (amountXOut.eq(liquidityX)) {
      // Consumed all X; compute how much Y that cost: cost = liquidityX * price
      const cost = q64Mul(liquidityX, price);
      amountYConsumed = BN.min(cost, amountIn);
    } else {
      amountYConsumed = amountIn.clone();
    }

    return { amountOut: amountXOut, amountConsumed: amountYConsumed };
  }
}

/**
 * Compute the fee amount from a given input amount.
 *
 * fee = (amount * feeBps) / 10000
 *
 * Uses u128 intermediate to avoid overflow, matching on-chain behavior.
 *
 * @param amount - Input amount (u64)
 * @param feeBps - Fee in basis points (e.g. 30 = 0.30%)
 * @returns Fee amount (u64)
 */
export function computeFee(amount: BN, feeBps: number): BN {
  return amount.muln(feeBps).divn(10000);
}

/**
 * Update a fee growth accumulator.
 *
 * feeGrowth += (feeAmount << 64) / totalLiquidity
 *
 * Uses wrapping addition to match on-chain u128 wrapping semantics.
 *
 * @param feeGrowthGlobal - Current fee growth accumulator (Q64.64)
 * @param feeAmount - New fee to accumulate (u64)
 * @param totalLiquidity - Total liquidity in the pool/bin (u64)
 * @returns Updated fee growth accumulator (Q64.64)
 */
export function updateFeeGrowth(
  feeGrowthGlobal: BN,
  feeAmount: BN,
  totalLiquidity: BN
): BN {
  if (totalLiquidity.isZero()) {
    return feeGrowthGlobal.clone();
  }
  const delta = feeAmount.shln(64).div(totalLiquidity);
  return feeGrowthGlobal.add(delta);
}

/**
 * Compute fees owed to a position based on fee growth delta.
 *
 * fees = (feeGrowthCurrent - feeGrowthCheckpoint) * liquidity >> 64
 *
 * @param feeGrowthCurrent - Current global fee growth (Q64.64)
 * @param feeGrowthCheckpoint - Position's last recorded fee growth (Q64.64)
 * @param liquidity - Position's total liquidity shares
 * @returns Fees owed (u64)
 */
export function computeFeesOwed(
  feeGrowthCurrent: BN,
  feeGrowthCheckpoint: BN,
  liquidity: BN
): BN {
  // Use wrapping subtraction (handle underflow by adding 2^128 and masking)
  const u128Mask = new BN(1).shln(128).subn(1);
  const delta = feeGrowthCurrent.sub(feeGrowthCheckpoint).and(u128Mask);
  return delta.mul(liquidity).shrn(64);
}

/**
 * Convert a Q64.64 fixed-point price to a human-readable decimal number.
 *
 * Useful for display purposes. NOT suitable for on-chain precision math.
 *
 * @param priceQ64 - Price in Q64.64 format
 * @returns Approximate decimal representation
 */
export function priceToDecimal(priceQ64: BN): number {
  // Split into integer and fractional parts
  const intPart = priceQ64.shrn(64);
  const fracPart = priceQ64.and(Q64_ONE.subn(1));

  // Convert fractional part: fracPart / 2^64
  // Shift right by 32 first to stay within 53-bit safe integer range,
  // then divide by remaining 2^32 in floating point.
  const fracDecimal = fracPart.shrn(32).toNumber() / Math.pow(2, 32);
  return intPart.toNumber() + fracDecimal;
}

/**
 * Convert a decimal price to Q64.64 fixed-point format.
 *
 * Useful for constructing test values. Limited by JavaScript floating-point
 * precision (~15 significant digits).
 *
 * @param price - Decimal price (e.g. 1.001)
 * @returns Approximate Q64.64 representation
 */
export function decimalToPrice(price: number): BN {
  const intPart = Math.floor(price);
  const fracPart = price - intPart;
  const intBN = new BN(intPart).shln(64);
  // fracPart * 2^64 -- use two multiplications to avoid precision loss
  const fracBN = new BN(Math.round(fracPart * Math.pow(2, 32))).shln(32);
  return intBN.add(fracBN);
}
