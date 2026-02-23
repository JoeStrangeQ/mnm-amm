use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};

use crate::errors::MnmError;
use crate::events::SwapExecuted;
use crate::math::{bin_math, bitmap, fee_math};
use crate::state::{BinArray, PoolState, TickMap, BINS_PER_ARRAY};
use crate::token_utils;

const MAX_BIN_CROSSINGS: u8 = 4;

/// Accounts required to execute a swap through the pool.
#[derive(Accounts)]
pub struct Swap<'info> {
    /// The pool to swap through.
    #[account(mut)]
    pub pool: AccountLoader<'info, PoolState>,

    /// The tick map for active bin traversal during the swap.
    #[account(
        mut,
        has_one = pool,
    )]
    pub tick_map: AccountLoader<'info, TickMap>,

    /// The bin array containing the active bins for this swap.
    #[account(mut)]
    pub bin_array: AccountLoader<'info, BinArray>,

    /// Mint of token X.
    pub token_mint_x: Box<InterfaceAccount<'info, Mint>>,
    /// Mint of token Y.
    pub token_mint_y: Box<InterfaceAccount<'info, Mint>>,

    /// Pool's token X vault PDA.
    #[account(
        mut,
        constraint = token_vault_x.key() == pool.load()?.token_vault_x,
    )]
    pub token_vault_x: Box<InterfaceAccount<'info, TokenAccount>>,

    /// Pool's token Y vault PDA.
    #[account(
        mut,
        constraint = token_vault_y.key() == pool.load()?.token_vault_y,
    )]
    pub token_vault_y: Box<InterfaceAccount<'info, TokenAccount>>,

    /// User's input token account (sends tokens to the pool).
    #[account(
        mut,
        constraint = user_token_in.owner == user.key() @ MnmError::Unauthorized,
    )]
    pub user_token_in: Box<InterfaceAccount<'info, TokenAccount>>,

    /// User's output token account (receives tokens from the pool).
    #[account(
        mut,
        constraint = user_token_out.owner == user.key() @ MnmError::Unauthorized,
    )]
    pub user_token_out: Box<InterfaceAccount<'info, TokenAccount>>,

    /// The user initiating the swap.
    pub user: Signer<'info>,

    /// Token program for the input token (Token or Token-2022).
    pub token_program_in: Interface<'info, TokenInterface>,
    /// Token program for the output token (Token or Token-2022).
    pub token_program_out: Interface<'info, TokenInterface>,
}

