/**
 * 実行環境が使える高速化の機能を調べる。
 *
 * wasm の機能は、その機能の命令を 1 つだけ含む最小のモジュールを
 * WebAssembly.validate に通して判定する。
 */

export type Capabilities = {
  /** WebAssembly そのものが使える */
  wasm: boolean;
  /** 固定幅 SIMD (simd128) */
  simd: boolean;
  /** Relaxed SIMD */
  relaxedSimd: boolean;
  /** 共有メモリと atomics の命令を含むモジュールが検証を通る */
  wasmThreads: boolean;
  /** crossOriginIsolated（COOP / COEP ヘッダーが付いたページ）である */
  crossOriginIsolated: boolean;
  /** wasmThreads かつ crossOriginIsolated。共有メモリのスレッドを実際に使える */
  sharedMemoryThreads: boolean;
  /** 論理コア数。取得できなければ 1 */
  hardwareConcurrency: number;
  /** WebGPU の adapter を取得できた */
  webgpu: boolean;
};

const header = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];

// (module (func (result v128) i32.const 0 i8x16.splat i8x16.popcnt))
const simdProbe = new Uint8Array([
  ...header,
  ...[0x01, 0x05, 0x01, 0x60, 0x00, 0x01, 0x7b], // type: () -> v128
  ...[0x03, 0x02, 0x01, 0x00], // func 0: type 0
  ...[0x0a, 0x0a, 0x01, 0x08, 0x00], // code: 1 body, 8 bytes, no locals
  ...[0x41, 0x00], // i32.const 0
  ...[0xfd, 0x0f], // i8x16.splat
  ...[0xfd, 0x62], // i8x16.popcnt
  0x0b, // end
]);

// (module (func (result v128)
//   i32.const 1 i8x16.splat i32.const 2 i8x16.splat i8x16.relaxed_swizzle))
const relaxedSimdProbe = new Uint8Array([
  ...header,
  ...[0x01, 0x05, 0x01, 0x60, 0x00, 0x01, 0x7b], // type: () -> v128
  ...[0x03, 0x02, 0x01, 0x00], // func 0: type 0
  ...[0x0a, 0x0f, 0x01, 0x0d, 0x00], // code: 1 body, 13 bytes, no locals
  ...[0x41, 0x01, 0xfd, 0x0f], // i32.const 1, i8x16.splat
  ...[0x41, 0x02, 0xfd, 0x0f], // i32.const 2, i8x16.splat
  ...[0xfd, 0x80, 0x02], // i8x16.relaxed_swizzle
  0x0b, // end
]);

// (module (memory 1 1 shared) (func i32.const 0 i32.atomic.load drop))
const threadsProbe = new Uint8Array([
  ...header,
  ...[0x01, 0x04, 0x01, 0x60, 0x00, 0x00], // type: () -> ()
  ...[0x03, 0x02, 0x01, 0x00], // func 0: type 0
  ...[0x05, 0x04, 0x01, 0x03, 0x01, 0x01], // memory: shared, min 1, max 1
  ...[0x0a, 0x0b, 0x01, 0x09, 0x00], // code: 1 body, 9 bytes, no locals
  ...[0x41, 0x00], // i32.const 0
  ...[0xfe, 0x10, 0x02, 0x00], // i32.atomic.load align=2 offset=0
  0x1a, // drop
  0x0b, // end
]);

const hasWasm = (): boolean =>
  typeof WebAssembly === 'object' && typeof WebAssembly.validate === 'function';

const validate = (bytes: Uint8Array<ArrayBuffer>): boolean => {
  try {
    return hasWasm() && WebAssembly.validate(bytes);
  } catch {
    return false;
  }
};

type GpuLike = { requestAdapter: () => Promise<unknown> };

const isGpuLike = (value: unknown): value is GpuLike =>
  typeof value === 'object' &&
  value != null &&
  typeof (value as { requestAdapter?: unknown }).requestAdapter === 'function';

const detectWebGpu = async (): Promise<boolean> => {
  if (typeof navigator === 'undefined') return false;
  const gpu: unknown = Reflect.get(navigator, 'gpu');
  if (!isGpuLike(gpu)) return false;
  try {
    return (await gpu.requestAdapter()) != null;
  } catch {
    return false;
  }
};

const detectHardwareConcurrency = (): number => {
  if (typeof navigator === 'undefined') return 1;
  const value = navigator.hardwareConcurrency;
  return Number.isInteger(value) && value > 0 ? value : 1;
};

/** wasm の階層を選ぶのに必要な機能だけを、同期的に調べる。GPU の応答を待たない。 */
export const detectWasmFeatures = (): Pick<Capabilities, 'wasm' | 'simd' | 'relaxedSimd'> => ({
  wasm: hasWasm(),
  simd: validate(simdProbe),
  relaxedSimd: validate(relaxedSimdProbe),
});

export const detectCapabilities = async (): Promise<Capabilities> => {
  const wasmThreads = validate(threadsProbe) && typeof SharedArrayBuffer !== 'undefined';
  const crossOriginIsolated = Reflect.get(globalThis, 'crossOriginIsolated') === true;

  return {
    ...detectWasmFeatures(),
    wasmThreads,
    crossOriginIsolated,
    sharedMemoryThreads: wasmThreads && crossOriginIsolated,
    hardwareConcurrency: detectHardwareConcurrency(),
    webgpu: await detectWebGpu(),
  };
};
