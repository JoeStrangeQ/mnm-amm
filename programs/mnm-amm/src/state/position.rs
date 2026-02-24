use anchor_lang::prelude::*;

/// Maximum number of bins a single position can span.
/// Must be ≤ 64 for bytemuck Pod/Zeroable compatibility.
pub const MAX_BINS_PER_POSITION: usize = 64;

/// Position represents an LP's liquidity across a contiguous range of bins.
///
/// PDA seeds: [b"position", pool.key(), owner.key(), &lower_bin_id.to_le_bytes()]
#[account(zero_copy(unsafe))]
#[repr(C)]
pub struct Position {
    /// Position owner's public key
    pub owner: Pubkey,
    /// Pool this position belongs to
    pub pool: Pubkey,
    /// Lower bound bin ID (inclusive)
    pub lower_bin_id: i32,
    /// Upper bound bin ID (inclusive)
    pub upper_bin_id: i32,
    /// Token X liquidity deposited per bin (index 0 = lower_bin_id, etc.)
    pub liquidity_x: [u64; MAX_BINS_PER_POSITION],
    /// Token Y liquidity deposited per bin (index 0 = lower_bin_id, etc.)
    pub liquidity_y: [u64; MAX_BINS_PER_POSITION],
    /// Per-bin fee growth X checkpoints (Q64.64). Fixes H-05: replaces global checkpoint.
    pub fee_checkpoint_x: [u128; MAX_BINS_PER_POSITION],
    /// Per-bin fee growth Y checkpoints (Q64.64). Fixes H-05: replaces global checkpoint.
    pub fee_checkpoint_y: [u128; MAX_BINS_PER_POSITION],
    /// Unclaimed fees owed in token X
    pub fees_owed_x: u64,
    /// Unclaimed fees owed in token Y
    pub fees_owed_y: u64,
    /// PDA bump seed
    pub bump: u8,
    /// Shift mode: 0=static (no shift), 1=right, 2=left, 3=both
    pub shift_mode: u8,
    /// Alignment padding to 8-byte boundary
    pub _padding: [u8; 6],
    /// Proportional shares per bin (for crank_shift share-based accounting)
    pub shares_per_bin: [u64; MAX_BINS_PER_POSITION],
    /// Original deposit distribution weights in basis points (sum = 10000 for active bins)
    pub distribution_weights: [u16; MAX_BINS_PER_POSITION],
    /// Center bin ID — anchor point for drift calculation in crank_shift
    pub center_bin_id: i32,
    /// Reserved padding for alignment
    pub _crank_padding: [u8; 4],
}
// Layout verification:
//   Offset    0: owner              (32 bytes) Pubkey
//   Offset   32: pool               (32 bytes) Pubkey
//   Offset   64: lower_bin_id       (4 bytes)  i32
//   Offset   68: upper_bin_id       (4 bytes)  i32
//   Offset   72: liquidity_x        (64 * 8 = 512 bytes)
//   Offset  584: liquidity_y        (64 * 8 = 512 bytes)
//   Offset 1096: fee_checkpoint_x   (64 * 16 = 1024 bytes)
//   Offset 2120: fee_checkpoint_y   (64 * 16 = 1024 bytes)
//   Offset 3144: fees_owed_x        (8 bytes)  u64
//   Offset 3152: fees_owed_y        (8 bytes)  u64
//   Offset 3160: bump               (1 byte)   u8
//   Offset 3161: shift_mode         (1 byte)   u8  (0=static, 1=right, 2=left, 3=both)
//   Offset 3162: _padding           (6 bytes)  -> brings to 3168 (8-aligned)
//   Offset 3168: shares_per_bin     (64 * 8 = 512 bytes)
//   Offset 3680: distribution_weights (64 * 2 = 128 bytes)
//   Offset 3808: center_bin_id      (4 bytes)  i32
//   Offset 3812: _crank_padding     (4 bytes)  -> brings to 3816 (8-aligned)
//   Total: 3816 bytes
