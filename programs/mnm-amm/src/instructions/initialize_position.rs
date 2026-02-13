use anchor_lang::prelude::*;

use crate::state::{PoolState, Position};

#[derive(Accounts)]
#[instruction(lower_bin_id: i32)]
pub struct InitializePosition<'info> {
    pub pool: AccountLoader<'info, PoolState>,

    #[account(
        init,
        payer = owner,
        space = 8 + std::mem::size_of::<Position>(),
        seeds = [b"position", pool.key().as_ref(), owner.key().as_ref(), &lower_bin_id.to_le_bytes()],
        bump,
    )]
    pub position: AccountLoader<'info, Position>,

    #[account(mut)]
    pub owner: Signer<'info>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<InitializePosition>, lower_bin_id: i32) -> Result<()> {
    let pool = ctx.accounts.pool.load()?;
    let default_shift_mode = pool.shift_default_mode;
    drop(pool);

    let mut position = ctx.accounts.position.load_init()?;
    position.owner = ctx.accounts.owner.key();
    position.pool = ctx.accounts.pool.key();
    position.lower_bin_id = lower_bin_id;
    position.upper_bin_id = lower_bin_id;
    position.bump = ctx.bumps.position;
    // Inherit the pool's default shift mode so new positions
    // automatically participate in dynamic bin shifting
    position.shift_mode = default_shift_mode;

    Ok(())
}
