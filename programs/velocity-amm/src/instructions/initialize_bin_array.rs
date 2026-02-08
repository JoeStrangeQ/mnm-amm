use anchor_lang::prelude::*;

use crate::state::{BinArray, PoolState};

#[derive(Accounts)]
#[instruction(index: i32)]
pub struct InitializeBinArray<'info> {
    #[account(mut)]
    pub pool: AccountLoader<'info, PoolState>,

    #[account(
        init,
        payer = authority,
        space = 8 + std::mem::size_of::<BinArray>(),
        seeds = [b"bin_array", pool.key().as_ref(), &index.to_le_bytes()],
        bump,
    )]
    pub bin_array: AccountLoader<'info, BinArray>,

    #[account(
        mut,
        constraint = authority.key() == pool.load()?.authority,
    )]
    pub authority: Signer<'info>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<InitializeBinArray>, index: i32) -> Result<()> {
    let mut bin_array = ctx.accounts.bin_array.load_init()?;
    bin_array.pool = ctx.accounts.pool.key();
    bin_array.index = index;
    bin_array.bump = ctx.bumps.bin_array;

    Ok(())
}
