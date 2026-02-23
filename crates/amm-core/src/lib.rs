//! MnM DLMM core quote engine.
//!
//! Pure math + account layout types. Zero Solana SDK dependencies.
//! Used by aggregator adapters (Jupiter, etc.) and the REST quote API.

pub mod math;
pub mod quote;
pub mod state;

pub use quote::{simulate_swap, QuoteInput, QuoteOutput, SwapDirection};
