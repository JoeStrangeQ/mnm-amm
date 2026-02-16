//! HTTP route handlers.

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::Json,
    routing::get,
    Router,
};
use mnm_amm_core::quote::{QuoteInput, SwapDirection, simulate_swap_multi};
use mnm_amm_core::state::PoolState;
use mnm_amm_cpi::{self, SwapAccounts, SwapArgs};
use serde::{Deserialize, Serialize};
use solana_client::nonblocking::rpc_client::RpcClient;
use solana_sdk::pubkey::Pubkey;
use std::str::FromStr;
use std::sync::Arc;

use crate::rpc;

pub struct AppState {
    pub rpc: RpcClient,
}

pub fn router(state: Arc<AppState>) -> Router {
    Router::new()
        .route("/quote", get(handle_quote))
        .route("/swap", get(handle_swap))
        .route("/pools", get(handle_pools))
        .route("/pool/{address}", get(handle_pool))
        .route("/health", get(|| async { "ok" }))
        .with_state(state)
}

// ─── Request / Response types ───────────────────────────────────────────────

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuoteQuery {
    pub input_mint: String,
    pub output_mint: String,
    pub amount: u64,
    pub pool: Option<String>,
    pub slippage_bps: Option<u16>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuoteResponse {
    pub input_mint: String,
    pub output_mint: String,
    pub in_amount: String,
    pub out_amount: String,
    pub fee_amount: String,
    pub fee_pct: f64,
    pub not_enough_liquidity: bool,
    pub active_bin_after: i32,
    pub pool: String,
    pub price_impact_pct: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SwapResponse {
    pub quote: QuoteResponse,
    /// The swap instruction with all pool-side accounts resolved.
    /// Caller MUST replace accounts at indices 7 (user_token_in),
    /// 8 (user_token_out), and 9 (user/signer) with their own.
    pub swap_instruction: InstructionResponse,
    /// Indices into swap_instruction.accounts that the caller must fill.
    pub caller_fill_indices: Vec<usize>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstructionResponse {
    pub program_id: String,
    pub accounts: Vec<AccountMetaResponse>,
    pub data: String, // base64
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountMetaResponse {
    pub pubkey: String,
    pub is_signer: bool,
    pub is_writable: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PoolResponse {
    pub address: String,
    pub token_mint_x: String,
    pub token_mint_y: String,
    pub active_bin_id: i32,
    pub bin_step: u16,
    pub lp_fee_bps: u16,
    pub protocol_fee_bps: u16,
    pub total_liquidity_x: String,
    pub total_liquidity_y: String,
    pub is_paused: bool,
}

fn pubkey_from_bytes(bytes: &[u8; 32]) -> Pubkey { Pubkey::from(*bytes) }
fn pk_str(bytes: &[u8; 32]) -> String { Pubkey::from(*bytes).to_string() }

fn pool_to_response(address: &Pubkey, pool: &PoolState) -> PoolResponse {
    PoolResponse {
        address: address.to_string(),
        token_mint_x: pk_str(&pool.token_mint_x),
        token_mint_y: pk_str(&pool.token_mint_y),
        active_bin_id: pool.active_bin_id,
        bin_step: pool.bin_step,
        lp_fee_bps: pool.lp_fee_bps,
        protocol_fee_bps: pool.protocol_fee_bps,
        total_liquidity_x: pool.total_liquidity_x.to_string(),
        total_liquidity_y: pool.total_liquidity_y.to_string(),
        is_paused: pool.is_paused != 0,
    }
}

// ─── Handlers ───────────────────────────────────────────────────────────────

async fn handle_quote(
    State(state): State<Arc<AppState>>,
    Query(q): Query<QuoteQuery>,
) -> Result<Json<QuoteResponse>, (StatusCode, String)> {
    let pool_addr = match &q.pool {
        Some(p) => Pubkey::from_str(p).map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?,
        None => return Err((StatusCode::BAD_REQUEST, "pool address required".into())),
    };

    let info = rpc::fetch_pool(&state.rpc, &pool_addr).await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    let input_mint = Pubkey::from_str(&q.input_mint)
        .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;

    let direction = if input_mint == pubkey_from_bytes(&info.state.token_mint_x) {
        SwapDirection::XtoY
    } else {
        SwapDirection::YtoX
    };

    let input = QuoteInput { amount_in: q.amount, direction };
    let arrays = info.all_bin_arrays();
    let output = simulate_swap_multi(&info.state, &arrays, &input)
        .ok_or_else(|| (StatusCode::BAD_REQUEST, "Bin array mismatch".into()))?;

    Ok(Json(QuoteResponse {
        input_mint: q.input_mint,
        output_mint: q.output_mint,
        in_amount: output.in_amount.to_string(),
        out_amount: output.out_amount.to_string(),
        fee_amount: output.fee_amount.to_string(),
        fee_pct: output.fee_pct,
        not_enough_liquidity: output.not_enough_liquidity,
        active_bin_after: output.final_active_bin,
        pool: pool_addr.to_string(),
        price_impact_pct: 0.0,
    }))
}

async fn handle_swap(
    State(state): State<Arc<AppState>>,
    Query(q): Query<QuoteQuery>,
) -> Result<Json<SwapResponse>, (StatusCode, String)> {
    let pool_addr = match &q.pool {
        Some(p) => Pubkey::from_str(p).map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?,
        None => return Err((StatusCode::BAD_REQUEST, "pool address required".into())),
    };

    let info = rpc::fetch_pool(&state.rpc, &pool_addr).await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    let input_mint = Pubkey::from_str(&q.input_mint)
        .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;

    let swap_x_to_y = input_mint == pubkey_from_bytes(&info.state.token_mint_x);
    let direction = if swap_x_to_y { SwapDirection::XtoY } else { SwapDirection::YtoX };

    let input = QuoteInput { amount_in: q.amount, direction };
    let arrays = info.all_bin_arrays();
    let output = simulate_swap_multi(&info.state, &arrays, &input)
        .ok_or_else(|| (StatusCode::BAD_REQUEST, "Bin array mismatch".into()))?;

    let slippage_bps = q.slippage_bps.unwrap_or(50);
    let min_out = output.out_amount
        .saturating_sub((output.out_amount as u128 * slippage_bps as u128 / 10000) as u64);

    // Build the swap instruction
    let accounts = SwapAccounts {
        pool: pool_addr,
        tick_map: info.tick_map_address,
        bin_array: info.bin_array_address,
        token_mint_x: pubkey_from_bytes(&info.state.token_mint_x),
        token_mint_y: pubkey_from_bytes(&info.state.token_mint_y),
        token_vault_x: info.vault_x,
        token_vault_y: info.vault_y,
        // Placeholder — caller fills these with their token accounts
        user_token_in: Pubkey::default(),
        user_token_out: Pubkey::default(),
        user: Pubkey::default(),
        token_program_in: pubkey_from_bytes(if swap_x_to_y {
            &info.state.token_program_x
        } else {
            &info.state.token_program_y
        }),
        token_program_out: pubkey_from_bytes(if swap_x_to_y {
            &info.state.token_program_y
        } else {
            &info.state.token_program_x
        }),
    };

    let args = SwapArgs {
        amount_in: q.amount,
        min_amount_out: min_out,
        swap_x_to_y,
    };

    let ix = mnm_amm_cpi::swap_instruction(&accounts, &args);

    let ix_response = InstructionResponse {
        program_id: ix.program_id.to_string(),
        accounts: ix.accounts.iter().map(|a| AccountMetaResponse {
            pubkey: a.pubkey.to_string(),
            is_signer: a.is_signer,
            is_writable: a.is_writable,
        }).collect(),
        data: base64::Engine::encode(&base64::engine::general_purpose::STANDARD, &ix.data),
    };

    Ok(Json(SwapResponse {
        caller_fill_indices: vec![7, 8, 9], // user_token_in, user_token_out, user
        quote: QuoteResponse {
            input_mint: q.input_mint,
            output_mint: q.output_mint,
            in_amount: output.in_amount.to_string(),
            out_amount: output.out_amount.to_string(),
            fee_amount: output.fee_amount.to_string(),
            fee_pct: output.fee_pct,
            not_enough_liquidity: output.not_enough_liquidity,
            active_bin_after: output.final_active_bin,
            pool: pool_addr.to_string(),
            price_impact_pct: 0.0,
        },
        swap_instruction: ix_response,
    }))
}

async fn handle_pools(
    State(state): State<Arc<AppState>>,
) -> Result<Json<Vec<PoolResponse>>, (StatusCode, String)> {
    let pools = rpc::fetch_all_pools(&state.rpc).await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    Ok(Json(pools.iter().map(|(addr, pool)| pool_to_response(addr, pool)).collect()))
}

async fn handle_pool(
    State(state): State<Arc<AppState>>,
    Path(address): Path<String>,
) -> Result<Json<PoolResponse>, (StatusCode, String)> {
    let pool_addr = Pubkey::from_str(&address)
        .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;

    let info = rpc::fetch_pool(&state.rpc, &pool_addr).await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    Ok(Json(pool_to_response(&pool_addr, &info.state)))
}
