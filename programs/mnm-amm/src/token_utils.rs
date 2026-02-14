use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, TransferChecked, TokenInterface};
use spl_token_2022::extension::transfer_fee::TransferFeeConfig;
use spl_token_2022::extension::{BaseStateWithExtensions, StateWithExtensions};
use spl_token_2022::state::Mint as SplMint;
use anchor_lang::solana_program::program_pack::Pack;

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

/// Calculate the transfer fee that will be withheld when transferring `amount` of a Token-2022
/// token with a TransferFeeConfig extension. Returns 0 for classic SPL Token mints or
/// Token-2022 mints without transfer fee extension.
pub fn get_transfer_fee(mint_info: &AccountInfo, amount: u64) -> Result<u64> {
    let mint_data = mint_info.try_borrow_data()?;

    // Classic SPL Token mints are exactly 82 bytes; they have no extensions
    if mint_data.len() <= SplMint::LEN {
        return Ok(0);
    }

    // Try to parse as Token-2022 mint with extensions
    let mint_state = StateWithExtensions::<SplMint>::unpack(&mint_data)
        .map_err(|_| error!(anchor_lang::error::ErrorCode::AccountDidNotDeserialize))?;

    let fee = match mint_state.get_extension::<TransferFeeConfig>() {
        Ok(fee_config) => {
            let epoch = Clock::get()?.epoch;
            let transfer_fee = fee_config.get_epoch_fee(epoch);
            transfer_fee
                .calculate_fee(amount)
                .unwrap_or(0)
        }
        Err(_) => 0, // No TransferFeeConfig extension
    };

    Ok(fee)
}

/// Returns the amount that the destination will actually receive after transfer fees.
/// For classic SPL Token or mints without transfer fee, returns the full amount.
pub fn get_amount_after_transfer_fee(mint_info: &AccountInfo, amount: u64) -> Result<u64> {
    let fee = get_transfer_fee(mint_info, amount)?;
    Ok(amount.saturating_sub(fee))
}
