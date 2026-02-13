use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::errors::MnmError;
use crate::events::LiquidityRemoved;
use crate::math::{bitmap, fee_math};
use crate::state::{BinArray, BINS_PER_ARRAY, PoolState, Position, TickMap, MAX_BINS_PER_POSITION};

#[derive(Accounts)]
pub struct RemoveLiquidity<'info> {
    #[account(mut)]
    pub pool: AccountLoader<'info, PoolState>,

    #[account(
        mut,
        has_one = pool,
    )]
    pub tick_map: AccountLoader<'info, TickMap>,

    #[account(mut)]
    pub bin_array: AccountLoader<'info, BinArray>,

    #[account(
        mut,
        has_one = pool,
        has_one = owner,
    )]
    pub position: AccountLoader<'info, Position>,

    #[account(
        mut,
        constraint = token_vault_x.key() == pool.load()?.token_vault_x,
    )]
    pub token_vault_x: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = token_vault_y.key() == pool.load()?.token_vault_y,
    )]
    pub token_vault_y: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = user_token_x.owner == owner.key() @ MnmError::Unauthorized,
    )]
    pub user_token_x: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = user_token_y.owner == owner.key() @ MnmError::Unauthorized,
    )]
    pub user_token_y: Box<Account<'info, TokenAccount>>,

    pub owner: Signer<'info>,
    pub token_program: Program<'info, Token>,
}

