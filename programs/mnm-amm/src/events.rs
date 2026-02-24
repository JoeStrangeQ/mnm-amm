use anchor_lang::prelude::*;

/// Emitted when a new liquidity pool is created.
#[event]
pub struct PoolCreated {
    /// The pool account address.
    pub pool: Pubkey,
    /// The pool creator/admin authority.
    pub authority: Pubkey,
    /// Mint address of token X.
    pub token_mint_x: Pubkey,
    /// Mint address of token Y.
    pub token_mint_y: Pubkey,
    /// Basis points between bin prices (e.g. 10 = 0.10%).
    pub bin_step: u16,
    /// The initial active bin ID (determines starting price).
    pub active_bin_id: i32,
}

/// Emitted when liquidity is added to a position.
#[event]
pub struct LiquidityAdded {
    /// The pool receiving liquidity.
    pub pool: Pubkey,
    /// The position that received liquidity.
    pub position: Pubkey,
    /// The LP owner who deposited.
    pub owner: Pubkey,
    /// Total token X deposited across all bins.
    pub total_x: u64,
    /// Total token Y deposited across all bins.
    pub total_y: u64,
    /// Number of bins that received liquidity.
    pub bin_count: u8,
}

/// Emitted when liquidity is removed from a position.
#[event]
pub struct LiquidityRemoved {
    /// The pool from which liquidity was removed.
    pub pool: Pubkey,
    /// The position that had liquidity removed.
    pub position: Pubkey,
    /// The LP owner who withdrew.
    pub owner: Pubkey,
    /// Total token X withdrawn across all bins.
    pub total_x: u64,
    /// Total token Y withdrawn across all bins.
    pub total_y: u64,
    /// Number of bins from which liquidity was removed.
    pub bin_count: u8,
}

/// Emitted when a swap is executed through the pool.
#[event]
pub struct SwapExecuted {
    /// The pool where the swap occurred.
    pub pool: Pubkey,
    /// The user who initiated the swap.
    pub user: Pubkey,
    /// Amount of input token sent by the user.
    pub amount_in: u64,
    /// Amount of output token received by the user.
    pub amount_out: u64,
    /// Total fee charged (LP fee + protocol fee).
    pub fee: u64,
    /// True if swapping token X for token Y, false otherwise.
    pub swap_x_to_y: bool,
    /// The active bin ID after the swap completed.
    pub active_bin_id: i32,
}

/// Emitted when liquidity is moved between bins within a position.
#[event]
pub struct LiquidityMoved {
    /// The pool where liquidity was moved.
    pub pool: Pubkey,
    /// The position whose liquidity was moved.
    pub position: Pubkey,
    /// The position owner who initiated the move.
    pub owner: Pubkey,
    /// Number of bin-to-bin moves performed.
    pub move_count: u8,
}

/// Emitted when an LP claims accumulated trading fees.
#[event]
pub struct FeesClaimed {
    /// The pool from which fees were claimed.
    pub pool: Pubkey,
    /// The position that earned the fees.
    pub position: Pubkey,
    /// The LP owner receiving the fees.
    pub owner: Pubkey,
    /// Amount of token X fees claimed.
    pub fees_x: u64,
    /// Amount of token Y fees claimed.
    pub fees_y: u64,
}

/// Emitted when the pool authority claims accumulated protocol fees.
#[event]
pub struct ProtocolFeesClaimed {
    /// The pool from which protocol fees were claimed.
    pub pool: Pubkey,
    /// The authority who claimed the fees.
    pub authority: Pubkey,
    /// Amount of token X protocol fees claimed.
    pub fees_x: u64,
    /// Amount of token Y protocol fees claimed.
    pub fees_y: u64,
}

/// Emitted when an empty position is closed and rent reclaimed.
#[event]
pub struct PositionClosed {
    /// The pool the position belonged to.
    pub pool: Pubkey,
    /// The position account that was closed.
    pub position: Pubkey,
    /// The owner who received the reclaimed rent.
    pub owner: Pubkey,
}

/// Emitted when a pool is paused or unpaused by the authority.
#[event]
pub struct PoolPausedEvent {
    /// The pool that was paused/unpaused.
    pub pool: Pubkey,
    /// The authority who toggled the pause state.
    pub authority: Pubkey,
    /// True if pool is now paused, false if unpaused.
    pub paused: bool,
}

/// Emitted when an empty pool is closed and rent reclaimed.
#[event]
pub struct PoolClosed {
    /// The pool account that was closed.
    pub pool: Pubkey,
    /// The authority who closed the pool and received rent.
    pub authority: Pubkey,
}

/// Emitted when bin shifting parameters are configured for a pool.
#[event]
pub struct ShiftConfigured {
    /// The pool whose shift config was updated.
    pub pool: Pubkey,
    /// The authority who configured the shift.
    pub authority: Pubkey,
    /// Whether shifting is enabled (0=disabled, 1=enabled).
    pub shift_enabled: u8,
    /// Default shift mode for new positions (0=static, 1=right, 2=left, 3=both).
    pub shift_default_mode: u8,
    /// Maximum bins shifted per bin crossing during swap.
    pub max_shift_bins: u8,
    /// Minimum slots between shift operations (0=no cooldown).
    pub shift_cooldown_slots: u64,
    /// Reward per crank_shift in token Y lamports.
    pub crank_reward_y: u64,
}

/// Emitted when pool liquidity totals are reconciled from actual bin data.
#[event]
pub struct PoolReconciled {
    /// The pool that was reconciled.
    pub pool: Pubkey,
    /// The authority who triggered reconciliation.
    pub authority: Pubkey,
    /// Previous total token X liquidity before reconciliation.
    pub old_total_liquidity_x: u64,
    /// Previous total token Y liquidity before reconciliation.
    pub old_total_liquidity_y: u64,
    /// New total token X liquidity after reconciliation.
    pub new_total_liquidity_x: u64,
    /// New total token Y liquidity after reconciliation.
    pub new_total_liquidity_y: u64,
}
