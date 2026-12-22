//! nsec（NIP-19 の秘密鍵）の復号。

use jack_rabbit_bech32::{char_value, hrp_expand, polymod};
use zeroize::Zeroizing;

/// nsec の文字列を復号して、32 バイトの秘密鍵を返す。
///
/// 途中の値にも秘密鍵が含まれるので、どれも解放する前に消す。
pub fn decode_nsec(input: &[u8]) -> Option<Zeroizing<[u8; 32]>> {
    const HRP: &[u8] = b"nsec";
    const DATA_WORDS: usize = 52;
    const CHECKSUM_WORDS: usize = 6;

    if input.len() != HRP.len() + 1 + DATA_WORDS + CHECKSUM_WORDS {
        return None;
    }
    if input.iter().any(u8::is_ascii_lowercase) && input.iter().any(u8::is_ascii_uppercase) {
        return None;
    }
    let (hrp, rest) = input.split_at(HRP.len());
    if !hrp.eq_ignore_ascii_case(HRP) || rest[0] != b'1' {
        return None;
    }
    // 途中で確保し直すと古い領域が消されずに残るので、必要な長さを先に確保する。
    let mut words = Zeroizing::new(Vec::with_capacity(DATA_WORDS + CHECKSUM_WORDS));
    for b in &rest[1..] {
        words.push(char_value(b.to_ascii_lowercase())?);
    }
    if polymod(hrp_expand(HRP).chain(words.iter().copied())) != 1 {
        return None;
    }
    // 52 語は 260 ビットで、32 バイトと余りの 4 ビットになる。
    // 共有の `from_words` は、失敗するとバッファを消さずに解放するので、消去されるバッファへ直接書く。
    let mut key = Zeroizing::new([0u8; 32]);
    let (mut acc, mut bits, mut filled) = (0u32, 0u32, 0usize);
    for &word in &words[..DATA_WORDS] {
        acc = (acc << 5) | word;
        bits += 5;
        if bits >= 8 {
            bits -= 8;
            key[filled] = (acc >> bits) as u8;
            filled += 1;
            acc &= (1u32 << bits) - 1;
        }
    }
    // 余りのビットが 0 でない文字列は、nostr-tools と同じく受け付けない。
    if acc != 0 {
        return None;
    }
    Some(key)
}

/// テスト用の bech32 の符号化。テスト用の鍵の文字列をソースに書かないために使う。
#[cfg(test)]
pub fn encode_for_test(hrp: &str, data: &[u8]) -> String {
    encode_words_for_test(hrp, &words_for_test(data))
}

#[cfg(test)]
fn words_for_test(data: &[u8]) -> Vec<u32> {
    let mut words = Vec::new();
    let (mut acc, mut bits) = (0u32, 0u32);
    for &b in data {
        acc = ((acc << 8) | u32::from(b)) & 0xfff;
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            words.push((acc >> bits) & 31);
        }
    }
    if bits > 0 {
        words.push((acc << (5 - bits)) & 31);
    }
    words
}

#[cfg(test)]
fn encode_words_for_test(hrp: &str, words: &[u32]) -> String {
    let checksum = polymod(
        hrp_expand(hrp.as_bytes())
            .chain(words.iter().copied())
            .chain([0; 6]),
    ) ^ 1;
    let encoded: String = words
        .iter()
        .copied()
        .chain((0..6).map(|i| (checksum >> (5 * (5 - i))) & 31))
        .map(|w| char::from(jack_rabbit_bech32::CHARSET[w as usize]))
        .collect();
    format!("{hrp}1{encoded}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_every_byte_of_the_key() {
        let key: [u8; 32] = std::array::from_fn(|i| (i * 73 + 41) as u8);
        let nsec = encode_for_test("nsec", &key);
        assert_eq!(decode_nsec(nsec.as_bytes()).as_deref(), Some(&key));
    }

    /// チェックサムは正しいが、最後の文字に、鍵のどのバイトにも属さないビットが立っている。
    #[test]
    fn rejects_padding_bits_that_are_not_zero() {
        let mut words = words_for_test(&[0x11; 32]);
        for bit in 0..4 {
            let last = words.len() - 1;
            words[last] ^= 1 << bit;
            let nsec = encode_words_for_test("nsec", &words);
            assert!(decode_nsec(nsec.as_bytes()).is_none(), "bit {bit}");
            words[last] ^= 1 << bit;
        }
        let nsec = encode_words_for_test("nsec", &words);
        assert!(decode_nsec(nsec.as_bytes()).is_some());
    }
}
