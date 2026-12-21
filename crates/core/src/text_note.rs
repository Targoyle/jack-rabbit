//! 投稿本文の走査。`src/nostr/parseTextNote.ts` の正規表現 5 本と同じ区間を返す。
//!
//! JavaScript 側の正は次の正規表現である。
//! - URL: `/(?<url>(?:https?|wss?):\/\/[-a-zA-Z0-9.]+(:\d{1,5})?(?:\/[-[\]~!$&'()*+.,:;@&=%\w]+|\/)*(?:\?[-[\]~!$&'()*+.,/:;%@&=\w?]+)?(?:#[-[\]~!$&'()*+.,/:;%@\w&=?#]+)?)/g`
//! - タグ参照: `/(?:#\[(?<idx>\d+)\])/g`
//! - メンション: `/(?<mention>(?<nip19>nostr:)?(?<bech32>(?:npub|note|nprofile|nevent|naddr)1[ac-hj-np-z02-9]+))/gi`
//! - ハッシュタグ: `/#(?<hashtag>[\p{Letter}\p{Number}_]+)/gu`
//! - カスタム絵文字: `/:(?<emoji>[\w-]+):/gu`
//!
//! 各正規表現の `matchAll` と同じく、パターンごとに重ならない区間を集め、
//! 開始位置の順（同位置では上の並び順）に並べ、すでに処理した範囲と重なるものを捨てる。
//! 区間の位置は UTF-16 コード単位で返す。JavaScript の文字列の添字と合わせるためである。

use crate::bech32::{Nip19Type, decode_nip19};
use crate::hashtag_ranges::HASHTAG_RANGES;

pub const NODE_URL: u32 = 1;
pub const NODE_TAG_REFERENCE: u32 = 2;
pub const NODE_BECH32: u32 = 3;
pub const NODE_HASHTAG: u32 = 4;
pub const NODE_CUSTOM_EMOJI: u32 = 5;
pub const NODE_INVALID_MENTION: u32 = 6;

const PATTERN_URL: usize = 0;
const PATTERN_TAG_REFERENCE: usize = 1;
const PATTERN_MENTION: usize = 2;
const PATTERN_HASHTAG: usize = 3;
const PATTERN_CUSTOM_EMOJI: usize = 4;
const PATTERN_COUNT: usize = 5;

#[derive(Debug, Clone)]
struct Candidate {
    pattern: usize,
    start: usize,
    end: usize,
    mention: Option<Mention>,
}

#[derive(Debug, Clone)]
struct Mention {
    is_nip19: bool,
    decoded: Option<(Nip19Type, Vec<u8>)>,
}

fn is_word_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

/// URL のパス、クエリ、フラグメントに共通する文字集合。
/// `[-[\]~!$&'()*+.,:;@=%\w]` の各文字を、範囲を使わずに列挙する。
/// 範囲（たとえば `-` から `]`）で書くと、`< > ? \` などが紛れ込む。
fn is_url_common_byte(b: u8) -> bool {
    is_word_byte(b)
        || matches!(
            b,
            b'-' | b'['
                | b']'
                | b'~'
                | b'!'
                | b'$'
                | b'&'
                | b'\''
                | b'('
                | b')'
                | b'*'
                | b'+'
                | b'.'
                | b','
                | b':'
                | b';'
                | b'@'
                | b'='
                | b'%'
        )
}

/// URL のパス部分の文字集合 `[-[\]~!$&'()*+.,:;@&=%\w]`。
fn is_url_path_byte(b: u8) -> bool {
    is_url_common_byte(b)
}

/// URL のクエリ部分の文字集合 `[-[\]~!$&'()*+.,/:;%@&=\w?]`。
fn is_url_query_byte(b: u8) -> bool {
    is_url_common_byte(b) || matches!(b, b'/' | b'?')
}

/// URL のフラグメント部分の文字集合 `[-[\]~!$&'()*+.,/:;%@\w&=?#]`。
fn is_url_fragment_byte(b: u8) -> bool {
    is_url_common_byte(b) || matches!(b, b'/' | b'?' | b'#')
}

