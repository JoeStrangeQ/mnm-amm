use anchor_lang::prelude::*;

/// Number of u64 words in the tick bitmap.
/// 14 * 64 = 896 bits, covering bin IDs in range [0, 895] relative to the map.
pub const TICK_MAP_SIZE: usize = 14;

/// TickMap provides O(1) lookup of active bins using a bitmap.
///
/// Each bit represents one bin. Use leading_zeros/trailing_zeros for
/// efficient next-active-bin traversal during swaps.
///
/// PDA seeds: [b"tick_map", pool.key()]
#[account(zero_copy(unsafe))]
#[repr(C)]
pub struct TickMap {
    /// The pool this tick map belongs to
    pub pool: Pubkey,
    /// Bitmap for active bin tracking (896 bits)
    pub bitmap: [u64; TICK_MAP_SIZE],
    /// PDA bump seed
    pub bump: u8,
    /// Alignment padding to 8-byte boundary
    pub _padding: [u8; 7],
    /// Reserved for future use
    pub _reserved: [u8; 64],
}
// Layout verification:
//   Offset   0: pool       (32 bytes) Pubkey
//   Offset  32: bitmap     (14 * 8 = 112 bytes) [u64; 14] at 8-aligned offset
//   Offset 144: bump       (1 byte)   u8
//   Offset 145: _padding   (7 bytes)  -> brings to 152 (8-aligned)
//   Offset 152: _reserved  (64 bytes)
//   Total: 216 bytes
