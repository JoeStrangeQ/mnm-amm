use anchor_lang::prelude::*;

/// Error codes for the MnM AMM program.
#[error_code]
pub enum MnmError {
    /// Bin step must be between 1 and 500 basis points.
    #[msg("Bin step must be between 1 and 500")]
    InvalidBinStep,
    /// Fee exceeds the maximum allowed value of 1000 bps (10%).
    #[msg("Fee exceeds maximum allowed (1000 bps = 10%)")]
    ExcessiveFee,
    /// The swap output was less than the minimum amount specified.
    #[msg("Slippage tolerance exceeded")]
    SlippageExceeded,
    /// The bin does not have enough liquidity to fill the request.
    #[msg("Insufficient liquidity in bin")]
    InsufficientLiquidity,
    /// The bin index is outside the valid range for the position or array.
    #[msg("Bin index out of range")]
    BinIndexOutOfRange,
    /// The position has no liquidity in the specified bin.
    #[msg("Position has no liquidity in specified bin")]
    EmptyPosition,
    /// The number of bins exceeds the maximum allowed per position (64).
    #[msg("Maximum bins per position exceeded")]
    MaxBinsExceeded,
    /// The pool is currently paused; no swaps or liquidity changes allowed.
    #[msg("Pool is paused")]
    PoolPaused,
    /// The bin array index does not match the expected value for this bin ID.
    #[msg("Invalid bin array index")]
    InvalidBinArrayIndex,
    /// An arithmetic operation overflowed.
    #[msg("Arithmetic overflow")]
    MathOverflow,
    /// The swap input amount is zero or too small to process.
    #[msg("Swap amount too small")]
    SwapAmountTooSmall,
    /// The swap crossed more bins than the maximum allowed (4).
    #[msg("Maximum bin crossings exceeded")]
    MaxCrossingsExceeded,
    /// Source and destination bin count arrays must have the same length.
    #[msg("Source and destination bin counts must match")]
    MismatchedBinCounts,
    /// The signer is not authorized for this operation.
    #[msg("Unauthorized")]
    Unauthorized,
    /// The two token mints provided are identical or invalid.
    #[msg("Invalid token pair")]
    InvalidTokenPair,
    /// The token program does not match the expected program for this mint.
    #[msg("Invalid token program")]
    InvalidTokenProgram,
    /// The active bin ID is outside the safe range for this bin step.
    #[msg("Active bin ID out of range")]
    ActiveBinIdOutOfRange,
    /// Cannot close the position because it still has liquidity or unclaimed fees.
    #[msg("Position still has liquidity or unclaimed fees")]
    PositionNotEmpty,
    /// Invalid shift mode value; must be 0 (static), 1 (right), 2 (left), or 3 (both).
    #[msg("Invalid shift mode (must be 0-3)")]
    InvalidShiftMode,
    /// Bin shifting is not enabled on this pool.
    #[msg("Bin shifting is not enabled on this pool")]
    ShiftNotEnabled,
    /// The provided bin array does not cover this position's bin range.
    #[msg("Bin array does not cover this position's range")]
    InvalidBinArray,
    /// A shift operation was attempted before the cooldown period expired.
    #[msg("Shift cooldown is active, try again later")]
    ShiftCooldownActive,
    /// The account data size does not match the expected struct size.
    #[msg("Invalid account size")]
    InvalidAccountSize,
    /// The account has already been migrated to the new layout.
    #[msg("Account already migrated")]
    AlreadyInitialized,
    /// Cannot close the pool because it still has liquidity, protocol fees, or non-empty vaults.
    #[msg("Pool still has liquidity, protocol fees, or non-empty vaults")]
    PoolNotEmpty,
    /// Cannot close the bin array because it still contains liquidity.
    #[msg("Bin array still has liquidity")]
    BinArrayNotEmpty,
    /// The tick map does not belong to the specified pool.
    #[msg("Tick map does not belong to this pool")]
    TickMapPoolMismatch,
    /// Cannot close the vault because it still holds tokens.
    #[msg("Vault token account is not empty")]
    VaultNotEmpty,
    /// The pool account has already been closed.
    #[msg("Pool account is already closed")]
    PoolAlreadyClosed,
}
