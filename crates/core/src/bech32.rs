//! NIP-19 の bech32 文字列の検証と復号。
//!
//! JavaScript 側の正は nostr-tools の `decode`（内部では @scure/base の bech32）である。
//! ここでは、接頭辞の判定、チェックサムの検証、5 ビット単位から 8 ビット単位への変換、
//! TLV の長さ検査までを行い、nostr-tools が例外を投げる入力では `None` を返す。

use zeroize::Zeroizing;

const CHARSET: &[u8; 32] = b"qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const MAX_SIZE: usize = 5000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Nip19Type {
    Npub,
    Note,
    Nprofile,
    Nevent,
    Naddr,
}

impl Nip19Type {
    pub fn code(self) -> u32 {
        match self {
            Nip19Type::Npub => 0,
            Nip19Type::Note => 1,
            Nip19Type::Nprofile => 2,
            Nip19Type::Nevent => 3,
            Nip19Type::Naddr => 4,
        }
    }

    fn from_prefix(prefix: &str) -> Option<Self> {
        match prefix {
            "npub" => Some(Nip19Type::Npub),
            "note" => Some(Nip19Type::Note),
            "nprofile" => Some(Nip19Type::Nprofile),
            "nevent" => Some(Nip19Type::Nevent),
            "naddr" => Some(Nip19Type::Naddr),
            _ => None,
        }
    }
}

fn char_value(b: u8) -> Option<u32> {
    CHARSET.iter().position(|&c| c == b).map(|i| i as u32)
}

fn polymod(values: impl Iterator<Item = u32>) -> u32 {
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

fn hrp_expand(hrp: &[u8]) -> impl Iterator<Item = u32> + '_ {
    hrp.iter()
        .map(|&c| u32::from(c >> 5))
        .chain(std::iter::once(0))
        .chain(hrp.iter().map(|&c| u32::from(c & 31)))
}

/// 5 ビット単位の列を 8 ビット単位へ変換する。余りのビットが 0 でない場合は失敗する。
fn from_words(words: &[u32]) -> Option<Vec<u8>> {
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

fn tlv_entries(data: &[u8]) -> Option<Vec<(u8, &[u8])>> {
    let mut out = Vec::new();
    let mut rest = data;
    while !rest.is_empty() {
        if rest.len() < 2 {
            return None;
        }
        let (t, l) = (rest[0], usize::from(rest[1]));
        if rest.len() < 2 + l {
            return None;
        }
        out.push((t, &rest[2..2 + l]));
        rest = &rest[2 + l..];
    }
    Some(out)
}

fn first_tlv<'a>(entries: &[(u8, &'a [u8])], t: u8) -> Option<&'a [u8]> {
    entries.iter().find(|(k, _)| *k == t).map(|(_, v)| *v)
}

/// nostr-tools の `decode` と、呼び出し側の ID 長さ検査を通る入力だけを受け付ける。
/// 戻り値は種別と、復号したバイト列である。
pub fn decode_nip19(input: &str) -> Option<(Nip19Type, Vec<u8>)> {
    let bytes = input.as_bytes();
    if bytes.len() > MAX_SIZE || bytes.len() < 8 {
        return None;
    }
    let has_lower = bytes.iter().any(|b| b.is_ascii_lowercase());
    let has_upper = bytes.iter().any(|b| b.is_ascii_uppercase());
    if has_lower && has_upper {
        return None;
    }
    let lower: Vec<u8> = bytes.iter().map(|b| b.to_ascii_lowercase()).collect();
    let sep = lower.iter().rposition(|&b| b == b'1')?;
    if sep == 0 || sep + 7 > lower.len() {
        return None;
    }
    let hrp = &lower[..sep];
    if hrp.iter().any(|&b| !(33..=126).contains(&b)) {
        return None;
    }
    let prefix = std::str::from_utf8(hrp).ok()?;
    let kind = Nip19Type::from_prefix(prefix)?;
    let mut words = Vec::with_capacity(lower.len() - sep - 1);
    for &b in &lower[sep + 1..] {
        words.push(char_value(b)?);
    }
    if polymod(hrp_expand(hrp).chain(words.iter().copied())) != 1 {
        return None;
    }
    let data = from_words(&words[..words.len() - 6])?;
    match kind {
        Nip19Type::Npub | Nip19Type::Note => {
            if data.len() != 32 {
                return None;
            }
        }
        Nip19Type::Nprofile => {
            let entries = tlv_entries(&data)?;
            if first_tlv(&entries, 0).map(<[u8]>::len) != Some(32) {
                return None;
            }
        }
        Nip19Type::Nevent => {
            let entries = tlv_entries(&data)?;
            if first_tlv(&entries, 0).map(<[u8]>::len) != Some(32) {
                return None;
            }
            if let Some(author) = first_tlv(&entries, 2)
                && author.len() != 32
            {
                return None;
            }
            if let Some(kind_bytes) = first_tlv(&entries, 3)
                && kind_bytes.len() != 4
            {
                return None;
            }
        }
        Nip19Type::Naddr => {
            let entries = tlv_entries(&data)?;
            first_tlv(&entries, 0)?;
            if first_tlv(&entries, 2).map(<[u8]>::len) != Some(32) {
                return None;
            }
            if first_tlv(&entries, 3).map(<[u8]>::len) != Some(4) {
                return None;
            }
        }
    }
    Some((kind, data))
}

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
    let data = Zeroizing::new(from_words(&words[..DATA_WORDS])?);
    let mut key = Zeroizing::new([0u8; 32]);
    if data.len() != key.len() {
        return None;
    }
    key.copy_from_slice(&data);
    Some(key)
}

/// テスト用の bech32 の符号化。テスト用の鍵の文字列をソースに書かないために使う。
#[cfg(test)]
pub fn encode_for_test(hrp: &str, data: &[u8]) -> String {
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
    let checksum = polymod(
        hrp_expand(hrp.as_bytes())
            .chain(words.iter().copied())
            .chain([0; 6]),
    ) ^ 1;
    words.extend((0..6).map(|i| (checksum >> (5 * (5 - i))) & 31));
    let encoded: String = words
        .iter()
        .map(|&w| char::from(CHARSET[w as usize]))
        .collect();
    format!("{hrp}1{encoded}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_npub() {
        let (kind, data) =
            decode_nip19("npub1424242424242424242424242424242424242424242424242424qamrcaj")
                .expect("valid npub");
        assert_eq!(kind, Nip19Type::Npub);
        assert_eq!(data, vec![0xaau8; 32]);
    }

    #[test]
    fn rejects_bad_checksum_and_mixed_case() {
        assert!(
            decode_nip19("npub1424242424242424242424242424242424242424242424242424qamrcak")
                .is_none()
        );
        assert!(
            decode_nip19("Npub1424242424242424242424242424242424242424242424242424qamrcaj")
                .is_none()
        );
    }

    #[test]
    fn accepts_uppercase() {
        let (kind, _) =
            decode_nip19("NPUB1424242424242424242424242424242424242424242424242424QAMRCAJ")
                .expect("valid uppercase npub");
        assert_eq!(kind, Nip19Type::Npub);
    }
}
