import { describe, expect, it } from 'vitest';

import { keyboardLayout, type ViewportMetrics } from '@/fork/posting/keyboardLayout';

const phone: ViewportMetrics = {
  frameBottom: 844,
  layoutHeight: 844,
  viewportHeight: 844,
  viewportOffsetTop: 0,
  scale: 1,
};

describe('keyboardLayout', () => {
  it('should cover nothing while the keyboard is closed', () => {
    expect(keyboardLayout(phone)).toEqual({
      keyboardOpen: false,
      coveredHeight: 0,
      visibleHeight: 844,
    });
  });

  it('should return the height that the keyboard covers when the page stays in place', () => {
    expect(keyboardLayout({ ...phone, viewportHeight: 440 })).toEqual({
      keyboardOpen: true,
      coveredHeight: 404,
      visibleHeight: 440,
    });
  });

  it('should cover nothing when the visual viewport moved down to the bottom of the page', () => {
    expect(keyboardLayout({ ...phone, viewportHeight: 440, viewportOffsetTop: 404 })).toEqual({
      keyboardOpen: true,
      coveredHeight: 0,
      visibleHeight: 440,
    });
  });

  it('should cover nothing when the page itself scrolled up above the keyboard', () => {
    expect(keyboardLayout({ ...phone, viewportHeight: 440, frameBottom: 440 })).toEqual({
      keyboardOpen: true,
      coveredHeight: 0,
      visibleHeight: 440,
    });
  });

  it('should return the rest when the page moved only partly', () => {
    expect(
      keyboardLayout({ ...phone, viewportHeight: 440, viewportOffsetTop: 150 }).coveredHeight,
    ).toBe(254);
  });

  it('should never return a negative height', () => {
    expect(
      keyboardLayout({ ...phone, viewportHeight: 440, viewportOffsetTop: 430 }).coveredHeight,
    ).toBe(0);
  });

  it('should not take the toolbars of the browser for a keyboard', () => {
    expect(keyboardLayout({ ...phone, viewportHeight: 760 }).keyboardOpen).toBe(false);
  });

  it('should not take a pinch zoom for a keyboard', () => {
    expect(keyboardLayout({ ...phone, viewportHeight: 422, scale: 2 })).toEqual({
      keyboardOpen: false,
      coveredHeight: 0,
      visibleHeight: 844,
    });
  });
});
