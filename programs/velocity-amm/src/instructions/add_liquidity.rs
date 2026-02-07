use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::errors::VelocityError;
use crate::math::bitmap;
use crate::state::{BinArray, BINS_PER_ARRAY, PoolState, Position, TickMap, MAX_BINS_PER_POSITION};

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct LiquidityParam {
    pub bin_id: i32,
    pub amount_x: u64,
    pub amount_y: u64,
}

#[derive(Accounts)]
#[instruction(liquidity_params: Vec<LiquidityParam>)]
pub struct AddLiquidity<'info> {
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
        init_if_needed,
        payer = owner,
        space = 8 + std::mem::size_of::<Position>(),
        seeds = [b"position", pool.key().as_ref(), owner.key().as_ref(), &liquidity_params[0].bin_id.to_le_bytes()],
        bump,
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

    #[account(mut)]
    pub user_token_x: Box<Account<'info, TokenAccount>>,

    #[account(mut)]
    pub user_token_y: Box<Account<'info, TokenAccount>>,

    #[account(mut)]
    pub owner: Signer<'info>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<AddLiquidity>, liquidity_params: Vec<LiquidityParam>) -> Result<()> {
    require!(liquidity_params.len() <= 10, VelocityError::MaxBinsExceeded);
    require!(!liquidity_params.is_empty(), VelocityError::SwapAmountTooSmall);

    let pool_key = ctx.accounts.pool.key();
    let mut pool = ctx.accounts.pool.load_mut()?;
    require!(pool.is_paused == 0, VelocityError::PoolPaused);

    let mut tick_map = ctx.accounts.tick_map.load_mut()?;
    let mut bin_array = ctx.accounts.bin_array.load_mut()?;

    // Validate bin_array belongs to this pool
    require!(bin_array.pool == pool_key, VelocityError::InvalidBinArrayIndex);

    let mut position = ctx.accounts.position.load_mut()?;

    // Initialize position if new (owner is default/zero)
    if position.owner == Pubkey::default() {
        position.owner = ctx.accounts.owner.key();
        position.pool = pool_key;
        position.lower_bin_id = liquidity_params[0].bin_id;
        position.upper_bin_id = liquidity_params[0].bin_id;
        position.bump = ctx.bumps.position;
    }

    require!(position.owner == ctx.accounts.owner.key(), VelocityError::Unauthorized);

    let mut total_x: u64 = 0;
    let mut total_y: u64 = 0;

    let array_index = bin_array.index;

    for param in liquidity_params.iter() {
        let expected_array_index = param.bin_id.div_euclid(BINS_PER_ARRAY as i32);
        require!(expected_array_index == array_index, VelocityError::InvalidBinArrayIndex);

        let inner_index = param.bin_id.rem_euclid(BINS_PER_ARRAY as i32) as usize;

        // Add liquidity to bin
        bin_array.bins[inner_index].liquidity_x = bin_array.bins[inner_index]
            .liquidity_x
            .checked_add(param.amount_x)
            .ok_or(VelocityError::MathOverflow)?;
        bin_array.bins[inner_index].liquidity_y = bin_array.bins[inner_index]
            .liquidity_y
            .checked_add(param.amount_y)
            .ok_or(VelocityError::MathOverflow)?;

        // Set bit in tick_map bitmap
        let bit_index = param.bin_id.rem_euclid(896) as u32;
        bitmap::set_bit(&mut tick_map.bitmap, bit_index);

        // Update position bounds
        if param.bin_id < position.lower_bin_id {
            position.lower_bin_id = param.bin_id;
        }
        if param.bin_id > position.upper_bin_id {
            position.upper_bin_id = param.bin_id;
        }

        // Update position shares
        let pos_index = (param.bin_id - position.lower_bin_id) as usize;
        require!(pos_index < MAX_BINS_PER_POSITION, VelocityError::MaxBinsExceeded);

        let shares = param.amount_x.saturating_add(param.amount_y);
        position.liquidity_shares[pos_index] = position.liquidity_shares[pos_index]
            .checked_add(shares)
            .ok_or(VelocityError::MathOverflow)?;

        total_x = total_x.checked_add(param.amount_x).ok_or(VelocityError::MathOverflow)?;
        total_y = total_y.checked_add(param.amount_y).ok_or(VelocityError::MathOverflow)?;
    }

    // Update pool totals
    pool.total_liquidity_x = pool.total_liquidity_x
        .checked_add(total_x)
        .ok_or(VelocityError::MathOverflow)?;
    pool.total_liquidity_y = pool.total_liquidity_y
        .checked_add(total_y)
        .ok_or(VelocityError::MathOverflow)?;

    // Drop mutable borrows before CPI
    drop(pool);
    drop(tick_map);
    drop(bin_array);
    drop(position);

    // Transfer token X from user to vault
    if total_x > 0 {
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.user_token_x.to_account_info(),
                    to: ctx.accounts.token_vault_x.to_account_info(),
                    authority: ctx.accounts.owner.to_account_info(),
                },
            ),
            total_x,
        )?;
    }

    // Transfer token Y from user to vault
    if total_y > 0 {
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.user_token_y.to_account_info(),
                    to: ctx.accounts.token_vault_y.to_account_info(),
                    authority: ctx.accounts.owner.to_account_info(),
                },
            ),
            total_y,
        )?;
    }

    Ok(())
}
