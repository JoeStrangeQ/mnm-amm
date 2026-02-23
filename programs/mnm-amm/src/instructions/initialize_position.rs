use anchor_lang::prelude::*;

use crate::state::{PoolState, Position};

/// Accounts required to initialize a new LP position.
#[derive(Accounts)]
#[instruction(lower_bin_id: i32)]
pub struct InitializePosition<'info> {
    /// The pool this position will provide liquidity to.
    pub pool: AccountLoader<'info, PoolState>,

    /// The position PDA to initialize (seeded by pool + owner + lower_bin_id).
    #[account(
        init,
        payer = owner,
        space = 8 + std::mem::size_of::<Position>(),
        seeds = [b"position", pool.key().as_ref(), owner.key().as_ref(), &lower_bin_id.to_le_bytes()],
        bump,
    )]
    pub position: AccountLoader<'info, Position>,

    /// The LP owner who pays for account rent and owns the position.
    #[account(mut)]
    pub owner: Signer<'info>,

    /// Solana system program for account creation.
    pub system_program: Program<'info, System>,
}

/// Initialize a position for an LP (called before add_liquidity).
pub fn handler(ctx: Context<InitializePosition>, lower_bin_id: i32) -> Result<()> {
    let mut position = ctx.accounts.position.load_init()?;
    position.owner = ctx.accounts.owner.key();
    position.pool = ctx.accounts.pool.key();
    position.lower_bin_id = lower_bin_id;
    position.upper_bin_id = lower_bin_id;
    position.bump = ctx.bumps.position;
    // Auto-shift ON by default — MnM's killer feature
    // Users can toggle off via set_shift_mode if they want static
    position.shift_mode = 3; // both directions

    Ok(())
}
