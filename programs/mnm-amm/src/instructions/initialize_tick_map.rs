use anchor_lang::prelude::*;

use crate::state::{PoolState, TickMap};

#[derive(Accounts)]
pub struct InitializeTickMap<'info> {
    #[account(mut)]
    pub pool: AccountLoader<'info, PoolState>,

    #[account(
        init,
        payer = authority,
        space = 8 + std::mem::size_of::<TickMap>(),
        seeds = [b"tick_map", pool.key().as_ref()],
        bump,
    )]
    pub tick_map: AccountLoader<'info, TickMap>,

    #[account(
        mut,
        constraint = authority.key() == pool.load()?.authority,
    )]
    pub authority: Signer<'info>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<InitializeTickMap>) -> Result<()> {
    let mut tick_map = ctx.accounts.tick_map.load_init()?;
    tick_map.pool = ctx.accounts.pool.key();
    tick_map.bump = ctx.bumps.tick_map;

    Ok(())
}
