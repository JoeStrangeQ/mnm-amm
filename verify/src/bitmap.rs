/// O(1) bitmap operations for the TickMap.
///
/// The TickMap uses [u64; 14] = 896 bits. Each bit represents a bin.
/// All operations use hardware intrinsics (leading_zeros/trailing_zeros)
/// for constant-time performance.

/// Set a bit in the bitmap (mark a bin as active).
pub fn set_bit(bitmap: &mut [u64; 14], bit_index: u32) {
    let word_index = (bit_index / 64) as usize;
    let bit_offset = bit_index % 64;
    if word_index < 14 {
        bitmap[word_index] |= 1u64 << bit_offset;
    }
}

/// Clear a bit in the bitmap (mark a bin as inactive).
pub fn clear_bit(bitmap: &mut [u64; 14], bit_index: u32) {
    let word_index = (bit_index / 64) as usize;
    let bit_offset = bit_index % 64;
    if word_index < 14 {
        bitmap[word_index] &= !(1u64 << bit_offset);
    }
}

/// Check if a bit is set.
pub fn is_set(bitmap: &[u64; 14], bit_index: u32) -> bool {
    let word_index = (bit_index / 64) as usize;
    let bit_offset = bit_index % 64;
    if word_index < 14 {
        (bitmap[word_index] >> bit_offset) & 1 == 1
    } else {
        false
    }
}

/// Find the next set bit starting from `from` in the given direction.
/// direction = true means search right (increasing), false means search left (decreasing).
/// Returns None if no set bit is found.
///
/// Uses leading_zeros/trailing_zeros for O(1) per-word search.
/// Max 14 words = constant-time bounded.
pub fn next_set_bit(bitmap: &[u64; 14], from: u32, direction: bool) -> Option<u32> {
    if direction {
        // Search right (increasing bit index)
        let word_index = (from / 64) as usize;
        let bit_offset = from % 64;

        // Check current word (mask out bits below `from`)
        if word_index < 14 {
            let masked = bitmap[word_index] & (!0u64 << bit_offset);
            if masked != 0 {
                return Some(word_index as u32 * 64 + masked.trailing_zeros());
            }
        }

        // Check subsequent words
        for i in (word_index + 1)..14 {
            if bitmap[i] != 0 {
                return Some(i as u32 * 64 + bitmap[i].trailing_zeros());
            }
        }
        None
    } else {
        // Search left (decreasing bit index)
        let word_index = (from / 64) as usize;
        let bit_offset = from % 64;

        // Check current word (mask out bits above `from`)
        if word_index < 14 {
            let mask = if bit_offset == 63 {
                !0u64
            } else {
                (1u64 << (bit_offset + 1)) - 1
            };
            let masked = bitmap[word_index] & mask;
            if masked != 0 {
                return Some(word_index as u32 * 64 + 63 - masked.leading_zeros());
            }
        }

        // Check preceding words
        if word_index > 0 {
            for i in (0..word_index).rev() {
                if bitmap[i] != 0 {
                    return Some(i as u32 * 64 + 63 - bitmap[i].leading_zeros());
                }
            }
        }
        None
    }
}

/// Count total set bits in the bitmap.
pub fn popcount(bitmap: &[u64; 14]) -> u32 {
    let mut count = 0u32;
    for i in 0..14 {
        count += bitmap[i].count_ones();
    }
    count
}

// =============================================================================
// u64-level bitmap helpers for BinArray.active_bins (H-03 fix)
// =============================================================================
// Each BinArray has a single u64 with 64 bits mapping 1:1 to its 64 bins.
// No aliasing — bit i always corresponds to bins[i].

/// Set bit `index` in a u64 bitmap.
pub fn set_bit_u64(bitmap: &mut u64, index: u32) {
    if index < 64 {
        *bitmap |= 1u64 << index;
    }
}

/// Clear bit `index` in a u64 bitmap.
pub fn clear_bit_u64(bitmap: &mut u64, index: u32) {
    if index < 64 {
        *bitmap &= !(1u64 << index);
    }
}

