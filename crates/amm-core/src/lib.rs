//! MnM DLMM core quote engine.
//!
//! Pure math + account layout types. Zero Solana SDK dependencies.
//! Used by aggregator adapters (Jupiter, etc.) and the REST quote API.

pub mod math;
pub mod state;
pub mod quote;

pub use quote::{QuoteInput, QuoteOutput, SwapDirection, simulate_swap};
