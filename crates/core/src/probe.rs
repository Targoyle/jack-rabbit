//! 階層ビルドの導通確認用の処理。
//!
//! 実処理ではない。
//! 「スカラー実装を正とし、SIMD 実装を cfg で差し替え、結果を突き合わせる」という書き方の見本を兼ねる。
//! 突き合わせは `src/wasm/core.test.ts` が、階層ごとの wasm に対して行う。

/// バイト列の総和（u32 で折り返す）。スカラー実装で、これを正とする。
pub fn sum_bytes_scalar(data: &[u8]) -> u32 {
    data.iter()
        .fold(0u32, |acc, &b| acc.wrapping_add(u32::from(b)))
}

/// バイト列の総和（u32 で折り返す）。有効なターゲット機能に合う実装を選ぶ。
pub fn sum_bytes(data: &[u8]) -> u32 {
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    {
        simd128::sum_bytes(data)
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    {
        sum_bytes_scalar(data)
    }
}

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
mod simd128 {
    use core::arch::wasm32::{
        u16x8_extadd_pairwise_u8x16, u32x4_add, u32x4_extadd_pairwise_u16x8, u32x4_extract_lane,
        u32x4_splat, v128, v128_load,
    };

    pub fn sum_bytes(data: &[u8]) -> u32 {
        let mut acc = u32x4_splat(0);
        let mut chunks = data.chunks_exact(16);
        for chunk in &mut chunks {
            // SAFETY: chunk はちょうど 16 バイトあり、v128_load はアラインメントを要求しない。
            let v = unsafe { v128_load(chunk.as_ptr().cast::<v128>()) };
            // u8 × 16 を隣どうしで足して u16 × 8 に、さらに u32 × 4 に広げてから累積する。
            let widened = u32x4_extadd_pairwise_u16x8(u16x8_extadd_pairwise_u8x16(v));
            acc = u32x4_add(acc, widened);
        }
        let mut total = u32x4_extract_lane::<0>(acc)
            .wrapping_add(u32x4_extract_lane::<1>(acc))
            .wrapping_add(u32x4_extract_lane::<2>(acc))
            .wrapping_add(u32x4_extract_lane::<3>(acc));
        for &b in chunks.remainder() {
            total = total.wrapping_add(u32::from(b));
        }
        total
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sum_of_all_byte_values() {
        let data: Vec<u8> = (0..=255u8).collect();
        assert_eq!(sum_bytes_scalar(&data), 32_640);
    }

    #[test]
    fn selected_implementation_matches_scalar() {
        let data: Vec<u8> = (0..=255u8).cycle().take(1_003).collect();
        for len in [0, 1, 15, 16, 17, 255, 1_003] {
            assert_eq!(sum_bytes(&data[..len]), sum_bytes_scalar(&data[..len]));
        }
    }
}
