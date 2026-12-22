import { JSDOM } from 'jsdom';
import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('window', new JSDOM('', { url: 'https://example.com/' }).window);

const { default: usePersistStatus } = await import('@/hooks/usePersistStatus');

describe('usePersistStatus', () => {
  it('clears the logged-in flag on logout and keeps the agreements', () => {
    const { persistStatus, loggedIn, loggedOut, agreeToToS, didAgreeToToS } = usePersistStatus();
    agreeToToS('example.com');
    loggedIn();
    expect(persistStatus().loggedIn).toBe(true);
    loggedOut();
    expect(persistStatus().loggedIn).toBe(false);
    expect(didAgreeToToS('example.com')).toBe(true);
  });
});
