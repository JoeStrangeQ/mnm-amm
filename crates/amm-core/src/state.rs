//! On-chain account layout types.
//!
//! Mirror the Anchor zero_copy structs exactly, using unsafe Pod/Zeroable
//! impls to handle large arrays and padding.

/// Anchor discriminator size.
pub const DISC: usize = 8;

/// Bins per BinArray.
pub const BINS_PER_ARRAY: usize = 64;

/// Maximum bin crossings per swap.
pub const MAX_BIN_CROSSINGS: u8 = 4;

/// MnM program ID bytes (MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5).
/// NOTE: This is the MAINNET program ID. For devnet, use AZT6LbAaaGMZsr7WXVGey5NuNskZzqjuzp66S5fFfdMo.
pub const PROGRAM_ID: [u8; 32] = [
    0x05, 0x52, 0xe5, 0x69, 0x7e, 0x06, 0x90, 0x97, 0x8a, 0x68, 0xfc, 0xb5, 0x45, 0xd6, 0x2a, 0x5b,
    0x8e, 0xfd, 0x38, 0x9f, 0xa1, 0x80, 0x24, 0x79, 0x1b, 0xfe, 0xf9, 0x3d, 0x15, 0x4c, 0x41, 0xd2,
];

/// PoolState — 376 bytes (after 8-byte disc).
#[derive(Clone, Copy)]
#[repr(C)]
pub struct PoolState {
    pub authority: [u8; 32],
    pub token_mint_x: [u8; 32],
    pub token_mint_y: [u8; 32],
    pub token_vault_x: [u8; 32],
    pub token_vault_y: [u8; 32],
    pub active_bin_id: i32,
    pub bin_step: u16,
    pub protocol_fee_bps: u16,
    pub lp_fee_bps: u16,
    pub _padding1: [u8; 6],
    pub total_liquidity_x: u64,
    pub total_liquidity_y: u64,
    pub fee_growth_global_x: u128,
    pub fee_growth_global_y: u128,
    pub protocol_fees_x: u64,
    pub protocol_fees_y: u64,
    pub is_paused: u8,
    pub bump: u8,
    pub _padding2: [u8; 6],
    pub shift_enabled: u8,
    pub shift_default_mode: u8,
    pub max_shift_bins: u8,
    pub _shift_padding: [u8; 5],
    pub shift_cooldown_slots: u64,
    pub last_shift_slot: u64,
    pub token_program_x: [u8; 32],
    pub token_program_y: [u8; 32],
    pub _reserved: [u8; 40],
}

// Safety: PoolState is repr(C), all fields are plain data, no padding gaps.
unsafe impl bytemuck::Pod for PoolState {}
unsafe impl bytemuck::Zeroable for PoolState {}

/// Single bin — 64 bytes.
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
#[repr(C)]
pub struct Bin {
    pub liquidity_x: u64,
    pub liquidity_y: u64,
    pub fee_growth_x: u128,
    pub fee_growth_y: u128,
    pub shift_liquidity_x: u64,
    pub shift_liquidity_y: u64,
}

/// BinArray — 4200 bytes (after 8-byte disc).
#[derive(Clone, Copy)]
#[repr(C)]
pub struct BinArray {
    pub pool: [u8; 32],
    pub index: i32,
    pub bump: u8,
    pub _padding: [u8; 3],
    pub bins: [Bin; BINS_PER_ARRAY],
    pub active_bins: u64,
    pub _reserved: [u8; 56],
}

// Safety: BinArray is repr(C), all fields are plain data.
unsafe impl bytemuck::Pod for BinArray {}
unsafe impl bytemuck::Zeroable for BinArray {}

/// Deserialize a zero_copy account (skip 8-byte Anchor disc).
///
/// Copies data into a zeroed `T` to guarantee alignment. This avoids
/// bytemuck `from_bytes` alignment panics when account data arrives from
/// RPC with arbitrary pointer alignment.
pub fn deserialize<T: bytemuck::Pod>(data: &[u8]) -> Option<T> {
    let size = core::mem::size_of::<T>();
    if data.len() < DISC {
        return None;
    }
    let available = data.len() - DISC;
    let copy_len = available.min(size);
    // Start with a zeroed T (guaranteed correct alignment), then
    // memcpy the raw bytes into it. Safe because T: Pod.
    let mut val = T::zeroed();
    let dst = bytemuck::bytes_of_mut(&mut val);
    dst[..copy_len].copy_from_slice(&data[DISC..DISC + copy_len]);
    Some(val)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pool_state_size() {
        // 376 content + 8 trailing padding for u128 alignment = 384
        assert_eq!(core::mem::size_of::<PoolState>(), 384);
    }

    #[test]
    fn bin_size() {
        assert_eq!(core::mem::size_of::<Bin>(), 64);
    }

    #[test]
    fn bin_array_size() {
        // 4200 content + 8 trailing padding for u128 alignment = 4208
        assert_eq!(core::mem::size_of::<BinArray>(), 4208);
    }

    /// Reproduce the exact Titan/Jupiter bug: deserialize from a deliberately
    /// misaligned slice. Before the fix, this panicked with
    /// `TargetAlignmentGreaterAndInputNotAligned`.
    #[test]
    fn pool_state_deserialize_unaligned() {
        // Create a buffer that is intentionally misaligned for u128 (16-byte).
        // Allocate extra byte + offset by 1 so the data pointer is odd-aligned.
        let size = DISC + core::mem::size_of::<PoolState>();
        let mut buf = vec![0u8; size + 1];
        // Shift by 1 byte to guarantee misalignment
        let unaligned = &mut buf[1..1 + size];

        // Write a fake Anchor discriminator
        unaligned[..8].copy_from_slice(&[1, 2, 3, 4, 5, 6, 7, 8]);
        // Write a recognizable active_bin_id at the correct offset
        // (5 pubkeys × 32 = 160 bytes after disc)
        let bin_id_offset = DISC + 160;
        unaligned[bin_id_offset..bin_id_offset + 4].copy_from_slice(&42i32.to_le_bytes());

        // This must NOT panic
        let pool: PoolState = deserialize(unaligned).expect("deserialize should succeed");
        assert_eq!(pool.active_bin_id, 42);
    }

    #[test]
    fn bin_array_deserialize_unaligned() {
        let size = DISC + core::mem::size_of::<BinArray>();
        let mut buf = vec![0u8; size + 1];
        let unaligned = &mut buf[1..1 + size];
        unaligned[..8].copy_from_slice(&[1, 2, 3, 4, 5, 6, 7, 8]);

        // Write index field (at offset DISC + 32 = 40)
        let index_offset = DISC + 32;
        unaligned[index_offset..index_offset + 4].copy_from_slice(&(-7i32).to_le_bytes());

        let arr: BinArray = deserialize(unaligned).expect("deserialize should succeed");
        assert_eq!(arr.index, -7);
    }

    /// Simulate RPC getAccountInfo returning data shorter than struct size
    /// (e.g., account created before new fields were added).
    #[test]
    fn pool_state_deserialize_short_data() {
        // Only provide 200 bytes of content (less than 384-byte PoolState)
        let mut buf = vec![0u8; DISC + 200 + 1];
        let unaligned = &mut buf[1..1 + DISC + 200];
        unaligned[..8].copy_from_slice(&[0xAA; 8]);

        let pool: PoolState = deserialize(unaligned).expect("short data should zero-fill");
        // Fields beyond byte 200 should be zero
        assert_eq!(pool.shift_enabled, 0);
    }
}
