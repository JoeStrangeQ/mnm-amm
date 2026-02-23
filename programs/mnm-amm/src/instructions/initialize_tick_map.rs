use anchor_lang::prelude::*;

use crate::state::{PoolState, TickMap};

/// Accounts required to initialize the tick map for a pool.
#[derive(Accounts)]
pub struct InitializeTickMap<'info> {
    /// The pool this tick map will track active bins for.
    #[account(mut)]
    pub pool: AccountLoader<'info, PoolState>,

    /// The tick map PDA to initialize (seeded by pool).
    #[account(
        init,
        payer = authority,
        space = 8 + std::mem::size_of::<TickMap>(),
        seeds = [b"tick_map", pool.key().as_ref()],
        bump,
    )]
    pub tick_map: AccountLoader<'info, TickMap>,

    /// The pool authority paying for account rent.
    #[account(
        mut,
        constraint = authority.key() == pool.load()?.authority,
    )]
    pub authority: Signer<'info>,

    /// Solana system program for account creation.
    pub system_program: Program<'info, System>,
}

/// Initialize the tick map for a pool (called after initialize_pool).
pub fn handler(ctx: Context<InitializeTickMap>) -> Result<()> {
    let mut tick_map = ctx.accounts.tick_map.load_init()?;
    tick_map.pool = ctx.accounts.pool.key();
    tick_map.bump = ctx.bumps.tick_map;

    Ok(())
}
