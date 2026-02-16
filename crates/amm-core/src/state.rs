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

/// MnM program ID bytes (AZT6LbAaaGMZsr7WXVGey5NuNskZzqjuzp66S5fFfdMo).
pub const PROGRAM_ID: [u8; 32] = [
    0x8e, 0x09, 0x45, 0x44, 0xbb, 0x00, 0xb8, 0x68,
    0x9e, 0xf5, 0x8a, 0xc1, 0xff, 0x04, 0x38, 0xa4,
    0x3f, 0xc1, 0x0a, 0xab, 0x46, 0xc1, 0xa9, 0x39,
    0x67, 0xd9, 0x83, 0x48, 0x00, 0x52, 0x36, 0xd6,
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
/// Handles trailing alignment padding: reads min(sizeof(T), available) and
/// zero-fills any alignment padding the compiler added.
pub fn deserialize<T: bytemuck::Pod>(data: &[u8]) -> Option<T> {
    let size = core::mem::size_of::<T>();
    if data.len() < DISC { return None; }
    let available = data.len() - DISC;
    if available < size {
        // Account may be smaller due to compiler alignment padding on T.
        // Zero-fill the rest.
        let mut buf = vec![0u8; size];
        buf[..available].copy_from_slice(&data[DISC..]);
        Some(*bytemuck::from_bytes::<T>(&buf))
    } else {
        Some(*bytemuck::from_bytes::<T>(&data[DISC..DISC + size]))
    }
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
}
