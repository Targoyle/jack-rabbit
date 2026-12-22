//! jack-rabbit の wasm 側の入口。
//!
//! 同じソースを、ターゲット機能を変えて複数回ビルドする（`scripts/buildWasm.mjs`）。
//! 階層ごとの違いは `cfg(target_feature = "...")` で書き分け、どの階層でも同じ結果を返す。

use wasm_bindgen::prelude::*;

pub mod bech32;
mod hashtag_ranges;
pub mod signer;
pub mod text_note;

/// このバイナリで有効なターゲット機能を、カンマ区切りで返す。
///
/// 読み込み側が、選んだ階層のバイナリを実際に読み込めたかを確認するために使う。
#[wasm_bindgen(js_name = buildFeatures)]
pub fn build_features() -> String {
    let mut features: Vec<&str> = Vec::new();
    if cfg!(target_feature = "simd128") {
        features.push("simd128");
    }
    if cfg!(target_feature = "relaxed-simd") {
        features.push("relaxed-simd");
    }
    if cfg!(target_feature = "atomics") {
        features.push("atomics");
    }
    features.join(",")
}

/// 複数件の投稿本文をまとめて走査する。形式は `text_note::scan_text_notes` を参照。
#[wasm_bindgen(js_name = scanTextNotes)]
pub fn scan_text_notes(data: &[u8], lengths: &[u32]) -> Vec<u32> {
    text_note::scan_text_notes(data, lengths)
}

// 署名の関数は、想定できる失敗（不正な入力、セッションが無い）で undefined を返す。
// 例外は wasm の異常終了だけを意味するので、呼び出し側はセッションが失われたものとして扱う。

/// 秘密鍵（nsec または 64 桁の 16 進数の ASCII）でセッションを始め、公開鍵を返す。
#[wasm_bindgen(js_name = signerLogin)]
pub fn signer_login(secret: Vec<u8>) -> Option<String> {
    signer::login(secret).ok()
}

/// セッションの公開鍵を返す。
#[wasm_bindgen(js_name = signerPublicKey)]
pub fn signer_public_key() -> Option<String> {
    signer::public_key().ok()
}

/// セッションを終え、秘密鍵を消す。
#[wasm_bindgen(js_name = signerLogout)]
pub fn signer_logout() {
    signer::logout();
}

/// 32 バイトのイベント ID に署名し、64 バイトの署名を返す。`aux_rand` は 32 バイトの乱数。
#[wasm_bindgen(js_name = signerSign)]
pub fn signer_sign(id: &[u8], aux_rand: &[u8]) -> Option<Vec<u8>> {
    signer::sign(id, aux_rand).ok()
}

/// NIP-04 で暗号化する。`iv` は 16 バイトの乱数。
#[wasm_bindgen(js_name = signerNip04Encrypt)]
pub fn signer_nip04_encrypt(peer: &[u8], plaintext: &str, iv: &[u8]) -> Option<String> {
    signer::nip04_encrypt(peer, plaintext, iv).ok()
}

/// NIP-04 の暗号文を復号する。
#[wasm_bindgen(js_name = signerNip04Decrypt)]
pub fn signer_nip04_decrypt(peer: &[u8], payload: &str) -> Option<String> {
    signer::nip04_decrypt(peer, payload).ok()
}
