//! MnM DLMM REST Quote API.
//!
//! Universal aggregator integration endpoint.
//! Any aggregator (Jupiter, Prism, etc.) can call:
//!
//!   GET  /quote?inputMint=...&outputMint=...&amount=...
//!   GET  /swap?...same params...&slippageBps=50
//!   GET  /pools
//!   GET  /pool/:address
//!
//! The response format follows Jupiter's V6 API conventions for easy adoption,
//! but the service is aggregator-agnostic.

pub mod routes;
pub mod rpc;
