use anchor_lang::prelude::*;

use crate::events::PoolReconciled;
use crate::state::{BinArray, PoolState, BINS_PER_ARRAY};

/// Accounts required to reconcile pool liquidity totals (authority only).
#[derive(Accounts)]
pub struct ReconcilePool<'info> {
    /// The pool whose liquidity totals will be recalculated.
    #[account(mut)]
    pub pool: AccountLoader<'info, PoolState>,

    /// The bin array to sum liquidity from and repair bitmap.
    #[account(
        mut,
        constraint = bin_array.load()?.pool == pool.key(),
    )]
    pub bin_array: AccountLoader<'info, BinArray>,

    /// The pool authority OR the program deploy authority can trigger reconciliation.
    #[account(
        constraint = authority.key() == pool.load()?.authority 
            || authority.key() == crate::DEPLOY_AUTHORITY
    )]
    pub authority: Signer<'info>,
}

/// Reconcile pool liquidity totals and repair active_bins bitmap (authority only).
pub fn handler(ctx: Context<ReconcilePool>) -> Result<()> {
    let mut bin_array = ctx.accounts.bin_array.load_mut()?;

    let mut sum_x: u64 = 0;
    let mut sum_y: u64 = 0;
    let mut correct_bitmap: u64 = 0;

    for i in 0..BINS_PER_ARRAY {
        sum_x = sum_x.saturating_add(bin_array.bins[i].liquidity_x);
        sum_y = sum_y.saturating_add(bin_array.bins[i].liquidity_y);
        if bin_array.bins[i].liquidity_x > 0 || bin_array.bins[i].liquidity_y > 0 {
            correct_bitmap |= 1u64 << i;
        }
    }

    // Repair bitmap
    msg!("Reconcile: sum_x={}, sum_y={}, bitmap=0x{:x}, old=0x{:x}", sum_x, sum_y, correct_bitmap, bin_array.active_bins);
    bin_array.active_bins = correct_bitmap;
    drop(bin_array);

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
