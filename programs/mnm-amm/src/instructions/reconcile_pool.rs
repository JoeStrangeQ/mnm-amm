use anchor_lang::prelude::*;

use crate::events::PoolReconciled;
use crate::state::{BinArray, PoolState, BINS_PER_ARRAY};

/// Accounts required to reconcile pool liquidity totals (authority only).
#[derive(Accounts)]
pub struct ReconcilePool<'info> {
    /// The pool whose liquidity totals will be recalculated.
    #[account(mut)]
    pub pool: AccountLoader<'info, PoolState>,

    /// The bin array to sum liquidity from.
    #[account(
        constraint = bin_array.load()?.pool == pool.key(),
    )]
    pub bin_array: AccountLoader<'info, BinArray>,

    /// The pool authority triggering reconciliation.
    #[account(constraint = authority.key() == pool.load()?.authority)]
    pub authority: Signer<'info>,
}

/// Reconcile pool liquidity totals by summing actual bin liquidity (authority only).
pub fn handler(ctx: Context<ReconcilePool>) -> Result<()> {
    let bin_array = ctx.accounts.bin_array.load()?;

    let mut sum_x: u64 = 0;
    let mut sum_y: u64 = 0;

    for i in 0..BINS_PER_ARRAY {
        sum_x = sum_x.saturating_add(bin_array.bins[i].liquidity_x);
        sum_y = sum_y.saturating_add(bin_array.bins[i].liquidity_y);
    }

    let mut pool = ctx.accounts.pool.load_mut()?;
    let old_x = pool.total_liquidity_x;
    let old_y = pool.total_liquidity_y;

    pool.total_liquidity_x = sum_x;
    pool.total_liquidity_y = sum_y;
    drop(pool);

    emit!(PoolReconciled {
        pool: ctx.accounts.pool.key(),
        authority: ctx.accounts.authority.key(),
        old_total_liquidity_x: old_x,
        old_total_liquidity_y: old_y,
        new_total_liquidity_x: sum_x,
        new_total_liquidity_y: sum_y,
    });

    Ok(())
}