/// Check if bit `index` is set in a u64 bitmap.
pub fn is_set_u64(bitmap: u64, index: u32) -> bool {
    if index < 64 {
        (bitmap >> index) & 1 == 1
    } else {
        false
    }
}

/// Find the next set bit in a u64 bitmap starting from `from` in the given direction.
/// direction = true means search right (increasing), false means search left (decreasing).
/// Returns None if no set bit is found.
pub fn next_set_bit_u64(bitmap: u64, from: u32, direction: bool) -> Option<u32> {
    if from >= 64 {
        return None;
    }
    if direction {
        // Search right (increasing bit index): mask out bits below `from`
        let masked = bitmap & (!0u64 << from);
        if masked != 0 {
            Some(masked.trailing_zeros())
        } else {
            None
        }
    } else {
        // Search left (decreasing bit index): mask out bits above `from`
        let mask = if from == 63 {
            !0u64
        } else {
            (1u64 << (from + 1)) - 1
        };
        let masked = bitmap & mask;
        if masked != 0 {
            Some(63 - masked.leading_zeros())
        } else {
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_set_and_check() {
        let mut bm = [0u64; 14];
        set_bit(&mut bm, 0);
        assert!(is_set(&bm, 0));
        assert!(!is_set(&bm, 1));

        set_bit(&mut bm, 63);
        assert!(is_set(&bm, 63));

        set_bit(&mut bm, 64);
        assert!(is_set(&bm, 64));

        set_bit(&mut bm, 895);
        assert!(is_set(&bm, 895));
    }

    #[test]
    fn test_clear_bit() {
        let mut bm = [0u64; 14];
        set_bit(&mut bm, 100);
        assert!(is_set(&bm, 100));
        clear_bit(&mut bm, 100);
        assert!(!is_set(&bm, 100));
    }

    #[test]
    fn test_next_set_bit_right() {
        let mut bm = [0u64; 14];
        set_bit(&mut bm, 10);
        set_bit(&mut bm, 200);
        set_bit(&mut bm, 500);

        assert_eq!(next_set_bit(&bm, 0, true), Some(10));
        assert_eq!(next_set_bit(&bm, 10, true), Some(10));
        assert_eq!(next_set_bit(&bm, 11, true), Some(200));
        assert_eq!(next_set_bit(&bm, 501, true), None);
    }

    #[test]
    fn test_next_set_bit_left() {
        let mut bm = [0u64; 14];
        set_bit(&mut bm, 10);
        set_bit(&mut bm, 200);
        set_bit(&mut bm, 500);

        assert_eq!(next_set_bit(&bm, 895, false), Some(500));
        assert_eq!(next_set_bit(&bm, 500, false), Some(500));
        assert_eq!(next_set_bit(&bm, 499, false), Some(200));
        assert_eq!(next_set_bit(&bm, 9, false), None);
    }

    #[test]
    fn test_popcount() {
        let mut bm = [0u64; 14];
        assert_eq!(popcount(&bm), 0);
        set_bit(&mut bm, 0);
        set_bit(&mut bm, 100);
        set_bit(&mut bm, 895);
        assert_eq!(popcount(&bm), 3);
    }

    #[test]
    fn test_out_of_bounds() {
        let mut bm = [0u64; 14];
        // bit_index 896+ should be safely ignored
        set_bit(&mut bm, 896);
        assert!(!is_set(&bm, 896));
        assert_eq!(popcount(&bm), 0);
    }

    // =========================================================================
    // u64 bitmap tests
    // =========================================================================

    #[test]
    fn test_u64_set_and_check() {
        let mut bm: u64 = 0;
        set_bit_u64(&mut bm, 0);
        assert!(is_set_u64(bm, 0));
        assert!(!is_set_u64(bm, 1));

        set_bit_u64(&mut bm, 63);
        assert!(is_set_u64(bm, 63));

        // Out of bounds should be safe no-op
        set_bit_u64(&mut bm, 64);
        assert!(!is_set_u64(bm, 64));
    }

    #[test]
    fn test_u64_clear_bit() {
        let mut bm: u64 = 0;
        set_bit_u64(&mut bm, 10);
        assert!(is_set_u64(bm, 10));
        clear_bit_u64(&mut bm, 10);
        assert!(!is_set_u64(bm, 10));
    }

    #[test]
    fn test_u64_next_set_bit_right() {
        let mut bm: u64 = 0;
        set_bit_u64(&mut bm, 5);
        set_bit_u64(&mut bm, 20);
        set_bit_u64(&mut bm, 63);

        assert_eq!(next_set_bit_u64(bm, 0, true), Some(5));
        assert_eq!(next_set_bit_u64(bm, 5, true), Some(5));
        assert_eq!(next_set_bit_u64(bm, 6, true), Some(20));
        assert_eq!(next_set_bit_u64(bm, 21, true), Some(63));
        assert_eq!(next_set_bit_u64(bm, 63, true), Some(63));
    }

    #[test]
    fn test_u64_next_set_bit_left() {
        let mut bm: u64 = 0;
        set_bit_u64(&mut bm, 5);
        set_bit_u64(&mut bm, 20);
        set_bit_u64(&mut bm, 63);

        assert_eq!(next_set_bit_u64(bm, 63, false), Some(63));
        assert_eq!(next_set_bit_u64(bm, 62, false), Some(20));
        assert_eq!(next_set_bit_u64(bm, 20, false), Some(20));
        assert_eq!(next_set_bit_u64(bm, 19, false), Some(5));
        assert_eq!(next_set_bit_u64(bm, 4, false), None);
    }

    #[test]
    fn test_u64_next_set_bit_empty() {
        let bm: u64 = 0;
        assert_eq!(next_set_bit_u64(bm, 0, true), None);
        assert_eq!(next_set_bit_u64(bm, 63, false), None);
    }

    #[test]
    fn test_u64_next_set_bit_full() {
        let bm: u64 = !0u64;
        assert_eq!(next_set_bit_u64(bm, 0, true), Some(0));
        assert_eq!(next_set_bit_u64(bm, 32, true), Some(32));
        assert_eq!(next_set_bit_u64(bm, 63, false), Some(63));
        assert_eq!(next_set_bit_u64(bm, 0, false), Some(0));
    }
}

#[cfg(kani)]
mod kani_proofs {
    use super::*;

    #[kani::proof]
    fn verify_set_bit_read_back() {
        let mut bitmap = [0u64; 14];
        let bit_index: u32 = kani::any();
        kani::assume(bit_index < 896);
        set_bit(&mut bitmap, bit_index);
        assert!(is_set(&bitmap, bit_index));
    }

    #[kani::proof]
    fn verify_next_set_bit_single_bit() {
        let mut bitmap = [0u64; 14];
        let bit_index: u32 = kani::any();
        kani::assume(bit_index < 896);
        set_bit(&mut bitmap, bit_index);
        let found_right = next_set_bit(&bitmap, 0, true);
        let found_left = next_set_bit(&bitmap, 895, false);
        assert!(found_right == Some(bit_index));
        assert!(found_left == Some(bit_index));
    }

    #[kani::proof]
    fn verify_clear_bit_correctness() {
        let mut bitmap = [0u64; 14];
        let bit_index: u32 = kani::any();
        kani::assume(bit_index < 896);
        set_bit(&mut bitmap, bit_index);
        clear_bit(&mut bitmap, bit_index);
        assert!(!is_set(&bitmap, bit_index));
    }

    #[kani::proof]
    fn verify_u64_set_bit_read_back() {
        let mut bitmap: u64 = 0;
        let bit_index: u32 = kani::any();
        kani::assume(bit_index < 64);
        set_bit_u64(&mut bitmap, bit_index);
        assert!(is_set_u64(bitmap, bit_index));
    }
}
