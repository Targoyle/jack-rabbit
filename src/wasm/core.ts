/**
 * wasm コアの単一インスタンス。
 *
 * 初めて必要になったときに読み込みを始め、読み込みが終わるまでは undefined を返す。
 * 呼び出し側は、その間 JavaScript の実装を使う。
 */
import { loadCore, type LoadedCore } from '@/wasm/loader';

let loaded: LoadedCore | undefined;
let loading: Promise<LoadedCore | undefined> | undefined;
let disabled = false;

export const startLoadingCore = (): Promise<LoadedCore | undefined> => {
  loading ??= loadCore()
    .then((result) => {
      if (!disabled) loaded = result;
      return result;
    })
    .catch(() => undefined);
  return loading;
};

/** 読み込み済みのコアを返す。まだ読み込めていない場合は読み込みを始めて undefined を返す。 */
export const peekCore = (): LoadedCore | undefined => {
  if (disabled) return undefined;
  if (loaded == null) {
    void startLoadingCore();
  }
  return loaded;
};

/**
 * wasm の呼び出しが例外を投げたときに呼ぶ。以後このページでは wasm を使わず、JavaScript の実装で動く。
 * trap した wasm のインスタンスは状態が壊れている可能性があるため、使い続けない。
 */
export const disableCore = (err: unknown): void => {
  if (disabled) return;
  disabled = true;
  loaded = undefined;
  console.error('wasm core failed; using the JavaScript implementation from now on', err);
};
