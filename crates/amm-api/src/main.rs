//! MnM DLMM Quote API server.
//!
//! Usage:
//!   MNM_RPC_URL=https://api.mainnet-beta.solana.com cargo run -p mnm-amm-api
//!   MNM_RPC_URL=https://api.devnet.solana.com MNM_PORT=3000 cargo run -p mnm-amm-api

use mnm_amm_api::routes;
use solana_client::nonblocking::rpc_client::RpcClient;
use std::sync::Arc;
use tower_http::cors::CorsLayer;
use tracing_subscriber;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt::init();

    let rpc_url = std::env::var("MNM_RPC_URL")
        .unwrap_or_else(|_| "https://api.devnet.solana.com".into());
    let port: u16 = std::env::var("MNM_PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(3080);

    let rpc = RpcClient::new(rpc_url.clone());
    let state = Arc::new(routes::AppState { rpc });

    let app = routes::router(state)
        .layer(CorsLayer::permissive());

    let addr = format!("0.0.0.0:{port}");
    tracing::info!("MnM Quote API listening on {addr} (RPC: {rpc_url})");

    let listener = tokio::net::TcpListener::bind(&addr).await.unwrap();
    axum::serve(listener, app).await.unwrap();
}
