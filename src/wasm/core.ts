/**
 * wasm コアの単一インスタンス。
 *
 * 初めて必要になったときに読み込みを始め、読み込みが終わるまでは undefined を返す。
 * 呼び出し側は、その間 JavaScript の実装を使う。
 */
import { loadCore, type LoadedCore } from '@/wasm/loader';

let loaded: LoadedCore | undefined;
let loading: Promise<LoadedCore | undefined> | undefined;

export const startLoadingCore = (): Promise<LoadedCore | undefined> => {
  loading ??= loadCore()
    .then((result) => {
      loaded = result;
      return result;
    })
    .catch(() => undefined);
  return loading;
};

/** 読み込み済みのコアを返す。まだ読み込めていない場合は読み込みを始めて undefined を返す。 */
export const peekCore = (): LoadedCore | undefined => {
  if (loaded == null) {
    void startLoadingCore();
  }
  return loaded;
};
