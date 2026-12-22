//! 秘密鍵を保持して、署名と NIP-04 の暗号化・復号を行うセッション。
//!
//! 秘密鍵は、この wasm のインスタンスのメモリの中だけに置く。鍵そのもの、共有鍵、
//! 署名の nonce を返す関数は公開しない。署名専用の Worker がこのモジュールを読み込み、
//! 外からの依頼を受け付けるのは Worker の側である（`src/nostr/signer/`）。
//!
//! JavaScript 側の正は nostr-tools（`finalizeEvent` と `nip04`）で、同じ入力には同じ結果を返す。
//!
//! # 使い終わった値の消去
//!
//! - k256 の `SigningKey` は、破棄するときに秘密鍵を消す。aes と cbc は、`zeroize` の機能を
//!   有効にすると、破棄するときに鍵スケジュールと IV を消す。
//! - k256 の `NonZeroScalar` は `Drop` を実装していない。`sign_raw` の中で作られる nonce や、
//!   鍵を XOR するための一時的なバイト列は、消されないままスタックに残る。
//!   nonce が 1 つ漏れれば秘密鍵を計算できるので、秘密鍵を使う処理はすべて
//!   `with_clean_stack` の中で行い、終わったらスタックの使った部分を上書きする。

use std::cell::RefCell;
use std::hint::black_box;

use aes::Aes256;
use base64ct::{Base64, Encoding};
use cbc::cipher::block_padding::Pkcs7;
use cbc::cipher::{BlockModeDecrypt, BlockModeEncrypt, KeyIvInit};
use k256::ProjectivePoint;
use k256::elliptic_curve::point::AffineCoordinates;
use k256::schnorr::{SigningKey, VerifyingKey};
use zeroize::{Zeroize, Zeroizing};

use crate::bech32::decode_nsec;

const AES_BLOCK_BYTES: usize = 16;
const IV_SEPARATOR: &str = "?iv=";
const UTF8_BOM: char = '\u{feff}';

/// 1 回の処理で上書きするスタックの量（8 バイト単位で、合計 64 KiB）。
///
/// 足りているかは、wasm のメモリから鍵と nonce を探すテスト（`src/nostr/signer/wasmSigner.test.ts`）で
/// 確認している。k256 0.14.0 では、8 KiB では鍵の一部が残り、16 KiB では残らなかった。
const SCRUBBED_STACK_WORDS: usize = 8 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SignerError {
    InvalidSecretKey,
    NoSession,
    InvalidInput,
    SigningFailed,
    DecryptionFailed,
}

thread_local! {
    /// ヒープに置くのは、値を移動したときに秘密鍵の写しが残らないようにするため。
    static SESSION: RefCell<Option<Box<SigningKey>>> = const { RefCell::new(None) };
}

#[inline(never)]
fn scrub_stack() {
    let mut words = [0u64; SCRUBBED_STACK_WORDS];
    black_box(&mut words).zeroize();
}

/// `op` を別のスタックフレームで実行し、終わったらそのフレームがあった場所を上書きする。
fn with_clean_stack<T>(op: impl FnOnce() -> T) -> T {
    #[inline(never)]
    fn call<T>(op: impl FnOnce() -> T) -> T {
        op()
    }
    let result = call(op);
    scrub_stack();
    result
}

fn to_hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(char::from(DIGITS[usize::from(b >> 4)]));
        out.push(char::from(DIGITS[usize::from(b & 0x0f)]));
    }
    out
}

fn decode_hex_key(input: &[u8]) -> Option<Zeroizing<[u8; 32]>> {
    fn digit(b: u8) -> Option<u8> {
        char::from(b).to_digit(16).map(|d| d as u8)
    }

    if input.len() != 64 {
        return None;
    }
    let mut out = Zeroizing::new([0u8; 32]);
    for (byte, pair) in out.iter_mut().zip(input.chunks_exact(2)) {
        *byte = (digit(pair[0])? << 4) | digit(pair[1])?;
    }
    Some(out)
}

fn parse_secret_key(secret: &[u8]) -> Option<Box<SigningKey>> {
    let bytes = decode_hex_key(secret).or_else(|| decode_nsec(secret))?;
    // 0 と、曲線の位数以上の値はここで拒否される。
    SigningKey::from_slice(bytes.as_slice()).ok().map(Box::new)
}

