#![allow(deprecated)]
use anchor_lang::prelude::*;

pub mod errors;
pub mod events;
pub mod instructions;
pub mod math;
pub mod state;
pub mod token_utils;

use instructions::*;

// Mainnet program ID — no feature flags, always mainnet
declare_id!("MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5");

/// Deploy authority public key — allowed to run schema migrations.
pub const DEPLOY_AUTHORITY: Pubkey =
    anchor_lang::solana_program::pubkey!("5NQ9HN6VeWTsrwa3EcXQAoX2ZjWgJ9RfRrjT15La5K36");

#[program]
#[allow(deprecated)]
pub mod mnm_amm {
    use super::*;

    /// Initialize a new liquidity pool with the specified parameters.
    pub fn initialize_pool(
        ctx: Context<InitializePool>,
        bin_step: u16,
        active_bin_id: i32,
        protocol_fee_bps: u16,
        lp_fee_bps: u16,
    ) -> Result<()> {
        instructions::initialize_pool::handler(
            ctx,
            bin_step,
            active_bin_id,
            protocol_fee_bps,
            lp_fee_bps,
        )
    }

    /// Initialize the tick map for a pool (called after initialize_pool).
    pub fn initialize_tick_map(ctx: Context<InitializeTickMap>) -> Result<()> {
        instructions::initialize_tick_map::handler(ctx)
    }

    /// Initialize token vaults for a pool (called after initialize_pool).
    pub fn initialize_vaults(ctx: Context<InitializeVaults>) -> Result<()> {
        instructions::initialize_vaults::handler(ctx)
    }

    /// Initialize a bin array for a pool (called before add_liquidity).
    pub fn initialize_bin_array(ctx: Context<InitializeBinArray>, index: i32) -> Result<()> {
        instructions::initialize_bin_array::handler(ctx, index)
    }

    /// Initialize a position for an LP (called before add_liquidity).
    pub fn initialize_position(ctx: Context<InitializePosition>, lower_bin_id: i32) -> Result<()> {
        instructions::initialize_position::handler(ctx, lower_bin_id)
    }

    /// Add concentrated liquidity to specified bins.
    pub fn add_liquidity(
        ctx: Context<AddLiquidity>,
        liquidity_params: Vec<LiquidityParam>,
    ) -> Result<()> {
        instructions::add_liquidity::handler(ctx, liquidity_params)
    }

    /// Execute a swap through the pool's bins.
    pub fn swap(
        ctx: Context<Swap>,
        amount_in: u64,
        min_amount_out: u64,
        swap_x_to_y: bool,
    ) -> Result<()> {
        instructions::swap::handler(ctx, amount_in, min_amount_out, swap_x_to_y)
    }

    /// Remove liquidity from a position.
    pub fn remove_liquidity(
        ctx: Context<RemoveLiquidity>,
        bin_ids: Vec<i32>,
        amounts: Vec<u64>,
    ) -> Result<()> {
        instructions::remove_liquidity::handler(ctx, bin_ids, amounts)
    }

    /// Claim accumulated trading fees from a position.
    pub fn claim_fees(ctx: Context<ClaimFees>) -> Result<()> {
        instructions::claim_fees::handler(ctx)
    }

    /// Move liquidity between bins (the dynamic shifting engine).
    pub fn move_liquidity(
        ctx: Context<MoveLiquidity>,
        source_bins: Vec<i32>,
        dest_bins: Vec<i32>,
        amounts: Vec<u64>,
    ) -> Result<()> {
        instructions::move_liquidity::handler(ctx, source_bins, dest_bins, amounts)
    }

    /// Pause the pool (authority only).
    pub fn pause_pool(ctx: Context<PausePool>) -> Result<()> {
        instructions::admin::pause_handler(ctx)
    }

    /// Unpause the pool (authority only).
    pub fn unpause_pool(ctx: Context<PausePool>) -> Result<()> {
        instructions::admin::unpause_handler(ctx)
    }

    /// Claim accumulated protocol fees (authority only).
    pub fn claim_protocol_fees(ctx: Context<ClaimProtocolFees>) -> Result<()> {
        instructions::admin::claim_protocol_fees_handler(ctx)
    }

    /// Close an empty position and reclaim rent (LP only).
    pub fn close_position(ctx: Context<ClosePosition>) -> Result<()> {
        instructions::close_position::handler(ctx)
    }

    /// Close an empty pool and reclaim rent (authority only).
    pub fn close_pool(ctx: Context<ClosePool>) -> Result<()> {
        instructions::close_pool::handler(ctx)
    }

    /// Set or change the shift mode for a position (0=static, 1=right, 2=left, 3=both).
    pub fn set_shift_mode(ctx: Context<SetShiftMode>, mode: u8) -> Result<()> {
        instructions::set_shift_mode::handler(ctx, mode)
    }

    /// Migrate a BinArray to the new layout with per-bin total_shares (authority only).
    pub fn migrate_bin_array(ctx: Context<MigrateBinArray>) -> Result<()> {
        instructions::migrate_bin_array::handler(ctx)
    }

    /// Reconcile pool liquidity totals by summing actual bin liquidity (authority only).
    pub fn reconcile_pool(ctx: Context<ReconcilePool>) -> Result<()> {
        instructions::reconcile_pool::handler(ctx)
    }

    /// Configure bin shifting parameters for a pool (authority only).
    pub fn configure_shift(
        ctx: Context<ConfigureShift>,
        shift_enabled: u8,
        shift_default_mode: u8,
        max_shift_bins: u8,
        shift_cooldown_slots: u64,
    ) -> Result<()> {
        instructions::admin::configure_shift_handler(
            ctx,
            shift_enabled,
            shift_default_mode,
            max_shift_bins,
            shift_cooldown_slots,
        )
    }

    /// Close an empty bin array and reclaim rent (pool authority or deploy authority).
    pub fn close_bin_array(ctx: Context<CloseBinArray>) -> Result<()> {
        instructions::close_bin_array::handler(ctx)
    }

    /// Close a tick map and reclaim rent (pool authority or deploy authority).
    pub fn close_tick_map(ctx: Context<CloseTickMap>) -> Result<()> {
        instructions::close_tick_map::handler(ctx)
    }

    /// Close both vault token accounts and reclaim rent (pool must still exist).
    pub fn close_vaults(ctx: Context<CloseVaults>) -> Result<()> {
        instructions::close_vaults::handler(ctx)
    }

    /// Migrate a v1 position to v2 layout (adds shares, weights, center_bin_id).
    pub fn migrate_position_v2(ctx: Context<MigratePositionV2>) -> Result<()> {
        instructions::migrate_position_v2::handler(ctx)
    }

    /// Distribution-preserving crank shift. Permissionless — anyone can call.
    /// Removes liquidity from current bins and re-deposits at shifted bins
    /// using stored distribution_weights, preserving the original deposit shape.
    pub fn crank_shift(ctx: Context<CrankShift>) -> Result<()> {
        instructions::crank_shift::handler(ctx)
    }
}
