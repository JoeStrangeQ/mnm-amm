use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::errors::MnmError;
use crate::events::SwapExecuted;
use crate::math::{bin_math, bitmap, fee_math};
use crate::state::{BinArray, BINS_PER_ARRAY, PoolState, TickMap};

const MAX_BIN_CROSSINGS: u8 = 4;

#[derive(Accounts)]
pub struct Swap<'info> {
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
        constraint = user_token_in.owner == user.key() @ MnmError::Unauthorized,
    )]
    pub user_token_in: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = user_token_out.owner == user.key() @ MnmError::Unauthorized,
    )]
    pub user_token_out: Box<Account<'info, TokenAccount>>,

    pub user: Signer<'info>,
    pub token_program: Program<'info, Token>,
}

pub fn handler(
    ctx: Context<Swap>,
    amount_in: u64,
    min_amount_out: u64,
    swap_x_to_y: bool,
) -> Result<()> {
    require!(amount_in > 0, MnmError::SwapAmountTooSmall);

    let pool_key = ctx.accounts.pool.key();
    let mut pool = ctx.accounts.pool.load_mut()?;
    require!(pool.is_paused == 0, MnmError::PoolPaused);

    let tick_map = ctx.accounts.tick_map.load()?;
    let mut bin_array = ctx.accounts.bin_array.load_mut()?;
    require!(bin_array.pool == pool_key, MnmError::InvalidBinArrayIndex);

    let total_fee_bps = pool.lp_fee_bps + pool.protocol_fee_bps;
    let bin_step = pool.bin_step;

    let mut remaining_in = amount_in;
    let mut total_out: u64 = 0;
    let mut total_fee: u64 = 0;
    let mut crossings: u8 = 0;
    let mut current_bin_id = pool.active_bin_id;

    while remaining_in > 0 && crossings <= MAX_BIN_CROSSINGS {
        let expected_array_index = current_bin_id.div_euclid(BINS_PER_ARRAY as i32);
        require!(expected_array_index == bin_array.index, MnmError::InvalidBinArrayIndex);

        let inner_index = current_bin_id.rem_euclid(BINS_PER_ARRAY as i32) as usize;
        let bin = &mut bin_array.bins[inner_index];

        let price = bin_math::get_price_from_bin_id(current_bin_id, bin_step);

        // Deduct fee from input
        let fee = bin_math::compute_fee(remaining_in, total_fee_bps);
        let amount_after_fee = remaining_in.saturating_sub(fee);

        let (amount_out, amount_consumed) = bin_math::compute_swap_amount(
            amount_after_fee,
            bin.liquidity_x,
            bin.liquidity_y,
            price,
            swap_x_to_y,
        );

        // Update bin liquidity
        if swap_x_to_y {
            bin.liquidity_x = bin.liquidity_x.checked_add(amount_consumed).ok_or(MnmError::MathOverflow)?;
            bin.liquidity_y = bin.liquidity_y.saturating_sub(amount_out);
        } else {
            bin.liquidity_y = bin.liquidity_y.checked_add(amount_consumed).ok_or(MnmError::MathOverflow)?;
            bin.liquidity_x = bin.liquidity_x.saturating_sub(amount_out);
        }

        // Determine fee and total consumed — avoid dust loss from double computation
        let (fee_for_consumed, consumed_with_fee) = if amount_consumed >= amount_after_fee {
            // Bin absorbed everything — consume all remaining input including full fee
            (fee, remaining_in)
        } else {
            // Partial fill — proportional fee on consumed amount
            let f = bin_math::compute_fee(amount_consumed, total_fee_bps);
            (f, amount_consumed.saturating_add(f))
        };

        // Split fee proportionally between LP and protocol
        let lp_fee = if total_fee_bps > 0 {
            ((fee_for_consumed as u128 * pool.lp_fee_bps as u128) / total_fee_bps as u128) as u64
        } else {
            0
        };
        let protocol_fee = fee_for_consumed.saturating_sub(lp_fee);

        // Update fee accumulators
        let total_bin_liquidity = bin.liquidity_x.saturating_add(bin.liquidity_y);
        if swap_x_to_y {
            bin.fee_growth_x = fee_math::update_fee_growth(bin.fee_growth_x, lp_fee, total_bin_liquidity);
            pool.fee_growth_global_x = fee_math::update_fee_growth(pool.fee_growth_global_x, lp_fee, pool.total_liquidity_x.saturating_add(pool.total_liquidity_y));
            pool.protocol_fees_x = pool.protocol_fees_x.saturating_add(protocol_fee);
        } else {
            bin.fee_growth_y = fee_math::update_fee_growth(bin.fee_growth_y, lp_fee, total_bin_liquidity);
            pool.fee_growth_global_y = fee_math::update_fee_growth(pool.fee_growth_global_y, lp_fee, pool.total_liquidity_x.saturating_add(pool.total_liquidity_y));
            pool.protocol_fees_y = pool.protocol_fees_y.saturating_add(protocol_fee);
        }

        total_fee = total_fee.saturating_add(fee_for_consumed);
        total_out = total_out.saturating_add(amount_out);

        remaining_in = remaining_in.saturating_sub(consumed_with_fee);

        // Check if bin is exhausted and we need to cross
        let bin_exhausted = if swap_x_to_y {
            bin.liquidity_y == 0
        } else {
            bin.liquidity_x == 0
        };

        if bin_exhausted && remaining_in > 0 {
            crossings += 1;
            require!(crossings <= MAX_BIN_CROSSINGS, MnmError::MaxCrossingsExceeded);

            // H-03 fix: Use bin_array.active_bins (1:1 mapping) instead of
            // tick_map.bitmap which aliases via rem_euclid(896).
            let inner_idx = current_bin_id.rem_euclid(BINS_PER_ARRAY as i32) as u32;
            let direction = !swap_x_to_y; // x_to_y searches decreasing, y_to_x searches increasing
            let next_inner = if direction {
                bitmap::next_set_bit_u64(bin_array.active_bins, inner_idx.saturating_add(1), true)
            } else {
                if inner_idx == 0 {
                    None
                } else {
                    bitmap::next_set_bit_u64(bin_array.active_bins, inner_idx - 1, false)
                }
            };

            match next_inner {
                Some(next) => {
                    let new_inner_index = next as usize;
                    let old_inner_index = inner_idx as usize;

                    // Inline bin shifting: move shift liquidity from exhausted bin to next bin
                    if pool.shift_enabled != 0 {
                        // Check shift cooldown — skip shift silently if cooling down
                        let cooldown_active = if pool.shift_cooldown_slots > 0 {
                            let clock = Clock::get()?;
                            clock.slot < pool.last_shift_slot.saturating_add(pool.shift_cooldown_slots)
                        } else {
                            false
                        };

                        if !cooldown_active {
                            let sx = bin_array.bins[old_inner_index].shift_liquidity_x;
                            let sy = bin_array.bins[old_inner_index].shift_liquidity_y;

                            if sx > 0 || sy > 0 {
                                let should_shift = match pool.shift_default_mode {
                                    1 => swap_x_to_y,   // right: shift when price goes up (X->Y)
                                    2 => !swap_x_to_y,  // left: shift when price goes down (Y->X)
                                    3 => true,           // both: always shift
                                    _ => false,          // static: never
                                };

                                if should_shift {
                                    // Remove shift liquidity from exhausted bin
                                    bin_array.bins[old_inner_index].shift_liquidity_x = 0;
                                    bin_array.bins[old_inner_index].shift_liquidity_y = 0;
                                    bin_array.bins[old_inner_index].liquidity_x =
                                        bin_array.bins[old_inner_index].liquidity_x.saturating_sub(sx);
                                    bin_array.bins[old_inner_index].liquidity_y =
                                        bin_array.bins[old_inner_index].liquidity_y.saturating_sub(sy);

                                    // Add shift liquidity to destination (next active) bin
                                    bin_array.bins[new_inner_index].shift_liquidity_x =
                                        bin_array.bins[new_inner_index].shift_liquidity_x.saturating_add(sx);
                                    bin_array.bins[new_inner_index].shift_liquidity_y =
                                        bin_array.bins[new_inner_index].shift_liquidity_y.saturating_add(sy);
                                    bin_array.bins[new_inner_index].liquidity_x =
                                        bin_array.bins[new_inner_index].liquidity_x.saturating_add(sx);
                                    bin_array.bins[new_inner_index].liquidity_y =
                                        bin_array.bins[new_inner_index].liquidity_y.saturating_add(sy);

                                    // Update active_bins bitmap
                                    if bin_array.bins[old_inner_index].liquidity_x == 0
                                        && bin_array.bins[old_inner_index].liquidity_y == 0
                                    {
                                        bin_array.active_bins &= !(1u64 << old_inner_index);
                                    }
                                    bin_array.active_bins |= 1u64 << new_inner_index;

                                    // Record shift timestamp
                                    pool.last_shift_slot = Clock::get()?.slot;
                                }
                            }
                        }
                    }

                    // Reconstruct actual bin ID from inner index + array base
                    let array_base = bin_array.index * BINS_PER_ARRAY as i32;
                    current_bin_id = array_base + (next as i32);
                }
                None => break, // No more active bins in this array
            }
        } else {
            break;
        }
    }

    require!(total_out >= min_amount_out, MnmError::SlippageExceeded);

    // Update active bin
    pool.active_bin_id = current_bin_id;
    let final_active_bin = current_bin_id;

    // Build PDA signer seeds for vault transfers
    let mint_x = pool.token_mint_x;
    let mint_y = pool.token_mint_y;
    let pool_bin_step = pool.bin_step;
    let pool_bump = pool.bump;
    drop(pool);
    drop(tick_map);
    drop(bin_array);

    let signer_seeds: &[&[u8]] = &[
        b"pool",
        mint_x.as_ref(),
        mint_y.as_ref(),
        &pool_bin_step.to_le_bytes(),
        &[pool_bump],
    ];

    // Transfer input tokens from user to vault
    let (vault_in, vault_out, user_in, user_out) = if swap_x_to_y {
        (
            ctx.accounts.token_vault_x.to_account_info(),
            ctx.accounts.token_vault_y.to_account_info(),
            ctx.accounts.user_token_in.to_account_info(),
            ctx.accounts.user_token_out.to_account_info(),
        )
    } else {
        (
            ctx.accounts.token_vault_y.to_account_info(),
            ctx.accounts.token_vault_x.to_account_info(),
            ctx.accounts.user_token_in.to_account_info(),
            ctx.accounts.user_token_out.to_account_info(),
        )
    };

    let actual_in = amount_in.saturating_sub(remaining_in);
    if actual_in > 0 {
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: user_in,
                    to: vault_in,
                    authority: ctx.accounts.user.to_account_info(),
                },
            ),
            actual_in,
        )?;
    }

    // Transfer output tokens from vault to user (PDA-signed)
    if total_out > 0 {
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: vault_out,
                    to: user_out,
                    authority: ctx.accounts.pool.to_account_info(),
                },
                &[signer_seeds],
            ),
            total_out,
        )?;
    }

    emit!(SwapExecuted {
        pool: pool_key,
        user: ctx.accounts.user.key(),
        amount_in: actual_in,
        amount_out: total_out,
        fee: total_fee,
        swap_x_to_y,
        active_bin_id: final_active_bin,
    });

    Ok(())
}