/// 秘密鍵（nsec または 64 桁の 16 進数）でセッションを始め、公開鍵を 16 進数で返す。
///
/// `secret` は、成否にかかわらず解放する前に消す。それまでのセッションも、成否にかかわらず消す。
pub fn login(secret: Vec<u8>) -> Result<String, SignerError> {
    let secret = Zeroizing::new(secret);
    logout();
    with_clean_stack(|| {
        let key = parse_secret_key(&secret).ok_or(SignerError::InvalidSecretKey)?;
        let public_key = to_hex(&key.verifying_key().to_bytes());
        SESSION.with_borrow_mut(|session| *session = Some(key));
        Ok(public_key)
    })
}

/// セッションを終える。秘密鍵は `SigningKey` の `Drop` が消す。
pub fn logout() {
    SESSION.with_borrow_mut(|session| *session = None);
}

fn with_session<T>(
    op: impl FnOnce(&SigningKey) -> Result<T, SignerError>,
) -> Result<T, SignerError> {
    with_clean_stack(|| {
        SESSION.with_borrow(|session| op(session.as_deref().ok_or(SignerError::NoSession)?))
    })
}

/// セッションの公開鍵を 16 進数で返す。
pub fn public_key() -> Result<String, SignerError> {
    with_session(|key| Ok(to_hex(&key.verifying_key().to_bytes())))
}

/// 32 バイトのイベント ID に BIP-340 の Schnorr 署名をする。
///
/// `aux_rand` は 32 バイトの補助乱数で、呼び出し側が暗号用の乱数を渡す。
pub fn sign(id: &[u8], aux_rand: &[u8]) -> Result<Vec<u8>, SignerError> {
    let id: &[u8; 32] = id.try_into().map_err(|_| SignerError::InvalidInput)?;
    let aux_rand: &[u8; 32] = aux_rand.try_into().map_err(|_| SignerError::InvalidInput)?;
    with_session(|key| {
        let signature = key
            .sign_raw(id, aux_rand)
            .map_err(|_| SignerError::SigningFailed)?;
        Ok(signature.to_bytes().to_vec())
    })
}

/// NIP-04 の共有鍵（ECDH の結果の x 座標）を計算する。
fn shared_secret(key: &SigningKey, peer: &[u8]) -> Result<Zeroizing<[u8; 32]>, SignerError> {
    let peer = VerifyingKey::from_slice(peer).map_err(|_| SignerError::InvalidInput)?;
    let point = ProjectivePoint::from(*peer.as_affine()) * key.as_nonzero_scalar().as_ref();
    Ok(Zeroizing::new(point.to_affine().x().into()))
}

/// `peer`（x 座標だけの公開鍵、32 バイト）に宛てて NIP-04 で暗号化する。
///
/// `iv` は 16 バイトで、呼び出し側が毎回新しい乱数を渡す。
pub fn nip04_encrypt(peer: &[u8], plaintext: &str, iv: &[u8]) -> Result<String, SignerError> {
    with_session(|key| {
        let shared = shared_secret(key, peer)?;
        let encryptor = cbc::Encryptor::<Aes256>::new_from_slices(shared.as_slice(), iv)
            .map_err(|_| SignerError::InvalidInput)?;

        let len = plaintext.len();
        let mut buf = vec![0u8; (len / AES_BLOCK_BYTES + 1) * AES_BLOCK_BYTES];
        buf[..len].copy_from_slice(plaintext.as_bytes());
        let ciphertext = encryptor
            .encrypt_padded::<Pkcs7>(&mut buf, len)
            .map_err(|_| SignerError::InvalidInput)?;

        Ok([
            Base64::encode_string(ciphertext).as_str(),
            IV_SEPARATOR,
            Base64::encode_string(iv).as_str(),
        ]
        .concat())
    })
}

