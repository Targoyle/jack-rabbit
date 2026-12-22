//! 秘密鍵での署名と、NIP-04 の暗号化と復号を行う wasm の入口。
//!
//! 署名用の Worker（`src/nostr/signer/signerWorker.ts`）だけが読み込む。
//! 投稿の本文の解析（`crates/core`）とは別の wasm にして、秘密鍵でログインしない利用者が
//! 署名のコードを取得しなくて済むようにしている。
//!
//! 署名の関数は、想定できる失敗（不正な入力、セッションが無い）で undefined を返す。
//! 例外は wasm の異常終了だけを意味するので、呼び出し側はセッションが失われたものとして扱う。

use wasm_bindgen::prelude::*;

mod nsec;
pub mod session;

/// 秘密鍵（nsec または 64 桁の 16 進数の ASCII）でセッションを始め、公開鍵を返す。
#[wasm_bindgen(js_name = signerLogin)]
pub fn signer_login(secret: Vec<u8>) -> Option<String> {
    session::login(secret).ok()
}

/// セッションの公開鍵を返す。
#[wasm_bindgen(js_name = signerPublicKey)]
pub fn signer_public_key() -> Option<String> {
    session::public_key().ok()
}

/// セッションを終え、秘密鍵を消す。
#[wasm_bindgen(js_name = signerLogout)]
pub fn signer_logout() {
    session::logout();
}

/// 32 バイトのイベント ID に署名し、64 バイトの署名を返す。`aux_rand` は 32 バイトの乱数。
#[wasm_bindgen(js_name = signerSign)]
pub fn signer_sign(id: &[u8], aux_rand: &[u8]) -> Option<Vec<u8>> {
    session::sign(id, aux_rand).ok()
}

/// NIP-04 で暗号化する。`iv` は 16 バイトの乱数。
#[wasm_bindgen(js_name = signerNip04Encrypt)]
pub fn signer_nip04_encrypt(peer: &[u8], plaintext: &str, iv: &[u8]) -> Option<String> {
    session::nip04_encrypt(peer, plaintext, iv).ok()
}

/// NIP-04 の暗号文を復号する。
#[wasm_bindgen(js_name = signerNip04Decrypt)]
pub fn signer_nip04_decrypt(peer: &[u8], payload: &str) -> Option<String> {
    session::nip04_decrypt(peer, payload).ok()
}
