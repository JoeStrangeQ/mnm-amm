use anchor_lang::prelude::*;

/// A single bin storing liquidity and fee accumulators.
/// Each bin represents a discrete price point in the AMM.
#[derive(Clone, Copy, Default, AnchorSerialize, AnchorDeserialize)]
#[repr(C)]
#[derive(bytemuck::Pod, bytemuck::Zeroable)]
pub struct Bin {
    /// Token X liquidity deposited in this bin
    pub liquidity_x: u64,
    /// Token Y liquidity deposited in this bin
    pub liquidity_y: u64,
    /// Fee growth per unit liquidity for token X (Q64.64 fixed-point)
    pub fee_growth_x: u128,
    /// Fee growth per unit liquidity for token Y (Q64.64 fixed-point)
    pub fee_growth_y: u128,
    /// Token X liquidity that shifts with price (subset of liquidity_x)
    pub shift_liquidity_x: u64,
    /// Token Y liquidity that shifts with price (subset of liquidity_y)
    pub shift_liquidity_y: u64,
    /// Total LP shares outstanding in this bin (for multi-LP support)
    pub total_shares: u64,
    /// Padding to satisfy 16-byte alignment (u128 requires struct size % 16 == 0)
    pub _bin_reserved: u64,
}
// Bin size: 8 + 8 + 16 + 16 + 8 + 8 + 8 + 8 = 80 bytes
// Alignment: u64 at 0, u64 at 8, u128 at 16 (16-aligned), u128 at 32 (16-aligned),
//            u64 at 48, u64 at 56, u64 at 64, u64 at 72 -- correct (80 % 16 == 0)

/// Number of bins stored in each BinArray account.
/// Must be ≤ 64 for bytemuck Pod/Zeroable compatibility on [Bin; N].
pub const BINS_PER_ARRAY: usize = 64;

/// BinArray stores a contiguous range of 64 bins.
///
/// PDA seeds: [b"bin_array", pool.key(), &index.to_le_bytes()]
///
/// A bin at global `bin_id` maps to:
///   array_index = bin_id.div_euclid(BINS_PER_ARRAY as i32)
///   inner_index = bin_id.rem_euclid(BINS_PER_ARRAY as i32) as usize
#[account(zero_copy(unsafe))]
#[repr(C)]
pub struct BinArray {
    /// The pool this bin array belongs to
    pub pool: Pubkey,
    /// Array index (bin_id.div_euclid(64))
    pub index: i32,
    /// PDA bump seed
    pub bump: u8,
    /// Alignment padding to 8-byte boundary
    pub _padding: [u8; 3],
    /// The 64 bins in this array (5120 bytes)
    pub bins: [Bin; BINS_PER_ARRAY],
    /// Bitmap of active bins in this array (1 bit per bin, bit i = bins[i]).
    /// Fixes H-03: replaces TickMap's aliased rem_euclid(896) with 1:1 mapping.
    pub active_bins: u64,
    /// Reserved for future use
    pub _reserved: [u8; 56],
}
// Layout verification:
//   Offset    0: pool        (32 bytes) Pubkey
//   Offset   32: index       (4 bytes)  i32
//   Offset   36: bump        (1 byte)   u8
//   Offset   37: _padding    (3 bytes)  -> brings to 40 (8-aligned)
//   Offset   40: bins        (64 * 80 = 5120 bytes)
//   Offset 5160: active_bins (8 bytes)  u64
//   Offset 5168: _reserved   (56 bytes)
//   Total: 5224 bytes
