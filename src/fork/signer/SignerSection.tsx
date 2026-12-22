import { createSignal, Show } from 'solid-js';

import Section from '@/components/modal/config/Section';
import usePersistStatus from '@/hooks/usePersistStatus';
import { useTranslation } from '@/i18n/useTranslation';
import { localSession, logout, signerKind } from '@/nostr/signer/signerStore';

/** Shows the login method of this tab, with a button to log out. */
const SignerSection = () => {
  const i18n = useTranslation();
  const { loggedOut } = usePersistStatus();
  const [pending, setPending] = createSignal(false);

  const isLocal = () => signerKind() === 'local';

  const handleLogout = async () => {
    setPending(true);
    await logout();
    loggedOut();
    // Loading the page again also drops what the app keeps in memory for the
    // account: the public key, decrypted messages, and cached events.
    // Leaving out the hash returns to the top page.
    window.location.replace(window.location.pathname + window.location.search);
  };

  return (
    <Section title={i18n.t('fork.signer.loginMethod')}>
      <p class="py-1">
        {isLocal() ? i18n.t('fork.signer.methodSecretKey') : i18n.t('fork.signer.methodExtension')}
      </p>
      <Show when={localSession()}>
        {(session) => (
          <p class="text-sm text-fg-secondary">
            {session().backend === 'wasm'
              ? i18n.t('fork.signer.heldByWasm')
              : i18n.t('fork.signer.heldByJavaScript')}
          </p>
        )}
      </Show>
      <p class="py-1 text-sm text-fg-secondary">
        {isLocal() ? i18n.t('fork.signer.logoutSecretKey') : i18n.t('fork.signer.logoutExtension')}
      </p>
      <button
        type="button"
        class="rounded-sm border border-primary px-4 py-1 font-bold text-primary disabled:opacity-50"
        disabled={pending()}
        onClick={() => {
          handleLogout().catch((err) => console.error('failed to log out', err));
        }}
      >
        {i18n.t('fork.signer.logout')}
      </button>
    </Section>
  );
};

export default SignerSection;