/// Execute a swap through the pool's bins.
pub fn handler(
    ctx: Context<Swap>,
    amount_in: u64,
    min_amount_out: u64,
    swap_x_to_y: bool,
) -> Result<()> {
    require!(amount_in > 0, MnmError::SwapAmountTooSmall);

    // Calculate the transfer fee on the input token (Token-2022 with TransferFeeConfig).
    // The vault receives amount_in minus the transfer fee, so we use the post-fee amount
    // for swap math to keep pool accounting consistent with actual vault balances.
    let mint_in_info = if swap_x_to_y {
        ctx.accounts.token_mint_x.to_account_info()
    } else {
        ctx.accounts.token_mint_y.to_account_info()
    };
    let effective_amount_in = token_utils::get_amount_after_transfer_fee(&mint_in_info, amount_in)?;

    let pool_key = ctx.accounts.pool.key();
    let mut pool = ctx.accounts.pool.load_mut()?;
    require!(pool.is_paused == 0, MnmError::PoolPaused);

    // Validate token programs match pool config
    let (expected_tp_in, expected_tp_out) = if swap_x_to_y {
        (pool.token_program_x, pool.token_program_y)
    } else {
        (pool.token_program_y, pool.token_program_x)
    };
    require!(
        ctx.accounts.token_program_in.key() == expected_tp_in,
        MnmError::InvalidTokenProgram
    );
    require!(
        ctx.accounts.token_program_out.key() == expected_tp_out,
        MnmError::InvalidTokenProgram
    );

    let tick_map = ctx.accounts.tick_map.load()?;
    let mut bin_array = ctx.accounts.bin_array.load_mut()?;
    require!(bin_array.pool == pool_key, MnmError::InvalidBinArrayIndex);

    let total_fee_bps = pool.lp_fee_bps + pool.protocol_fee_bps;
    let bin_step = pool.bin_step;

    let mut remaining_in = effective_amount_in;
    let mut total_out: u64 = 0;
    let mut total_fee: u64 = 0;
    let mut crossings: u8 = 0;
    let mut current_bin_id = pool.active_bin_id;

    while remaining_in > 0 && crossings <= MAX_BIN_CROSSINGS {
        let expected_array_index = current_bin_id.div_euclid(BINS_PER_ARRAY as i32);
        require!(
            expected_array_index == bin_array.index,
            MnmError::InvalidBinArrayIndex
        );

        let inner_index = current_bin_id.rem_euclid(BINS_PER_ARRAY as i32) as usize;
        let bin = &mut bin_array.bins[inner_index];

        let price = bin_math::get_price_from_bin_id(current_bin_id, bin_step);

        let fee = bin_math::compute_fee(remaining_in, total_fee_bps);
        let amount_after_fee = remaining_in.saturating_sub(fee);

        let (amount_out, amount_consumed) = bin_math::compute_swap_amount(
            amount_after_fee,
            bin.liquidity_x,
            bin.liquidity_y,
            price,
            swap_x_to_y,
        );

        if swap_x_to_y {
            // Inherit shift eligibility: if the bin has shift participation on EITHER
            // side, incoming tokens should also be shift-eligible.
            let bin_is_shift_eligible = bin.shift_liquidity_x > 0 || bin.shift_liquidity_y > 0;
            if bin_is_shift_eligible {
                let ratio = if bin.liquidity_x > 0 && bin.shift_liquidity_x > 0 {
                    std::cmp::min(bin.shift_liquidity_x, bin.liquidity_x) as u128 * 1_000_000 / bin.liquidity_x as u128
                } else if bin_is_shift_eligible {
                    1_000_000 // 100% — bin is shift-eligible, all incoming tokens shift
                } else {
                    0
                };
                let shift_add = (amount_consumed as u128 * ratio / 1_000_000) as u64;
                bin.shift_liquidity_x = bin.shift_liquidity_x.saturating_add(shift_add);
            }
            bin.liquidity_x = bin
                .liquidity_x
                .checked_add(amount_consumed)
                .ok_or(MnmError::MathOverflow)?;
            bin.liquidity_y = bin.liquidity_y.saturating_sub(amount_out);
            // Reduce shift on output side proportionally
            if bin.shift_liquidity_y > 0 && amount_out > 0 {
                let old_liq_y = bin.liquidity_y.saturating_add(amount_out); // pre-sub value
                if old_liq_y > 0 {
                    let shift_sub = (amount_out as u128)
                        .checked_mul(std::cmp::min(bin.shift_liquidity_y, old_liq_y) as u128)
                        .and_then(|v| v.checked_div(old_liq_y as u128))
                        .unwrap_or(0) as u64;
                    bin.shift_liquidity_y = bin.shift_liquidity_y.saturating_sub(shift_sub);
                }
            }
        } else {
            // Inherit shift eligibility: if the bin has shift participation on EITHER
            // side, incoming tokens should also be shift-eligible. This ensures that
            // when a swap converts SOL→JitoSOL in a shift bin, the JitoSOL follows price.
            let bin_is_shift_eligible = bin.shift_liquidity_x > 0 || bin.shift_liquidity_y > 0;
            if bin_is_shift_eligible {
                let ratio = if bin.liquidity_y > 0 && bin.shift_liquidity_y > 0 {
                    std::cmp::min(bin.shift_liquidity_y, bin.liquidity_y) as u128 * 1_000_000 / bin.liquidity_y as u128
                } else if bin_is_shift_eligible {
                    1_000_000 // 100% — bin is shift-eligible, all incoming tokens shift
                } else {
                    0
                };
                let shift_add = (amount_consumed as u128 * ratio / 1_000_000) as u64;
                bin.shift_liquidity_y = bin.shift_liquidity_y.saturating_add(shift_add);
            }
            bin.liquidity_y = bin
                .liquidity_y
                .checked_add(amount_consumed)
                .ok_or(MnmError::MathOverflow)?;
            bin.liquidity_x = bin.liquidity_x.saturating_sub(amount_out);
            if bin.shift_liquidity_x > 0 && amount_out > 0 {
                let old_liq_x = bin.liquidity_x.saturating_add(amount_out);
                if old_liq_x > 0 {
                    let shift_sub = (amount_out as u128)
                        .checked_mul(std::cmp::min(bin.shift_liquidity_x, old_liq_x) as u128)
                        .and_then(|v| v.checked_div(old_liq_x as u128))
                        .unwrap_or(0) as u64;
                    bin.shift_liquidity_x = bin.shift_liquidity_x.saturating_sub(shift_sub);
                }
            }
        }
        // Invariant: shift_liquidity <= liquidity (safety cap)
        bin.shift_liquidity_x = std::cmp::min(bin.shift_liquidity_x, bin.liquidity_x);
        bin.shift_liquidity_y = std::cmp::min(bin.shift_liquidity_y, bin.liquidity_y);

        let (fee_for_consumed, consumed_with_fee) = if amount_consumed >= amount_after_fee {
            (fee, remaining_in)
        } else {
            let f = bin_math::compute_fee(amount_consumed, total_fee_bps);
            (f, amount_consumed.saturating_add(f))
        };

        let lp_fee = if total_fee_bps > 0 {
            ((fee_for_consumed as u128 * pool.lp_fee_bps as u128) / total_fee_bps as u128) as u64
        } else {
            0
        };
        let protocol_fee = fee_for_consumed.saturating_sub(lp_fee);

        let total_bin_liquidity = bin.liquidity_x.saturating_add(bin.liquidity_y);
        if swap_x_to_y {
            bin.fee_growth_x =
                fee_math::update_fee_growth(bin.fee_growth_x, lp_fee, total_bin_liquidity);
            pool.fee_growth_global_x = fee_math::update_fee_growth(
                pool.fee_growth_global_x,
                lp_fee,
                pool.total_liquidity_x
                    .saturating_add(pool.total_liquidity_y),
            );
            pool.protocol_fees_x = pool.protocol_fees_x.saturating_add(protocol_fee);
        } else {
            bin.fee_growth_y =
                fee_math::update_fee_growth(bin.fee_growth_y, lp_fee, total_bin_liquidity);
            pool.fee_growth_global_y = fee_math::update_fee_growth(
                pool.fee_growth_global_y,
                lp_fee,
                pool.total_liquidity_x
                    .saturating_add(pool.total_liquidity_y),
            );
            pool.protocol_fees_y = pool.protocol_fees_y.saturating_add(protocol_fee);
        }

        total_fee = total_fee.saturating_add(fee_for_consumed);
        total_out = total_out.saturating_add(amount_out);
        remaining_in = remaining_in.saturating_sub(consumed_with_fee);

        let bin_exhausted = if swap_x_to_y {
            bin.liquidity_y == 0
        } else {
            bin.liquidity_x == 0
        };

        if bin_exhausted && remaining_in > 0 {
            crossings += 1;
            require!(
                crossings <= MAX_BIN_CROSSINGS,
                MnmError::MaxCrossingsExceeded
            );

            let inner_idx = current_bin_id.rem_euclid(BINS_PER_ARRAY as i32) as u32;
            let direction = !swap_x_to_y;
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

                    // Shift runs unconditionally — individual positions opt in via shift_mode
                    {
                        let cooldown_active = if pool.shift_cooldown_slots > 0 {
                            let clock = Clock::get()?;
                            clock.slot
                                < pool
                                    .last_shift_slot
                                    .saturating_add(pool.shift_cooldown_slots)
                        } else {
                            false
                        };

                        if !cooldown_active {
                            // Move shift-eligible liquidity to the next bin.
                            // shift_liquidity tracks what should move. The swap's ratio
                            // maintenance code ensures tokens received FROM swaps inherit
                            // shift eligibility when the bin already had shift participation.
                            let move_x = bin_array.bins[old_inner_index].shift_liquidity_x;
                            let move_y = bin_array.bins[old_inner_index].shift_liquidity_y;

                            if move_x > 0 || move_y > 0 {
                                let should_shift = true;

                                if should_shift {
                                    bin_array.bins[old_inner_index].shift_liquidity_x = 0;
                                    bin_array.bins[old_inner_index].shift_liquidity_y = 0;
                                    bin_array.bins[old_inner_index].liquidity_x = bin_array.bins
                                        [old_inner_index]
                                        .liquidity_x
                                        .saturating_sub(move_x);
                                    bin_array.bins[old_inner_index].liquidity_y = bin_array.bins
                                        [old_inner_index]
                                        .liquidity_y
                                        .saturating_sub(move_y);

                                    // Move everything to new bin (all becomes shift-eligible)
                                    bin_array.bins[new_inner_index].shift_liquidity_x = bin_array
                                        .bins[new_inner_index]
                                        .shift_liquidity_x
                                        .saturating_add(move_x);
                                    bin_array.bins[new_inner_index].shift_liquidity_y = bin_array
                                        .bins[new_inner_index]
                                        .shift_liquidity_y
                                        .saturating_add(move_y);
                                    bin_array.bins[new_inner_index].liquidity_x = bin_array.bins
                                        [new_inner_index]
                                        .liquidity_x
                                        .saturating_add(move_x);
                                    bin_array.bins[new_inner_index].liquidity_y = bin_array.bins
                                        [new_inner_index]
                                        .liquidity_y
                                        .saturating_add(move_y);

                                    if bin_array.bins[old_inner_index].liquidity_x == 0
                                        && bin_array.bins[old_inner_index].liquidity_y == 0
                                    {
                                        bin_array.active_bins &= !(1u64 << old_inner_index);
                                    }
                                    bin_array.active_bins |= 1u64 << new_inner_index;

                                    pool.last_shift_slot = Clock::get()?.slot;
                                }
                            }
                        }
                    }

                    let array_base = bin_array.index * BINS_PER_ARRAY as i32;
                    current_bin_id = array_base + (next as i32);
                }
                None => break,
            }
        } else {
            break;
        }
    }

    require!(total_out >= min_amount_out, MnmError::SlippageExceeded);

    pool.active_bin_id = current_bin_id;
    let final_active_bin = current_bin_id;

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

    let (
        vault_in,
        vault_out,
        user_in,
        user_out,
        mint_in,
        mint_out,
        tp_in,
        tp_out,
        decimals_in,
        decimals_out,
    ) = if swap_x_to_y {
        (
            ctx.accounts.token_vault_x.to_account_info(),
            ctx.accounts.token_vault_y.to_account_info(),
            ctx.accounts.user_token_in.to_account_info(),
            ctx.accounts.user_token_out.to_account_info(),
            ctx.accounts.token_mint_x.to_account_info(),
            ctx.accounts.token_mint_y.to_account_info(),
            ctx.accounts.token_program_in.to_account_info(),
            ctx.accounts.token_program_out.to_account_info(),
            ctx.accounts.token_mint_x.decimals,
            ctx.accounts.token_mint_y.decimals,
        )
    } else {
        (
            ctx.accounts.token_vault_y.to_account_info(),
            ctx.accounts.token_vault_x.to_account_info(),
            ctx.accounts.user_token_in.to_account_info(),
            ctx.accounts.user_token_out.to_account_info(),
            ctx.accounts.token_mint_y.to_account_info(),
            ctx.accounts.token_mint_x.to_account_info(),
            ctx.accounts.token_program_in.to_account_info(),
            ctx.accounts.token_program_out.to_account_info(),
            ctx.accounts.token_mint_y.decimals,
            ctx.accounts.token_mint_x.decimals,
        )
    };

    // actual_in is how much was consumed by swap math (post-transfer-fee basis).
    // We need to figure out how much the user should send (pre-transfer-fee basis).
    let effective_consumed = effective_amount_in.saturating_sub(remaining_in);
    // Calculate the pre-fee amount the user needs to send so vault receives effective_consumed.
    // For tokens without transfer fee, this equals effective_consumed.
    let actual_in = if effective_consumed == effective_amount_in {
        amount_in // Full amount consumed, send the original amount_in
    } else {
        // Proportionally scale: actual_in / amount_in ≈ effective_consumed / effective_amount_in
        // But simpler: compute transfer fee on effective_consumed to get the gross amount
        let fee = token_utils::get_transfer_fee(&mint_in_info, effective_consumed)?;
        effective_consumed.saturating_add(fee)
    };
    token_utils::transfer_from_user(
        &tp_in,
        &user_in,
        &vault_in,
        &mint_in,
        &ctx.accounts.user.to_account_info(),
        actual_in,
        decimals_in,
    )?;

    token_utils::transfer_from_vault(
        &tp_out,
        &vault_out,
        &user_out,
        &mint_out,
        &ctx.accounts.pool.to_account_info(),
        total_out,
        decimals_out,
        signer_seeds,
    )?;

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
