use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, TransferChecked, TokenInterface};

/// Transfer tokens using the token_interface (works with both Token and Token-2022).
/// Uses `transfer_checked` which is required for Token-2022 and works with Token as well.
pub fn transfer_from_user<'info>(
    token_program: &AccountInfo<'info>,
    from: &AccountInfo<'info>,
    to: &AccountInfo<'info>,
    mint: &AccountInfo<'info>,
    authority: &AccountInfo<'info>,
    amount: u64,
    decimals: u8,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    token_interface::transfer_checked(
        CpiContext::new(
            token_program.clone(),
            TransferChecked {
                from: from.clone(),
                to: to.clone(),
                mint: mint.clone(),
                authority: authority.clone(),
            },
        ),
        amount,
        decimals,
    )
}

/// Transfer tokens from a PDA-signed vault using token_interface.
pub fn transfer_from_vault<'info>(
    token_program: &AccountInfo<'info>,
    from: &AccountInfo<'info>,
    to: &AccountInfo<'info>,
    mint: &AccountInfo<'info>,
    authority: &AccountInfo<'info>,
    amount: u64,
    decimals: u8,
    signer_seeds: &[&[u8]],
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    token_interface::transfer_checked(
        CpiContext::new_with_signer(
            token_program.clone(),
            TransferChecked {
                from: from.clone(),
                to: to.clone(),
                mint: mint.clone(),
                authority: authority.clone(),
            },
            &[signer_seeds],
        ),
        amount,
        decimals,
    )
}