pub fn handler(
    ctx: Context<RemoveLiquidity>,
    bin_ids: Vec<i32>,
    amounts: Vec<u64>,
) -> Result<()> {
    require!(bin_ids.len() == amounts.len(), MnmError::MismatchedBinCounts);
    require!(bin_ids.len() <= 10, MnmError::MaxBinsExceeded);
    require!(!bin_ids.is_empty(), MnmError::EmptyPosition);

    let pool_key = ctx.accounts.pool.key();
    let mut pool = ctx.accounts.pool.load_mut()?;
    require!(pool.is_paused == 0, MnmError::PoolPaused);

    let mut tick_map = ctx.accounts.tick_map.load_mut()?;
    let mut bin_array = ctx.accounts.bin_array.load_mut()?;
    require!(bin_array.pool == pool_key, MnmError::InvalidBinArrayIndex);

    let mut position = ctx.accounts.position.load_mut()?;

    let mut total_x: u64 = 0;
    let mut total_y: u64 = 0;

    let array_index = bin_array.index;

    for i in 0..bin_ids.len() {
        let bin_id = bin_ids[i];
        let share_amount = amounts[i];

        let expected_array_index = bin_id.div_euclid(BINS_PER_ARRAY as i32);
        require!(expected_array_index == array_index, MnmError::InvalidBinArrayIndex);

        let inner_index = bin_id.rem_euclid(BINS_PER_ARRAY as i32) as usize;

        // Update position shares — require sufficient shares
        let pos_index = (bin_id - position.lower_bin_id) as usize;
        require!(pos_index < MAX_BINS_PER_POSITION, MnmError::BinIndexOutOfRange);
        require!(
            position.liquidity_shares[pos_index] >= share_amount,
            MnmError::InsufficientLiquidity
        );

        // H-05: Settle pending per-bin fees before modifying shares
        let fees_x = fee_math::compute_fees_owed(
            bin_array.bins[inner_index].fee_growth_x,
            position.fee_checkpoint_x[pos_index],
            position.liquidity_shares[pos_index],
        );
        let fees_y = fee_math::compute_fees_owed(
            bin_array.bins[inner_index].fee_growth_y,
            position.fee_checkpoint_y[pos_index],
            position.liquidity_shares[pos_index],
        );
        position.fees_owed_x = position.fees_owed_x.saturating_add(fees_x);
        position.fees_owed_y = position.fees_owed_y.saturating_add(fees_y);

        let bin = &mut bin_array.bins[inner_index];

        let total_bin_liquidity = bin.liquidity_x.saturating_add(bin.liquidity_y);
        require!(total_bin_liquidity > 0, MnmError::InsufficientLiquidity);

        // Compute proportional withdrawal based on share_amount vs total bin liquidity
        let withdraw_x = if total_bin_liquidity > 0 {
            ((bin.liquidity_x as u128 * share_amount as u128) / total_bin_liquidity as u128) as u64
        } else {
            0
        };
        let withdraw_y = if total_bin_liquidity > 0 {
            ((bin.liquidity_y as u128 * share_amount as u128) / total_bin_liquidity as u128) as u64
        } else {
            0
        };

        // Remove proportional shift liquidity (must be calculated before reducing bin liquidity)
        if bin.liquidity_x > 0 {
            let shift_remove_x = (withdraw_x as u128)
                .checked_mul(bin.shift_liquidity_x as u128)
                .unwrap_or(0)
                .checked_div(bin.liquidity_x as u128)
                .unwrap_or(0) as u64;
            bin.shift_liquidity_x = bin.shift_liquidity_x.saturating_sub(shift_remove_x);
        }
        if bin.liquidity_y > 0 {
            let shift_remove_y = (withdraw_y as u128)
                .checked_mul(bin.shift_liquidity_y as u128)
                .unwrap_or(0)
                .checked_div(bin.liquidity_y as u128)
                .unwrap_or(0) as u64;
            bin.shift_liquidity_y = bin.shift_liquidity_y.saturating_sub(shift_remove_y);
        }

        // Reduce bin liquidity
        bin.liquidity_x = bin.liquidity_x.saturating_sub(withdraw_x);
        bin.liquidity_y = bin.liquidity_y.saturating_sub(withdraw_y);

        // Clear bitmap bits if bin is empty
        if bin.liquidity_x == 0 && bin.liquidity_y == 0 {
            let bit_index = bin_id.rem_euclid(896) as u32;
            bitmap::clear_bit(&mut tick_map.bitmap, bit_index);
            // H-03: Clear bin_array.active_bins bit
            bitmap::clear_bit_u64(&mut bin_array.active_bins, inner_index as u32);
        }

        position.liquidity_shares[pos_index] = position.liquidity_shares[pos_index]
            .checked_sub(share_amount)
            .ok_or(MnmError::MathOverflow)?;

        // H-05: Update checkpoint to current bin fee growth
        position.fee_checkpoint_x[pos_index] = bin_array.bins[inner_index].fee_growth_x;
        position.fee_checkpoint_y[pos_index] = bin_array.bins[inner_index].fee_growth_y;

        total_x = total_x.saturating_add(withdraw_x);
        total_y = total_y.saturating_add(withdraw_y);
    }

    // Update pool totals
    pool.total_liquidity_x = pool.total_liquidity_x.saturating_sub(total_x);
    pool.total_liquidity_y = pool.total_liquidity_y.saturating_sub(total_y);

    let bin_count = bin_ids.len() as u8;

    // Build PDA signer seeds
    let mint_x = pool.token_mint_x;
    let mint_y = pool.token_mint_y;
    let pool_bin_step = pool.bin_step;
    let pool_bump = pool.bump;
    drop(pool);
    drop(tick_map);
    drop(bin_array);
    drop(position);

    let signer_seeds: &[&[u8]] = &[
        b"pool",
        mint_x.as_ref(),
        mint_y.as_ref(),
        &pool_bin_step.to_le_bytes(),
        &[pool_bump],
    ];

    // Transfer token X from vault to user
    if total_x > 0 {
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.token_vault_x.to_account_info(),
                    to: ctx.accounts.user_token_x.to_account_info(),
                    authority: ctx.accounts.pool.to_account_info(),
                },
                &[signer_seeds],
            ),
            total_x,
        )?;
    }

    // Transfer token Y from vault to user
    if total_y > 0 {
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.token_vault_y.to_account_info(),
                    to: ctx.accounts.user_token_y.to_account_info(),
                    authority: ctx.accounts.pool.to_account_info(),
                },
                &[signer_seeds],
            ),
            total_y,
        )?;
    }

    emit!(LiquidityRemoved {
        pool: pool_key,
        position: ctx.accounts.position.key(),
        owner: ctx.accounts.owner.key(),
        total_x,
        total_y,
        bin_count,
    });

    Ok(())
}
