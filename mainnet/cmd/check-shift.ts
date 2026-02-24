import { Connection, PublicKey } from '@solana/web3.js';

const RPC = 'https://mnm-solanam-f41a.mainnet.rpcpool.com/b2c7e0db-0000-472e-9b1d-87261a99acea';
const POOL = new PublicKey('6RpxdmSgw3Shm8hsRfvZXQNBhTiyJ6YKssN36A5w4xdk');
const PROGRAM_ID = new PublicKey('MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5');
const WALLET = new PublicKey('2CCtia1gzakSqQjF1APUbVPh4L3CW7XKCGjyVjgiNuzw');

const D = 8; // discriminator

async function main() {
  const conn = new Connection(RPC);
  
  const poolAcct = await conn.getAccountInfo(POOL);
  if (!poolAcct) { console.log('Pool not found'); return; }
  const pd = poolAcct.data;
  
  const activeBinId = pd.readInt32LE(D + 160);
  const binStep = pd.readUInt16LE(D + 164);
  const totalLiqX = pd.readBigUInt64LE(D + 176);
  const totalLiqY = pd.readBigUInt64LE(D + 184);
  const shiftEnabled = pd.readUInt8(D + 248);
  const shiftDefaultMode = pd.readUInt8(D + 249);
  const maxShiftBins = pd.readUInt8(D + 250);
  
  console.log('=== POOL STATE ===');
  console.log('Active bin ID:', activeBinId);
  console.log('Bin step:', binStep);
  console.log('Total liq X:', totalLiqX.toString());
  console.log('Total liq Y:', totalLiqY.toString());
  console.log('shift_enabled:', shiftEnabled);
  console.log('shift_default_mode:', shiftDefaultMode);
  console.log('max_shift_bins:', maxShiftBins);

  // Position layout: D(8) + owner(32) + pool(32) + lower_bin_id(4) + upper_bin_id(4) + bump(1) + pad(7) = 88
  // liquidity_x[64] at D+80 = 88... 
  // Actually: struct offset 0=owner(32), 32=pool(32), 64=lower(4), 68=upper(4), 72=bump(1), 73=pad(7)=80
  // 80: liquidity_x[64] (512), 592: liquidity_y[64] (512)
  // ...shift_mode at struct offset 3160 or 3161?
  // Let me check position.rs
  
  const positions = await conn.getProgramAccounts(PROGRAM_ID, {
    filters: [
      { dataSize: 8 + 3816 },
      { memcmp: { offset: D, bytes: WALLET.toBase58() } },
      { memcmp: { offset: D + 32, bytes: POOL.toBase58() } },
    ]
  });
  
  console.log(`\n=== ${positions.length} POSITIONS ===`);
  for (const pos of positions) {
    const d = pos.account.data;
    const lowerBin = d.readInt32LE(D + 64);
    const upperBin = d.readInt32LE(D + 68);
    
    // Position struct: check state/position.rs for exact layout
    // owner(32) + pool(32) + lower(4) + upper(4) + bump(1) + pad(7) = 80
    // liquidity_x: [u64; 64] at 80, size 512
    // liquidity_y: [u64; 64] at 592, size 512
    // Then more fields... need to check
    
    const numBins = upperBin - lowerBin + 1;
    console.log(`\nPosition: ${pos.pubkey.toBase58()}`);
    console.log(`  bins: ${lowerBin} to ${upperBin} (${numBins} bins)`);
    
    // Read shift_mode - need exact offset from position.rs
    // Let me read it from near the end
    const accountSize = d.length;
    // Try reading shift_mode from various likely offsets
    console.log(`  account size: ${accountSize}`);
    
    for (let i = 0; i < Math.min(numBins, 64); i++) {
      const lx = d.readBigUInt64LE(D + 80 + i * 8);
      const ly = d.readBigUInt64LE(D + 80 + 512 + i * 8);
      if (lx > 0n || ly > 0n) {
        console.log(`  bin[${i}] id=${lowerBin + i}: liq_x=${lx} liq_y=${ly}${lowerBin + i === activeBinId ? ' <<<ACTIVE' : ''}`);
      }
    }
  }

  // Check bin arrays
  const divEuclid = (a: number, b: number) => {
    const q = Math.trunc(a / b);
    return (a % b < 0) ? q - 1 : q;
  };
  const targetIdx = divEuclid(activeBinId, 64);
  
  console.log(`\n=== BIN ARRAYS (around active bin ${activeBinId}, array ${targetIdx}) ===`);
  
  for (const idx of [targetIdx - 1, targetIdx, targetIdx + 1]) {
    const buf = Buffer.alloc(8);
    buf.writeBigInt64LE(BigInt(idx));
    const [pda] = PublicKey.findProgramAddressSync(
      [Buffer.from('bin_array'), POOL.toBuffer(), buf],
      PROGRAM_ID
    );
    const acct = await conn.getAccountInfo(pda);
    if (!acct) continue;
    
    const d = acct.data;
    const storedIdx = d.readInt32LE(D + 32);
    // bins start at D + 40, each 64 bytes
    // active_bins bitmap at D + 40 + 64*64 = D + 4136
    const activeBitmap = d.readBigUInt64LE(D + 40 + 64 * 64);
    
    console.log(`\nBinArray[${storedIdx}] bitmap: 0x${activeBitmap.toString(16)}`);
    
    let found = 0;
    for (let i = 0; i < 64; i++) {
      const off = D + 40 + i * 64;
      const lx = d.readBigUInt64LE(off);
      const ly = d.readBigUInt64LE(off + 8);
      const shiftX = d.readBigUInt64LE(off + 48);
      const shiftY = d.readBigUInt64LE(off + 56);
      const binId = storedIdx * 64 + i;
      if (lx > 0n || ly > 0n || shiftX > 0n || shiftY > 0n) {
        const tag = binId === activeBinId ? ' <<<ACTIVE' : '';
        console.log(`  bin ${binId}: liq=(${lx}, ${ly}) shift=(${shiftX}, ${shiftY})${tag}`);
        found++;
      }
    }
    if (found === 0) console.log('  (all empty)');
  }
}

main().catch(console.error);
