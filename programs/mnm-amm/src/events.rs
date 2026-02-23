use anchor_lang::prelude::*;

#[event]
pub struct PoolCreated {
    pub pool: Pubkey,
    pub authority: Pubkey,
    pub token_mint_x: Pubkey,
    pub token_mint_y: Pubkey,
    pub bin_step: u16,
    pub active_bin_id: i32,
}

#[event]
pub struct LiquidityAdded {
    pub pool: Pubkey,
    pub position: Pubkey,
    pub owner: Pubkey,
    pub total_x: u64,
    pub total_y: u64,
    pub bin_count: u8,
}

#[event]
pub struct LiquidityRemoved {
    pub pool: Pubkey,
    pub position: Pubkey,
    pub owner: Pubkey,
    pub total_x: u64,
    pub total_y: u64,
    pub bin_count: u8,
}

#[event]
pub struct SwapExecuted {
    pub pool: Pubkey,
    pub user: Pubkey,
    pub amount_in: u64,
    pub amount_out: u64,
    pub fee: u64,
    pub swap_x_to_y: bool,
    pub active_bin_id: i32,
}

#[event]
pub struct LiquidityMoved {
    pub pool: Pubkey,
    pub position: Pubkey,
    pub owner: Pubkey,
    pub move_count: u8,
}

#[event]
pub struct FeesClaimed {
    pub pool: Pubkey,
    pub position: Pubkey,
    pub owner: Pubkey,
    pub fees_x: u64,
    pub fees_y: u64,
}

#[event]
pub struct ProtocolFeesClaimed {
    pub pool: Pubkey,
    pub authority: Pubkey,
    pub fees_x: u64,
    pub fees_y: u64,
}

#[event]
pub struct PositionClosed {
    pub pool: Pubkey,
    pub position: Pubkey,
    pub owner: Pubkey,
}

#[event]
pub struct PoolPausedEvent {
    pub pool: Pubkey,
    pub authority: Pubkey,
    pub paused: bool,
}

#[event]
pub struct PoolClosed {
    pub pool: Pubkey,
    pub authority: Pubkey,
}

#[event]
pub struct ShiftConfigured {
    pub pool: Pubkey,
    pub authority: Pubkey,
    pub shift_enabled: u8,
    pub shift_default_mode: u8,
    pub max_shift_bins: u8,
    pub shift_cooldown_slots: u64,
}

#[event]
pub struct PoolReconciled {
    pub pool: Pubkey,
    pub authority: Pubkey,
    pub old_total_liquidity_x: u64,
    pub old_total_liquidity_y: u64,
    pub new_total_liquidity_x: u64,
    pub new_total_liquidity_y: u64,
}