fn match_url(bytes: &[u8], start: usize) -> Option<usize> {
    let rest = &bytes[start..];
    let scheme_len = if rest.starts_with(b"https://") {
        8
    } else if rest.starts_with(b"http://") {
        7
    } else if rest.starts_with(b"wss://") {
        6
    } else if rest.starts_with(b"ws://") {
        5
    } else {
        return None;
    };
    let mut i = start + scheme_len;
    let host_start = i;
    while i < bytes.len() && (bytes[i].is_ascii_alphanumeric() || matches!(bytes[i], b'-' | b'.')) {
        i += 1;
    }
    if i == host_start {
        return None;
    }
    if i < bytes.len() && bytes[i] == b':' {
        let digits_start = i + 1;
        let mut j = digits_start;
        while j < bytes.len() && bytes[j].is_ascii_digit() && j - digits_start < 5 {
            j += 1;
        }
        if j > digits_start {
            i = j;
        }
    }
    while i < bytes.len() && bytes[i] == b'/' {
        i += 1;
        while i < bytes.len() && is_url_path_byte(bytes[i]) {
            i += 1;
        }
    }
    if i < bytes.len() && bytes[i] == b'?' {
        let mut j = i + 1;
        while j < bytes.len() && is_url_query_byte(bytes[j]) {
            j += 1;
        }
        if j > i + 1 {
            i = j;
        }
    }
    if i < bytes.len() && bytes[i] == b'#' {
        let mut j = i + 1;
        while j < bytes.len() && is_url_fragment_byte(bytes[j]) {
            j += 1;
        }
        if j > i + 1 {
            i = j;
        }
    }
    Some(i)
}

fn match_tag_reference(bytes: &[u8], start: usize) -> Option<usize> {
    if bytes.get(start) != Some(&b'#') || bytes.get(start + 1) != Some(&b'[') {
        return None;
    }
    let mut i = start + 2;
    let digits_start = i;
    while i < bytes.len() && bytes[i].is_ascii_digit() {
        i += 1;
    }
    if i == digits_start || bytes.get(i) != Some(&b']') {
        return None;
    }
    Some(i + 1)
}

fn match_mention(bytes: &[u8], start: usize) -> Option<(usize, Mention)> {
    let lower_at = |pos: usize, word: &[u8]| -> bool {
        bytes.len() >= pos + word.len()
            && bytes[pos..pos + word.len()]
                .iter()
                .zip(word)
                .all(|(a, b)| a.to_ascii_lowercase() == *b)
    };
    let mut pos = start;
    let mut is_nip19 = false;
    if lower_at(pos, b"nostr:") {
        // JavaScript 側は接頭辞が小文字の `nostr:` のときだけ isNIP19 を真にする。
        is_nip19 = &bytes[pos..pos + 6] == b"nostr:";
        pos += 6;
    }
    let prefix_len = [
        b"nprofile".as_slice(),
        b"nevent",
        b"naddr",
        b"npub",
        b"note",
    ]
    .iter()
    .find(|prefix| lower_at(pos, prefix))
    .map(|prefix| prefix.len())?;
    let mut i = pos + prefix_len;
    if bytes.get(i) != Some(&b'1') {
        return None;
    }
    i += 1;
    let data_start = i;
    while i < bytes.len()
        && matches!(bytes[i].to_ascii_lowercase(), b'a' | b'c'..=b'h' | b'j'..=b'n' | b'p'..=b'z' | b'0' | b'2'..=b'9')
    {
        i += 1;
    }
    if i == data_start {
        return None;
    }
    let bech32 = std::str::from_utf8(&bytes[pos..i]).ok()?;
    let decoded = decode_nip19(bech32);
    Some((i, Mention { is_nip19, decoded }))
}

fn is_hashtag_char(c: char) -> bool {
    let cp = c as u32;
    HASHTAG_RANGES
        .binary_search_by(|&(lo, hi)| {
            if cp < lo {
                std::cmp::Ordering::Greater
            } else if cp > hi {
                std::cmp::Ordering::Less
            } else {
                std::cmp::Ordering::Equal
            }
        })
        .is_ok()
}

fn match_hashtag(text: &str, start: usize) -> Option<usize> {
    let rest = text.get(start..)?;
    if !rest.starts_with('#') {
        return None;
    }
    let mut i = start + 1;
    for c in rest[1..].chars() {
        if !is_hashtag_char(c) {
            break;
        }
        i += c.len_utf8();
    }
    if i == start + 1 { None } else { Some(i) }
}

fn match_custom_emoji(bytes: &[u8], start: usize) -> Option<usize> {
    if bytes.get(start) != Some(&b':') {
        return None;
    }
    let mut i = start + 1;
    while i < bytes.len() && (is_word_byte(bytes[i]) || bytes[i] == b'-') {
        i += 1;
    }
    if i == start + 1 || bytes.get(i) != Some(&b':') {
        return None;
    }
    Some(i + 1)
}

/// 走査の候補になるバイトかどうか。
/// URL は `h` か `w`、メンションは `n` か `N`、タグ参照とハッシュタグは `#`、絵文字は `:` から始まる。
fn is_interesting(b: u8) -> bool {
    matches!(b, b'#' | b':' | b'h' | b'w' | b'n' | b'N')
}

