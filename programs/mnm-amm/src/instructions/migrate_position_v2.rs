use anchor_lang::prelude::*;
use anchor_lang::system_program;

use crate::errors::MnmError;
use crate::state::{PoolState, Position, MAX_BINS_PER_POSITION};

/// Old position account size (discriminator + 3168 struct bytes).
const OLD_POSITION_SIZE: usize = 8 + 3168;
/// New position account size (discriminator + 3816 struct bytes).
const NEW_POSITION_SIZE: usize = 8 + 3816;

/// Accounts required to migrate a position to v2 layout.
///
/// Uses UncheckedAccount for position to handle v1 size (3176 bytes)
/// before realloc to v2 size (3824 bytes).
#[derive(Accounts)]
pub struct MigratePositionV2<'info> {
    /// The pool this position belongs to (read active_bin_id for center).
    pub pool: AccountLoader<'info, PoolState>,

    /// The position to migrate — UncheckedAccount because v1 size doesn't match v2 struct.
    /// CHECK: Validated manually (owner, pool, program, size).
    #[account(mut)]
    pub position: UncheckedAccount<'info>,

    /// Bin array covering this position's bins (not used in migration but kept for API compat).
    /// CHECK: Not read during migration.
    pub bin_array: UncheckedAccount<'info>,

    /// Position owner pays for additional rent.
    #[account(mut)]
    pub owner: Signer<'info>,

    pub system_program: Program<'info, System>,
}

/// Migrate a v1 position (3168 bytes) to v2 (3816 bytes).
///
/// Reallocs the account, then computes distribution_weights from current
/// liquidity state, sets center_bin_id, and initializes shares_per_bin.
pub fn handler(ctx: Context<MigratePositionV2>) -> Result<()> {
    let position_info = &ctx.accounts.position;

    // Validate: owned by our program
    require!(
        position_info.owner == &crate::ID,
        MnmError::Unauthorized
    );

    let data = position_info.data.borrow();
    let current_size = data.len();

    // Must be v1 size
    require!(
        current_size == OLD_POSITION_SIZE,
        MnmError::AlreadyInitialized
    );

    // Validate owner field matches signer
    let owner_bytes = &data[8..40]; // After discriminator
    let owner_key = Pubkey::try_from(owner_bytes).map_err(|_| MnmError::Unauthorized)?;
    require!(
        owner_key == ctx.accounts.owner.key(),
        MnmError::Unauthorized
    );

    // Validate pool field matches
    let pool_bytes = &data[40..72];
    let pool_key = Pubkey::try_from(pool_bytes).map_err(|_| MnmError::Unauthorized)?;
    require!(
        pool_key == ctx.accounts.pool.key(),
        MnmError::Unauthorized
    );

    // Read position fields we need
    let lower_bin_id = i32::from_le_bytes(data[72..76].try_into().unwrap());
    let upper_bin_id = i32::from_le_bytes(data[76..80].try_into().unwrap());
    let width = ((upper_bin_id - lower_bin_id + 1) as usize).min(MAX_BINS_PER_POSITION);

    // Read liquidity values
    let mut total_value: u64 = 0;
    let mut bin_values = [0u64; 64];
    for i in 0..width {
        let lx_off = 80 + i * 8;
        let ly_off = 592 + i * 8;
        let lx = u64::from_le_bytes(data[lx_off..lx_off + 8].try_into().unwrap());
        let ly = u64::from_le_bytes(data[ly_off..ly_off + 8].try_into().unwrap());
        bin_values[i] = lx.saturating_add(ly);
        total_value = total_value.saturating_add(bin_values[i]);
    }

    drop(data); // Release borrow before realloc

    // Realloc the account
    let position_account = position_info.to_account_info();
    let owner_account = ctx.accounts.owner.to_account_info();

    // Calculate additional rent needed
    let rent = Rent::get()?;
    let new_rent = rent.minimum_balance(NEW_POSITION_SIZE);
    let old_rent = rent.minimum_balance(OLD_POSITION_SIZE);
    let rent_diff = new_rent.saturating_sub(old_rent);

    // Transfer additional rent from owner
    if rent_diff > 0 {
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                system_program::Transfer {
                    from: owner_account.clone(),
                    to: position_account.clone(),
                },
            ),
            rent_diff,
        )?;
    }

    // Realloc
    position_account.realloc(NEW_POSITION_SIZE, true)?;

    // Now write the new fields into the extended area
    let mut data = position_account.try_borrow_mut_data()?;

    // shares_per_bin at offset 3168 (after discriminator: D+3168 = 3176)
    // But our offsets include discriminator, so:
    // shares_per_bin starts at byte 3176 in the account data
    let shares_offset = 8 + 3168; // D + old struct end
    for i in 0..width {
        let val = bin_values[i];
        data[shares_offset + i * 8..shares_offset + i * 8 + 8]
            .copy_from_slice(&val.to_le_bytes());
    }

    // distribution_weights at offset 3168+512 = 3680 from struct start = D+3680
    let weights_offset = 8 + 3680;
    let weight_center = MAX_BINS_PER_POSITION / 2; // 32
    let bin_center = (lower_bin_id + upper_bin_id) / 2;
    let pool = ctx.accounts.pool.load()?;
    let _active_bin = pool.active_bin_id;
    drop(pool);

    if total_value > 0 {
        let mut weight_sum: u16 = 0;
        let mut last_nonzero_widx: Option<usize> = None;

        for i in 0..width {
            if bin_values[i] == 0 {
                continue;
            }
            let bin_id = lower_bin_id + i as i32;
            let widx = ((bin_id - bin_center) as isize + weight_center as isize) as usize;
            if widx >= MAX_BINS_PER_POSITION {
                continue;
            }

            let w = ((bin_values[i] as u128 * 10_000) / total_value as u128) as u16;
            let w = if w == 0 { 1 } else { w };

            data[weights_offset + widx * 2..weights_offset + widx * 2 + 2]
                .copy_from_slice(&w.to_le_bytes());
            weight_sum = weight_sum.saturating_add(w);
            last_nonzero_widx = Some(widx);
        }

        // Fix rounding
        if let Some(widx) = last_nonzero_widx {
            if weight_sum != 10000 {
                let current = u16::from_le_bytes(
                    data[weights_offset + widx * 2..weights_offset + widx * 2 + 2]
                        .try_into()
                        .unwrap(),
                );
                let adjusted = if weight_sum < 10000 {
                    current.saturating_add(10000 - weight_sum)
                } else {
                    current.saturating_sub(weight_sum - 10000)
                };
                data[weights_offset + widx * 2..weights_offset + widx * 2 + 2]
                    .copy_from_slice(&adjusted.to_le_bytes());
            }
        }
    }

    // center_bin_id at offset D+3808
    let center_offset = 8 + 3808;
    data[center_offset..center_offset + 4].copy_from_slice(&bin_center.to_le_bytes());

    drop(data);

    emit!(PositionMigrated {
        position: ctx.accounts.position.key(),
        owner: ctx.accounts.owner.key(),
        old_size: OLD_POSITION_SIZE as u32,
        new_size: NEW_POSITION_SIZE as u32,
        center_bin_id: bin_center,
    });

    Ok(())
}

/// Emitted when a position is migrated to v2 layout.
#[event]
pub struct PositionMigrated {
    pub position: Pubkey,
    pub owner: Pubkey,
    pub old_size: u32,
    pub new_size: u32,
    pub center_bin_id: i32,
}
