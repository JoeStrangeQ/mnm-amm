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
    /// Checkpoint: fee growth X at last update (Q64.64 fixed-point)
    pub fee_growth_inside_x: u128,
    /// Checkpoint: fee growth Y at last update (Q64.64 fixed-point)
    pub fee_growth_inside_y: u128,
    /// Unclaimed fees owed in token X
    pub fees_owed_x: u64,
    /// Unclaimed fees owed in token Y
    pub fees_owed_y: u64,
    /// PDA bump seed
    pub bump: u8,
    /// Alignment padding to 8-byte boundary
    pub _padding: [u8; 7],
    /// Reserved for future use
    pub _reserved: [u8; 64],
}
// Layout verification:
//   Offset   0: owner              (32 bytes) Pubkey
//   Offset  32: pool               (32 bytes) Pubkey
//   Offset  64: lower_bin_id       (4 bytes)  i32
//   Offset  68: upper_bin_id       (4 bytes)  i32
//   Offset  72: liquidity_shares   (64 * 8 = 512 bytes) [u64; 64] at 8-aligned offset
//   Offset 584: fee_growth_inside_x(16 bytes) u128 at 8-aligned offset
//   Offset 600: fee_growth_inside_y(16 bytes) u128 at 8-aligned offset
//   Offset 616: fees_owed_x        (8 bytes)  u64
//   Offset 624: fees_owed_y        (8 bytes)  u64
//   Offset 632: bump               (1 byte)   u8
//   Offset 633: _padding           (7 bytes)  -> brings to 640 (8-aligned)
//   Offset 640: _reserved          (64 bytes)
//   Total: 704 bytes