fn find_interesting_scalar(bytes: &[u8], from: usize) -> Option<usize> {
    (from..bytes.len()).find(|&i| is_interesting(bytes[i]))
}

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
fn find_interesting_simd(bytes: &[u8], from: usize) -> Option<usize> {
    use core::arch::wasm32::{i8x16_eq, i8x16_splat, v128, v128_load, v128_or};
    let mut i = from;
    while i + 16 <= bytes.len() {
        // SAFETY: i + 16 <= bytes.len() なので 16 バイト読める。アラインメントは要求されない。
        let v = unsafe { v128_load(bytes.as_ptr().add(i).cast::<v128>()) };
        let mut hits = i8x16_eq(v, i8x16_splat(b'#' as i8));
        for target in [b':', b'h', b'w', b'n', b'N'] {
            hits = v128_or(hits, i8x16_eq(v, i8x16_splat(target as i8)));
        }
        // 一致したレーンは 0xff になる。最下位の一致位置を取り出す。
        let mask = core::arch::wasm32::i8x16_bitmask(hits);
        if mask != 0 {
            return Some(i + mask.trailing_zeros() as usize);
        }
        i += 16;
    }
    find_interesting_scalar(bytes, i)
}

fn find_interesting(bytes: &[u8], from: usize) -> Option<usize> {
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    {
        find_interesting_simd(bytes, from)
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    {
        find_interesting_scalar(bytes, from)
    }
}

/// 1 件の本文を走査し、区間の列を返す。
/// 戻り値は `[区間数, (種別, 開始, 終了, 追加情報の語数, 追加情報...), ...]` で、位置は UTF-16 コード単位である。
pub fn scan_text_note(text: &str) -> Vec<u32> {
    let bytes = text.as_bytes();

    let mut candidates: Vec<Candidate> = Vec::new();
    let mut next_allowed = [0usize; PATTERN_COUNT];
    let mut pos = 0usize;
    while let Some(start) = find_interesting(bytes, pos) {
        pos = start + 1;
        let b = bytes[start];
        if (b == b'h' || b == b'w')
            && start >= next_allowed[PATTERN_URL]
            && let Some(end) = match_url(bytes, start)
        {
            next_allowed[PATTERN_URL] = end;
            candidates.push(Candidate {
                pattern: PATTERN_URL,
                start,
                end,
                mention: None,
            });
        }
        if b == b'#' {
            if start >= next_allowed[PATTERN_TAG_REFERENCE]
                && let Some(end) = match_tag_reference(bytes, start)
            {
                next_allowed[PATTERN_TAG_REFERENCE] = end;
                candidates.push(Candidate {
                    pattern: PATTERN_TAG_REFERENCE,
                    start,
                    end,
                    mention: None,
                });
            }
            if start >= next_allowed[PATTERN_HASHTAG]
                && let Some(end) = match_hashtag(text, start)
            {
                next_allowed[PATTERN_HASHTAG] = end;
                candidates.push(Candidate {
                    pattern: PATTERN_HASHTAG,
                    start,
                    end,
                    mention: None,
                });
            }
        }
        if (b == b'n' || b == b'N')
            && start >= next_allowed[PATTERN_MENTION]
            && let Some((end, mention)) = match_mention(bytes, start)
        {
            next_allowed[PATTERN_MENTION] = end;
            candidates.push(Candidate {
                pattern: PATTERN_MENTION,
                start,
                end,
                mention: Some(mention),
            });
        }
        if b == b':'
            && start >= next_allowed[PATTERN_CUSTOM_EMOJI]
            && let Some(end) = match_custom_emoji(bytes, start)
        {
            next_allowed[PATTERN_CUSTOM_EMOJI] = end;
            candidates.push(Candidate {
                pattern: PATTERN_CUSTOM_EMOJI,
                start,
                end,
                mention: None,
            });
        }
    }

    candidates.sort_by_key(|c| (c.start, c.pattern));
    // UTF-16 の位置は区間の境界についてだけ求める。
    let mut boundaries: Vec<usize> = Vec::with_capacity(candidates.len() * 2);
    for cand in &candidates {
        boundaries.push(cand.start);
        boundaries.push(cand.end);
    }
    boundaries.sort_unstable();
    boundaries.dedup();
    let mut utf16_of: Vec<(usize, u32)> = Vec::with_capacity(boundaries.len());
    {
        let mut iter = boundaries.iter().peekable();
        let mut utf16_pos = 0u32;
        for (byte_pos, c) in text.char_indices() {
            while iter.peek() == Some(&&byte_pos) {
                utf16_of.push((byte_pos, utf16_pos));
                iter.next();
            }
            utf16_pos += c.len_utf16() as u32;
        }
        while iter.next().is_some() {
            utf16_of.push((bytes.len(), utf16_pos));
        }
    }
    let utf16_offset = |byte_pos: usize| -> u32 {
        utf16_of
            .binary_search_by_key(&byte_pos, |(pos, _)| *pos)
            .map(|index| utf16_of[index].1)
            .unwrap_or(0)
    };
    let mut out: Vec<u32> = vec![0];
    let mut count = 0u32;
    let mut processed = 0usize;
    for cand in candidates {
        if cand.start < processed {
            continue;
        }
        processed = cand.end;
        count += 1;
        let start16 = utf16_offset(cand.start);
        let end16 = utf16_offset(cand.end);
        match cand.pattern {
            PATTERN_URL => out.extend([NODE_URL, start16, end16, 0]),
            PATTERN_TAG_REFERENCE => out.extend([NODE_TAG_REFERENCE, start16, end16, 0]),
            PATTERN_HASHTAG => out.extend([NODE_HASHTAG, start16, end16, 0]),
            PATTERN_CUSTOM_EMOJI => out.extend([NODE_CUSTOM_EMOJI, start16, end16, 0]),
            PATTERN_MENTION => {
                let mention = cand.mention.expect("mention candidate");
                match mention.decoded {
                    Some((kind, data)) => {
                        let words = data.len().div_ceil(4);
                        out.extend([
                            NODE_BECH32,
                            start16,
                            end16,
                            (3 + words) as u32,
                            kind.code(),
                            u32::from(mention.is_nip19),
                            data.len() as u32,
                        ]);
                        for chunk in data.chunks(4) {
                            let mut word = 0u32;
                            for (i, &byte) in chunk.iter().enumerate() {
                                word |= u32::from(byte) << (8 * i);
                            }
                            out.push(word);
                        }
                    }
                    None => out.extend([NODE_INVALID_MENTION, start16, end16, 0]),
                }
            }
            _ => unreachable!(),
        }
    }
    out[0] = count;
    out
}

/// 複数件の本文をまとめて走査する。
/// `data` は本文を連結した UTF-8、`lengths` は各本文のバイト長である。
/// 戻り値は `[件数, (各件の scan_text_note の戻り値), ...]` である。
pub fn scan_text_notes(data: &[u8], lengths: &[u32]) -> Vec<u32> {
    let mut out: Vec<u32> = vec![lengths.len() as u32];
    let mut offset = 0usize;
    for &len in lengths {
        let len = len as usize;
        let slice = data.get(offset..offset + len).unwrap_or(&[]);
        offset += len;
        match std::str::from_utf8(slice) {
            Ok(text) => out.extend(scan_text_note(text)),
            Err(_) => out.push(0),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn node_types(text: &str) -> Vec<u32> {
        let out = scan_text_note(text);
        let mut types = Vec::new();
        let mut i = 1;
        for _ in 0..out[0] {
            types.push(out[i]);
            i += 4 + out[i + 3] as usize;
        }
        types
    }

    #[test]
    fn finds_url_and_hashtag() {
        assert_eq!(
            node_types("this is url\nhttps://github.com/syusui-s/rabbit/#readme #rabbit"),
            vec![NODE_URL, NODE_HASHTAG]
        );
    }

    #[test]
    fn url_swallows_query_and_fragment() {
        let out = scan_text_note("https://example.com/abc+def?q=ghi+jkl#lmn+opq end");
        assert_eq!(out[0], 1);
        assert_eq!(out[2], 0);
        assert_eq!(out[3], 45);
    }

    /// 最初の URL の終わり（UTF-16 の位置）。
    fn first_url_end(text: &str) -> u32 {
        let out = scan_text_note(text);
        assert_eq!(out[1], NODE_URL, "{text}");
        out[3]
    }

    #[test]
    fn url_charset_matches_javascript() {
        // `?`、`<`、`>`、`\` はパスに含めない。`~` はクエリとフラグメントに含める。
        assert_eq!(first_url_end("https://example.com/post?"), 24);
        assert_eq!(first_url_end("<https://example.com/a>"), 22);
        assert_eq!(first_url_end("https://example.com/a\\b"), 21);
        assert_eq!(first_url_end("https://example.com?q=~x"), 24);
        assert_eq!(first_url_end("https://example.com/page#:~:text=hello"), 38);
        assert_eq!(
            node_types("<https://example.com/a>#tag"),
            vec![NODE_URL, NODE_HASHTAG]
        );
    }

    #[test]
    fn invalid_mention_consumes_span() {
        assert_eq!(
            node_types("nostr:npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq"),
            vec![NODE_INVALID_MENTION]
        );
    }

    #[test]
    fn utf16_offsets_with_astral_characters() {
        let out = scan_text_note("🐰 #rabbit");
        assert_eq!(out[0], 1);
        assert_eq!(out[2], 3);
        assert_eq!(out[3], 10);
    }
}
