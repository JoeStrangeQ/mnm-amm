use anchor_lang::prelude::*;

#[account(zero_copy(unsafe))]
#[repr(C)]
pub struct PoolState {
    /// Pool creator/admin
    pub authority: Pubkey,
    /// Token X mint
    pub token_mint_x: Pubkey,
    /// Token Y mint
    pub token_mint_y: Pubkey,
    /// Token X vault
    pub token_vault_x: Pubkey,
    /// Token Y vault
    pub token_vault_y: Pubkey,
    /// Current active bin (determines price)
    pub active_bin_id: i32,
    /// Basis points between bin prices (e.g. 10 = 0.10%)
    pub bin_step: u16,
    /// Protocol fee in basis points
    pub protocol_fee_bps: u16,
    /// LP fee in basis points
    pub lp_fee_bps: u16,
    /// Alignment padding (i32 + 3*u16 = 10 bytes, need 6 to reach 8-byte boundary)
    pub _padding1: [u8; 6],
    /// Total X liquidity across all bins
    pub total_liquidity_x: u64,
    /// Total Y liquidity across all bins
    pub total_liquidity_y: u64,
    /// Global fee accumulator for token X (Q64.64 fixed-point per unit liquidity)
    pub fee_growth_global_x: u128,
    /// Global fee accumulator for token Y (Q64.64 fixed-point per unit liquidity)
    pub fee_growth_global_y: u128,
    /// Accumulated protocol fees for token X
    pub protocol_fees_x: u64,
    /// Accumulated protocol fees for token Y
    pub protocol_fees_y: u64,
    /// Emergency pause flag (0 = active, 1 = paused)
    pub is_paused: u8,
    /// PDA bump seed
    pub bump: u8,
    /// Alignment padding to 8-byte boundary
    pub _padding2: [u8; 6],
    /// Whether on-chain bin shifting is enabled for this pool (0=disabled, 1=enabled)
    pub shift_enabled: u8,
    /// Default shift mode for new positions (0=static, 1=right, 2=left, 3=both)
    pub shift_default_mode: u8,
    /// Maximum number of bins shifted per bin crossing during swap (default: 4)
    pub max_shift_bins: u8,
    /// Padding for shift config alignment
    pub _shift_padding: [u8; 5],
    /// Minimum slots between shift operations (0=no cooldown)
    pub shift_cooldown_slots: u64,
    /// Slot of the last shift operation (0=never shifted)
    pub last_shift_slot: u64,
    /// Token program for mint X (Token or Token-2022)
    pub token_program_x: Pubkey,
    /// Token program for mint Y (Token or Token-2022)
    pub token_program_y: Pubkey,
    /// Reward per crank_shift call in token Y lamports (paid from position's fees_owed_y).
    /// Set via configure_shift. 0 = no reward.
    pub crank_reward_y: u64,
    /// Reserved for future use
    pub _reserved: [u8; 32],
}
// Layout verification (repr(C), all fields 8-byte aligned):
//   Offset   0: authority        (32 bytes)  -> Pubkey align=1
//   Offset  32: token_mint_x     (32 bytes)
//   Offset  64: token_mint_y     (32 bytes)
//   Offset  96: token_vault_x    (32 bytes)
//   Offset 128: token_vault_y    (32 bytes)
//   Offset 160: active_bin_id    (4 bytes)   i32
//   Offset 164: bin_step         (2 bytes)   u16
//   Offset 166: protocol_fee_bps (2 bytes)   u16
//   Offset 168: lp_fee_bps       (2 bytes)   u16
//   Offset 170: _padding1        (6 bytes)   -> brings to 176 (8-aligned)
//   Offset 176: total_liquidity_x(8 bytes)   u64
//   Offset 184: total_liquidity_y(8 bytes)   u64
//   Offset 192: fee_growth_global_x (16 bytes) u128 at 16-aligned offset
//   Offset 208: fee_growth_global_y (16 bytes) u128 at 16-aligned offset
//   Offset 224: protocol_fees_x  (8 bytes)   u64
//   Offset 232: protocol_fees_y  (8 bytes)   u64
//   Offset 240: is_paused        (1 byte)    u8
//   Offset 241: bump             (1 byte)    u8
//   Offset 242: _padding2        (6 bytes)   -> brings to 248 (8-aligned)
//   Offset 248: shift_enabled    (1 byte)    u8
//   Offset 249: shift_default_mode (1 byte)  u8
//   Offset 250: max_shift_bins   (1 byte)    u8
//   Offset 251: _shift_padding   (5 bytes)   -> brings to 256 (8-aligned)
//   Offset 256: shift_cooldown_slots (8 bytes) u64
//   Offset 264: last_shift_slot  (8 bytes)   u64
//   Offset 272: token_program_x  (32 bytes)  Pubkey
//   Offset 304: token_program_y  (32 bytes)  Pubkey
//   Offset 336: crank_reward_y   (8 bytes)   u64
//   Offset 344: _reserved        (32 bytes)
//   Total: 376 bytes (unchanged)
