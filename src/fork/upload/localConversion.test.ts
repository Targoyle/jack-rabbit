import { afterEach, describe, expect, it, vi } from 'vitest';

const load = async (stored: Record<string, string>) => {
  const items = new Map(Object.entries(stored));
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
      removeItem: (key: string) => items.delete(key),
    },
  });
  vi.resetModules();
  return { items, ...(await import('@/fork/upload/localConversion')) };
};

describe('localConversionEnabled', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should be off until the user turns it on', async () => {
    const { localConversionEnabled } = await load({});
    expect(localConversionEnabled()).toBe(false);
  });

  it('should remember the choice', async () => {
    const { items, localConversionEnabled, setLocalConversionEnabled } = await load({});
    setLocalConversionEnabled(true);
    expect(localConversionEnabled()).toBe(true);

    const reopened = await load(Object.fromEntries(items));
    expect(reopened.localConversionEnabled()).toBe(true);
    reopened.setLocalConversionEnabled(false);
    expect(reopened.localConversionEnabled()).toBe(false);
    expect(reopened.items.size).toBe(0);
  });
});
