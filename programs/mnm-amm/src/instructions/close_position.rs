use anchor_lang::prelude::*;
use anchor_lang::solana_program;

use crate::errors::MnmError;
use crate::events::PositionClosed;
use crate::state::{PoolState, Position, MAX_BINS_PER_POSITION};

/// Accounts required to close an empty position and reclaim rent.
#[derive(Accounts)]
pub struct ClosePosition<'info> {
    /// The pool this position belongs to.
    pub pool: AccountLoader<'info, PoolState>,

    /// The position to close. Must have zero liquidity and zero unclaimed fees.
    #[account(
        mut,
        has_one = pool,
        has_one = owner,
    )]
    pub position: AccountLoader<'info, Position>,

    /// The position owner who receives reclaimed rent.
    #[account(mut)]
    pub owner: Signer<'info>,
}

/// Close an empty position and reclaim rent (LP only).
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

    // Manually close zero_copy account: zero data, transfer lamports, assign to system program
    let position_info = ctx.accounts.position.to_account_info();
    let owner_info = ctx.accounts.owner.to_account_info();

    // Zero the account data
    let mut data = position_info.try_borrow_mut_data()?;
    data.fill(0);
    drop(data);

    // Transfer all lamports to owner
    let lamports = position_info.lamports();
    **position_info.try_borrow_mut_lamports()? = 0;
    **owner_info.try_borrow_mut_lamports()? = owner_info
        .lamports()
        .checked_add(lamports)
        .ok_or(MnmError::MathOverflow)?;

    // Assign to system program
    position_info.assign(&solana_program::system_program::ID);
    position_info.resize(0)?;

    Ok(())
}
