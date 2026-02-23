use anchor_lang::prelude::*;

#[error_code]
pub enum MnmError {
    #[msg("Bin step must be between 1 and 500")]
    InvalidBinStep,
    #[msg("Fee exceeds maximum allowed (1000 bps = 10%)")]
    ExcessiveFee,
    #[msg("Slippage tolerance exceeded")]
    SlippageExceeded,
    #[msg("Insufficient liquidity in bin")]
    InsufficientLiquidity,
    #[msg("Bin index out of range")]
    BinIndexOutOfRange,
    #[msg("Position has no liquidity in specified bin")]
    EmptyPosition,
    #[msg("Maximum bins per position exceeded")]
    MaxBinsExceeded,
    #[msg("Pool is paused")]
    PoolPaused,
    #[msg("Invalid bin array index")]
    InvalidBinArrayIndex,
    #[msg("Arithmetic overflow")]
    MathOverflow,
    #[msg("Swap amount too small")]
    SwapAmountTooSmall,
    #[msg("Maximum bin crossings exceeded")]
    MaxCrossingsExceeded,
    #[msg("Source and destination bin counts must match")]
    MismatchedBinCounts,
    #[msg("Unauthorized")]
    Unauthorized,
    #[msg("Invalid token pair")]
    InvalidTokenPair,
    #[msg("Invalid token program")]
    InvalidTokenProgram,
    #[msg("Active bin ID out of range")]
    ActiveBinIdOutOfRange,
    #[msg("Position still has liquidity or unclaimed fees")]
    PositionNotEmpty,
    #[msg("Invalid shift mode (must be 0-3)")]
    InvalidShiftMode,
    #[msg("Bin shifting is not enabled on this pool")]
    ShiftNotEnabled,
    #[msg("Bin array does not cover this position's range")]
    InvalidBinArray,
    #[msg("Shift cooldown is active, try again later")]
    ShiftCooldownActive,
    #[msg("Invalid account size")]
    InvalidAccountSize,
    #[msg("Account already migrated")]
    AlreadyInitialized,
    #[msg("Pool still has liquidity, protocol fees, or non-empty vaults")]
    PoolNotEmpty,
    #[msg("Bin array still has liquidity")]
    BinArrayNotEmpty,
    #[msg("Tick map does not belong to this pool")]
    TickMapPoolMismatch,
    #[msg("Vault token account is not empty")]
    VaultNotEmpty,
    #[msg("Pool account is already closed")]
    PoolAlreadyClosed,
}
