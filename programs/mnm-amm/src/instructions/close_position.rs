use anchor_lang::prelude::*;

use crate::errors::MnmError;
use crate::events::PositionClosed;
use crate::state::{PoolState, Position, MAX_BINS_PER_POSITION};

#[derive(Accounts)]
pub struct ClosePosition<'info> {
    pub pool: AccountLoader<'info, PoolState>,

    #[account(
        mut,
        has_one = pool,
        has_one = owner,
        close = owner,
    )]
    pub position: AccountLoader<'info, Position>,

    #[account(mut)]
    pub owner: Signer<'info>,
}

pub fn handler(ctx: Context<ClosePosition>) -> Result<()> {
    let position = ctx.accounts.position.load()?;

    // Verify all shares are zero
    for i in 0..MAX_BINS_PER_POSITION {
        require!(
            position.liquidity_x[i] == 0 && position.liquidity_y[i] == 0,
            MnmError::PositionNotEmpty
        );
    }

    // Verify no unclaimed fees
    require!(
        position.fees_owed_x == 0 && position.fees_owed_y == 0,
        MnmError::PositionNotEmpty
    );

    drop(position);

    emit!(PositionClosed {
        pool: ctx.accounts.pool.key(),
        position: ctx.accounts.position.key(),
        owner: ctx.accounts.owner.key(),
    });

    Ok(())
}
