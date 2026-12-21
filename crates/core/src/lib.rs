//! jack-rabbit の wasm 側の入口。
//!
//! 同じソースを、ターゲット機能を変えて複数回ビルドする（`scripts/buildWasm.mjs`）。
//! 階層ごとの違いは `cfg(target_feature = "...")` で書き分け、どの階層でも同じ結果を返す。

use wasm_bindgen::prelude::*;

pub mod probe;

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

/// 導通確認用。バイト列の総和を返す（u32 で折り返す）。
#[wasm_bindgen(js_name = probeSumBytes)]
pub fn probe_sum_bytes(data: &[u8]) -> u32 {
    probe::sum_bytes(data)
}
