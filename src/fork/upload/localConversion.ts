import { createSignal } from 'solid-js';

/**
 * Whether the user turned on the conversion of images before the upload.
 * It is an experiment, so it is off until then, and it is kept apart from the
 * upstream config.
 */

export const LOCAL_CONVERSION_STORAGE_KEY = 'JackRabbitLocalConversion';

const browserStorage = (): Storage | undefined =>
  typeof window === 'undefined' ? undefined : window.localStorage;

const [localConversionEnabled, setEnabled] = createSignal(
  browserStorage()?.getItem(LOCAL_CONVERSION_STORAGE_KEY) === 'true',
);

export { localConversionEnabled };

export const setLocalConversionEnabled = (enabled: boolean): void => {
  setEnabled(enabled);
  if (enabled) {
    browserStorage()?.setItem(LOCAL_CONVERSION_STORAGE_KEY, 'true');
  } else {
    browserStorage()?.removeItem(LOCAL_CONVERSION_STORAGE_KEY);
  }
};
