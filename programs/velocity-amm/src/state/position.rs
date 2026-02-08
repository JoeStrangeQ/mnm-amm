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
    /// Share of liquidity in each bin (index 0 = lower_bin_id, etc.)
    pub liquidity_shares: [u64; MAX_BINS_PER_POSITION],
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
}
// Layout verification:
//   Offset    0: owner              (32 bytes) Pubkey
//   Offset   32: pool               (32 bytes) Pubkey
//   Offset   64: lower_bin_id       (4 bytes)  i32
//   Offset   68: upper_bin_id       (4 bytes)  i32
//   Offset   72: liquidity_shares   (64 * 8 = 512 bytes)
//   Offset  584: fee_checkpoint_x   (64 * 16 = 1024 bytes)
//   Offset 1608: fee_checkpoint_y   (64 * 16 = 1024 bytes)
//   Offset 2632: fees_owed_x        (8 bytes)  u64
//   Offset 2640: fees_owed_y        (8 bytes)  u64
//   Offset 2648: bump               (1 byte)   u8
//   Offset 2649: shift_mode         (1 byte)   u8  (0=static, 1=right, 2=left, 3=both)
//   Offset 2650: _padding           (6 bytes)  -> brings to 2656 (8-aligned)
//   Total: 2656 bytes (unchanged)