/// `peer`（x 座標だけの公開鍵、32 バイト）との間の NIP-04 の暗号文を復号する。
///
/// UTF-8 として正しくない部分は、JavaScript の `TextDecoder` と同じく U+FFFD に置き換え、先頭の BOM は除く。
pub fn nip04_decrypt(peer: &[u8], payload: &str) -> Result<String, SignerError> {
    let mut parts = payload.split(IV_SEPARATOR);
    let (Some(ciphertext), Some(iv)) = (parts.next(), parts.next()) else {
        return Err(SignerError::DecryptionFailed);
    };
    let decode = |text| Base64::decode_vec(text).map_err(|_| SignerError::DecryptionFailed);
    let mut buf = decode(ciphertext)?;
    let iv = decode(iv)?;

    with_session(|key| {
        let shared = shared_secret(key, peer)?;
        let plaintext = cbc::Decryptor::<Aes256>::new_from_slices(shared.as_slice(), &iv)
            .map_err(|_| SignerError::DecryptionFailed)?
            .decrypt_padded::<Pkcs7>(&mut buf)
            .map_err(|_| SignerError::DecryptionFailed)?;
        let text = String::from_utf8_lossy(plaintext);
        Ok(text.strip_prefix(UTF8_BOM).unwrap_or(&text).to_owned())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bech32::encode_for_test;
    use k256::schnorr::Signature;

    fn unhex(text: &str) -> Vec<u8> {
        text.as_bytes()
            .chunks_exact(2)
            .map(|pair| u8::from_str_radix(std::str::from_utf8(pair).unwrap(), 16).unwrap())
            .collect()
    }

    fn login_hex(secret: &str) -> Result<String, SignerError> {
        login(secret.as_bytes().to_vec())
    }

    struct SignVector {
        secret_key: &'static str,
        public_key: &'static str,
        aux_rand: &'static str,
        message: &'static str,
        signature: &'static str,
    }

    /// BIP-340 の公式のテストベクタ（test-vectors.csv の 0 から 3 番）。
    const BIP340_VECTORS: [SignVector; 4] = [
        SignVector {
            secret_key: "0000000000000000000000000000000000000000000000000000000000000003",
            public_key: "F9308A019258C31049344F85F89D5229B531C845836F99B08601F113BCE036F9",
            aux_rand: "0000000000000000000000000000000000000000000000000000000000000000",
            message: "0000000000000000000000000000000000000000000000000000000000000000",
            signature: "E907831F80848D1069A5371B402410364BDF1C5F8307B0084C55F1CE2DCA8215\
                        25F66A4A85EA8B71E482A74F382D2CE5EBEEE8FDB2172F477DF4900D310536C0",
        },
        SignVector {
            secret_key: "B7E151628AED2A6ABF7158809CF4F3C762E7160F38B4DA56A784D9045190CFEF",
            public_key: "DFF1D77F2A671C5F36183726DB2341BE58FEAE1DA2DECED843240F7B502BA659",
            aux_rand: "0000000000000000000000000000000000000000000000000000000000000001",
            message: "243F6A8885A308D313198A2E03707344A4093822299F31D0082EFA98EC4E6C89",
            signature: "6896BD60EEAE296DB48A229FF71DFE071BDE413E6D43F917DC8DCF8C78DE3341\
                        8906D11AC976ABCCB20B091292BFF4EA897EFCB639EA871CFA95F6DE339E4B0A",
        },
        SignVector {
            secret_key: "C90FDAA22168C234C4C6628B80DC1CD129024E088A67CC74020BBEA63B14E5C9",
            public_key: "DD308AFEC5777E13121FA72B9CC1B7CC0139715309B086C960E18FD969774EB8",
            aux_rand: "C87AA53824B4D7AE2EB035A2B5BBBCCC080E76CDC6D1692C4B0B62D798E6D906",
            message: "7E2D58D8B3BCDF1ABADEC7829054F90DDA9805AAB56C77333024B9D0A508B75C",
            signature: "5831AAEED7B44BB74E5EAB94BA9D4294C49BCF2A60728D8B4C200F50DD313C1B\
                        AB745879A5AD954A72C45A91C3A51D3C7ADEA98D82F8481E0E1E03674A6F3FB7",
        },
        SignVector {
            secret_key: "0B432B2677937381AEF05BB02A66ECD012773062CF3FA2549E44F58ED2401710",
            public_key: "25D1DFF95105F5253C4022F628A996AD3A0D95FBF21D468A1B33F8C160D8F517",
            aux_rand: "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF",
            message: "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF",
            signature: "7EB0509757E246F19449885651611CB965ECC1A187DD51B64FDA1EDC9637D5EC\
                        97582B9CB13DB3933705B32BA982AF5AF25FD78881EBB32771FC5922EFC66EA3",
        },
    ];

    // 0x11 と 0x22 を 32 個並べた秘密鍵に対する公開鍵。nostr-tools の getPublicKey で得た値。
    const PUBLIC_KEY_11: &str = "4f355bdcb7cc0af728ef3cceb9615d90684bb5b2ca5f859ab0f0b704075871aa";
    const PUBLIC_KEY_22: &str = "466d7fcae563e5cb09a0d1870bb580344804617879a14949cf22285f1bae3f27";

    #[test]
    fn signs_bip340_vectors() {
        for vector in &BIP340_VECTORS {
            let public_key = login_hex(vector.secret_key).unwrap();
            assert_eq!(public_key, vector.public_key.to_lowercase());
            let signature = sign(&unhex(vector.message), &unhex(vector.aux_rand)).unwrap();
            assert_eq!(signature, unhex(vector.signature));
        }
    }

    #[test]
    fn derives_the_same_public_key_from_hex_and_nsec() {
        assert_eq!(login_hex(&"11".repeat(32)).unwrap(), PUBLIC_KEY_11);
        assert_eq!(public_key().unwrap(), PUBLIC_KEY_11);

        let nsec = encode_for_test("nsec", &[0x11; 32]);
        assert_eq!(login_hex(&nsec).unwrap(), PUBLIC_KEY_11);
        assert_eq!(login_hex(&nsec.to_uppercase()).unwrap(), PUBLIC_KEY_11);
    }

    #[test]
    fn rejects_invalid_secret_keys() {
        let order = "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141";
        let nsec = encode_for_test("nsec", &[0x11; 32]);
        let mixed_case = format!("N{}", &nsec[1..]);
        let last = if nsec.ends_with('q') { 'p' } else { 'q' };
        let bad_checksum = format!("{}{last}", &nsec[..nsec.len() - 1]);
        let invalid = [
            String::new(),
            "00".repeat(32),
            order.to_owned(),
            "ff".repeat(32),
            "11".repeat(31),
            "11".repeat(33),
            format!("{}zz", "11".repeat(31)),
            format!(" {}", "11".repeat(32)),
            "あ".repeat(21),
            mixed_case,
            bad_checksum,
            nsec[..nsec.len() - 1].to_owned(),
            encode_for_test("npub", &[0x11; 32]),
            encode_for_test("nsec", &[0x11; 31]),
            encode_for_test("nsec", &[0x11; 33]),
            encode_for_test("nsec", &[0; 32]),
        ];
        for secret in invalid {
            assert_eq!(login_hex(&secret), Err(SignerError::InvalidSecretKey));
        }
    }

    #[test]
    fn replaces_and_ends_the_session() {
        assert_eq!(public_key(), Err(SignerError::NoSession));
        assert_eq!(sign(&[0; 32], &[0; 32]), Err(SignerError::NoSession));

        login_hex(&"11".repeat(32)).unwrap();
        login_hex(&"22".repeat(32)).unwrap();
        assert_eq!(public_key().unwrap(), PUBLIC_KEY_22);

        // 失敗したログインも、それまでのセッションを終わらせる。
        assert_eq!(login_hex("11"), Err(SignerError::InvalidSecretKey));
        assert_eq!(public_key(), Err(SignerError::NoSession));

        login_hex(&"22".repeat(32)).unwrap();
        logout();
        logout();
        let peer = unhex(PUBLIC_KEY_11);
        assert_eq!(public_key(), Err(SignerError::NoSession));
        assert_eq!(sign(&[0; 32], &[0; 32]), Err(SignerError::NoSession));
        assert_eq!(
            nip04_encrypt(&peer, "a", &[0; 16]),
            Err(SignerError::NoSession)
        );
        assert_eq!(
            nip04_decrypt(
                &peer,
                "AAAAAAAAAAAAAAAAAAAAAA==?iv=AAAAAAAAAAAAAAAAAAAAAA=="
            ),
            Err(SignerError::NoSession)
        );
    }

    #[test]
    fn signatures_verify_and_depend_on_the_auxiliary_randomness() {
        let public_key = login_hex(&"11".repeat(32)).unwrap();
        let first = sign(&[7; 32], &[1; 32]).unwrap();
        let second = sign(&[7; 32], &[2; 32]).unwrap();
        assert_ne!(first, second);

        let verifying_key = VerifyingKey::from_slice(&unhex(&public_key)).unwrap();
        for signature in [first, second] {
            let signature = Signature::from_slice(&signature).unwrap();
            assert!(verifying_key.verify_raw(&[7; 32], &signature).is_ok());
            assert!(verifying_key.verify_raw(&[8; 32], &signature).is_err());
        }
    }

    #[test]
    fn rejects_inputs_of_the_wrong_length() {
        login_hex(&"11".repeat(32)).unwrap();
        assert_eq!(sign(&[0; 31], &[0; 32]), Err(SignerError::InvalidInput));
        assert_eq!(sign(&[0; 32], &[0; 33]), Err(SignerError::InvalidInput));
        assert_eq!(
            nip04_encrypt(&[0x11; 31], "a", &[0; 16]),
            Err(SignerError::InvalidInput)
        );
        assert_eq!(
            nip04_encrypt(&unhex(PUBLIC_KEY_22), "a", &[0; 15]),
            Err(SignerError::InvalidInput)
        );
        // 曲線上に無い x 座標。
        assert_eq!(
            nip04_encrypt(&[0xff; 32], "a", &[0; 16]),
            Err(SignerError::InvalidInput)
        );
    }

    #[test]
    fn decrypts_a_known_nip04_message() {
        // nostr-tools の nip04 のテストにある値。
        login_hex("96f6fa197aa07477ab88f6981118466ae3a982faab8ad5db9d5426870c73d220").unwrap();
        let peer = unhex("b38ce15d3d9874ee710dfabb7ff9801b1e0e20aace6e9a1a05fa7482a04387d1");
        assert_eq!(
            nip04_decrypt(
                &peer,
                "zJxfaJ32rN5Dg1ODjOlEew==?iv=EV5bUjcc4OX2Km/zPp4ndQ=="
            )
            .unwrap(),
            "nanana"
        );
    }

    #[test]
    fn nip04_round_trips_between_two_keys() {
        let long = "🐰".repeat(5000);
        for text in ["", "a", "0123456789abcdef", "こんにちは、NIP-04", &long] {
            login_hex(&"11".repeat(32)).unwrap();
            let payload = nip04_encrypt(&unhex(PUBLIC_KEY_22), text, &[9; 16]).unwrap();
            login_hex(&"22".repeat(32)).unwrap();
            assert_eq!(
                nip04_decrypt(&unhex(PUBLIC_KEY_11), &payload).unwrap(),
                text
            );
        }
    }

    #[test]
    fn rejects_malformed_nip04_payloads() {
        login_hex(&"11".repeat(32)).unwrap();
        let peer = unhex(PUBLIC_KEY_22);
        let payload = nip04_encrypt(&peer, "hello", &[9; 16]).unwrap();
        let (ciphertext, iv) = payload.split_once(IV_SEPARATOR).unwrap();
        let malformed = [
            String::new(),
            ciphertext.to_owned(),
            format!("?iv={iv}"),
            format!("{ciphertext}?iv="),
            format!("{ciphertext}?iv=AAAA"),
            format!("AAAA?iv={iv}"),
            format!("*{}?iv={iv}", &ciphertext[1..]),
            format!("{}?iv={iv}", ciphertext.trim_end_matches('=')),
        ];
        for payload in malformed {
            assert_eq!(
                nip04_decrypt(&peer, &payload),
                Err(SignerError::DecryptionFailed),
                "{payload}"
            );
        }
        // 相手が違えば共有鍵が合わず、パディングの検査で失敗する。
        assert_eq!(
            nip04_decrypt(&unhex(PUBLIC_KEY_11), &payload),
            Err(SignerError::DecryptionFailed)
        );
    }
}
