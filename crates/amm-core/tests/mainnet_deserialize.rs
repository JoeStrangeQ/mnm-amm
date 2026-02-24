//! Integration test: fetch the real mainnet SOL-USDC pool and deserialize
//! from a deliberately misaligned buffer (reproduces Titan's bytemuck bug).

use std::process::Command;

#[test]
fn deserialize_mainnet_pool_misaligned() {
    // Fetch via RPC JSON-RPC (curl, no solana CLI needed)
    let output = Command::new("curl")
        .args([
            "-s", "-X", "POST",
            "https://mnm-solanam-f41a.mainnet.rpcpool.com/b2c7e0db-0000-472e-9b1d-87261a99acea",
            "-H", "Content-Type: application/json",
            "-d", r#"{"jsonrpc":"2.0","id":1,"method":"getAccountInfo","params":["6RpxdmSgw3Shm8hsRfvZXQNBhTiyJ6YKssN36A5w4xdk",{"encoding":"base64"}]}"#,
        ])
        .output();

    let output = match output {
        Ok(o) if o.status.success() => o,
        _ => {
            eprintln!("Skipping mainnet test (curl unavailable)");
            return;
        }
    };

    let stdout = String::from_utf8_lossy(&output.stdout);
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap();
    let data_b64 = json["result"]["value"]["data"][0]
        .as_str()
        .expect("No account data returned from RPC");

    let data = b64_decode(data_b64);
    println!("Account data length: {} bytes", data.len());

    // === Test 1: Misaligned buffer (reproduces Titan's bug) ===
    let mut misaligned_buf = vec![0u8; data.len() + 1];
    misaligned_buf[1..1 + data.len()].copy_from_slice(&data);
    let misaligned = &misaligned_buf[1..1 + data.len()];

    // Verify the pointer is actually misaligned
    assert_ne!(misaligned.as_ptr() as usize % 16, 0, "Buffer should be misaligned");

    let pool: mnm_amm_core::state::PoolState =
        mnm_amm_core::state::deserialize(misaligned)
            .expect("deserialize failed on MISALIGNED data");

    assert!(pool.bin_step > 0 && pool.bin_step <= 100, "bin_step should be reasonable, got {}", pool.bin_step);
    assert_ne!(pool.active_bin_id, 0, "active_bin_id should be nonzero");

    println!("✅ Mainnet pool deserialized from MISALIGNED buffer");
    println!("   active_bin_id: {}", pool.active_bin_id);
    println!("   bin_step:      {}", pool.bin_step);
    println!("   lp_fee_bps:    {}", pool.lp_fee_bps);
    println!("   protocol_fee:  {}", pool.protocol_fee_bps);

    // === Test 2: Aligned buffer (sanity check) ===
    let pool2: mnm_amm_core::state::PoolState =
        mnm_amm_core::state::deserialize(&data)
            .expect("deserialize failed on aligned data");

    assert_eq!(pool.active_bin_id, pool2.active_bin_id, "misaligned vs aligned mismatch");
    assert_eq!(pool.bin_step, pool2.bin_step, "bin_step mismatch");
    println!("✅ Aligned and misaligned produce identical results");
}

fn b64_decode(input: &str) -> Vec<u8> {
    const T: [u8; 128] = {
        let mut t = [0xFF_u8; 128];
        let mut i = 0u8;
        while i < 26 { t[(b'A' + i) as usize] = i; i += 1; }
        i = 0; while i < 26 { t[(b'a' + i) as usize] = 26 + i; i += 1; }
        i = 0; while i < 10 { t[(b'0' + i) as usize] = 52 + i; i += 1; }
        t[b'+' as usize] = 62; t[b'/' as usize] = 63; t
    };
    let bytes: Vec<u8> = input.bytes().filter(|&b| b != b'=' && b != b'\n').collect();
    let mut out = Vec::with_capacity(bytes.len() * 3 / 4);
    let mut i = 0;
    while i + 3 < bytes.len() {
        let n = ((T[bytes[i] as usize] as u32) << 18)
              | ((T[bytes[i+1] as usize] as u32) << 12)
              | ((T[bytes[i+2] as usize] as u32) << 6)
              |  (T[bytes[i+3] as usize] as u32);
        out.push((n >> 16) as u8);
        out.push((n >> 8) as u8);
        out.push(n as u8);
        i += 4;
    }
    let rem = bytes.len() - i;
    if rem >= 2 {
        let a = T[bytes[i] as usize] as u32;
        let b = T[bytes[i+1] as usize] as u32;
        out.push(((a << 2) | (b >> 4)) as u8);
        if rem >= 3 {
            let c = T[bytes[i+2] as usize] as u32;
            out.push((((b & 0xF) << 4) | (c >> 2)) as u8);
        }
    }
    out
}
