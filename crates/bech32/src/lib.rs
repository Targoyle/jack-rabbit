//! bech32 の符号化の部品。
//!
//! 投稿の本文に含まれる NIP-19 の文字列（`crates/core`）と、秘密鍵の nsec（`crates/signer`）の
//! 両方の復号に使う。接頭辞の判定と長さの検査は、使う側が行う。
//!
//! 秘密鍵の復号が使うのは、文字の値とチェックサムの部品だけである。
//! `from_words` は、失敗するとバッファを消さずに解放するので、秘密鍵には使わない（`crates/signer/src/nsec.rs`）。

pub const CHARSET: &[u8; 32] = b"qpzry9x8gf2tvdw0s3jn54khce6mua7l";

pub fn char_value(b: u8) -> Option<u32> {
    CHARSET.iter().position(|&c| c == b).map(|i| i as u32)
}

pub fn polymod(values: impl Iterator<Item = u32>) -> u32 {
    const GEN: [u32; 5] = [
        0x3b6a_57b2,
        0x2650_8e6d,
        0x1ea1_19fa,
        0x3d42_33dd,
        0x2a14_62b3,
    ];
    let mut chk: u32 = 1;
    for v in values {
        let top = chk >> 25;
        chk = ((chk & 0x1ff_ffff) << 5) ^ v;
        for (i, g) in GEN.iter().enumerate() {
            if (top >> i) & 1 == 1 {
                chk ^= g;
            }
        }
    }
    chk
}

pub fn hrp_expand(hrp: &[u8]) -> impl Iterator<Item = u32> + '_ {
    hrp.iter()
        .map(|&c| u32::from(c >> 5))
        .chain(std::iter::once(0))
        .chain(hrp.iter().map(|&c| u32::from(c & 31)))
}

/// 5 ビット単位の列を 8 ビット単位へ変換する。余りのビットが 0 でない場合は失敗する。
pub fn from_words(words: &[u32]) -> Option<Vec<u8>> {
    let mut acc: u32 = 0;
    let mut bits: u32 = 0;
    let mut out = Vec::with_capacity(words.len() * 5 / 8);
    for &w in words {
        acc = (acc << 5) | w;
        bits += 5;
        while bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
        }
        acc &= (1u32 << bits) - 1;
    }
    if bits >= 5 || ((acc << (8 - bits)) & 0xff) != 0 {
        return None;
    }
    Some(out)
}
