import { createSignal, createUniqueId, onCleanup, Show, type JSX } from 'solid-js';

import looksLikeSecretKey from '@/fork/signer/looksLikeSecretKey';
import { useTranslation } from '@/i18n/useTranslation';
import { SignerError } from '@/nostr/signer/protocol';
import { loginWithSecretKey, needsSecretKey } from '@/nostr/signer/signerStore';

// Long enough for a password manager that fills the field in several steps.
const AUTO_SUBMIT_DELAY_MS = 150;

const SecretKeyLogin = (props: { onLogin: () => void }) => {
  let inputRef: HTMLInputElement | undefined;
  let autoSubmitTimer: ReturnType<typeof setTimeout> | undefined;

  const i18n = useTranslation();
  const inputId = createUniqueId();
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal<string | undefined>();

  const describeError = (err: unknown): string => {
    if (err instanceof SignerError) {
      if (err.code === 'invalid-secret-key') return i18n.t('fork.signer.invalidSecretKey');
      if (err.code === 'timeout') return i18n.t('fork.signer.loginTimeout');
    }
    return i18n.t('fork.signer.loginFailed');
  };

  // The key is read from the field only here, and never put into a signal.
  const takeSecretKey = (): string => {
    const secretKey = inputRef?.value.trim() ?? '';
    if (inputRef != null) inputRef.value = '';
    return secretKey;
  };

  const finishLogin = async (login: Promise<void>) => {
    setError(undefined);
    setPending(true);
    try {
      await login;
      props.onLogin();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setPending(false);
    }
  };

  const handleSubmit: JSX.EventHandler<HTMLFormElement, Event> = (ev) => {
    ev.preventDefault();
    clearTimeout(autoSubmitTimer);
    if (pending() || inputRef == null || inputRef.value.trim().length === 0) return;
    void finishLogin(loginWithSecretKey(takeSecretKey()));
  };

  /**
   * A password manager may fill the field as soon as the page opens. That may
   * log the user in again after a reload, but not right after a logout, so in
   * other cases the user must be in the field.
   */
  const mayAutoSubmit = () => needsSecretKey() || document.activeElement === inputRef;

  const handleInput = () => {
    clearTimeout(autoSubmitTimer);
    setError(undefined);
    autoSubmitTimer = setTimeout(() => {
      if (mayAutoSubmit() && looksLikeSecretKey(inputRef?.value.trim() ?? '')) {
        inputRef?.form?.requestSubmit();
      }
    }, AUTO_SUBMIT_DELAY_MS);
  };

  onCleanup(() => {
    clearTimeout(autoSubmitTimer);
    takeSecretKey();
  });

  return (
    <form class="mt-8 flex flex-col gap-2 border-t border-border pt-4" onSubmit={handleSubmit}>
      <h2 class="font-bold">{i18n.t('fork.signer.secretKeyLogin')}</h2>
      <Show when={needsSecretKey()}>
        <p class="text-sm">{i18n.t('fork.signer.enterAgain')}</p>
      </Show>
      <label class="text-sm" for={inputId}>
        {i18n.t('fork.signer.secretKey')}
      </label>
      <div class="flex gap-2">
        <input
          ref={inputRef}
          id={inputId}
          class="min-w-0 flex-1 rounded-md border border-border bg-bg ring-border placeholder:text-fg-secondary focus:border-border focus:ring-primary"
          type="password"
          name="nostr-secret-key"
          placeholder="nsec1..."
          autocomplete="current-password"
          autocapitalize="off"
          autocorrect="off"
          spellcheck={false}
          onInput={handleInput}
        />
        <button
          type="submit"
          class="shrink-0 rounded-sm bg-primary px-4 py-2 font-bold text-primary-fg disabled:opacity-50"
          disabled={pending()}
        >
          {pending() ? i18n.t('fork.signer.loggingIn') : i18n.t('fork.signer.login')}
        </button>
      </div>
      <Show when={error()}>
        {(message) => (
          <p class="text-sm text-danger" role="alert">
            {message()}
          </p>
        )}
      </Show>
      <p class="text-xs text-fg-secondary">{i18n.t('fork.signer.notSaved')}</p>
      <p class="text-xs text-fg-secondary">{i18n.t('fork.signer.extensionIsSafer')}</p>
    </form>
  );
};

export default SecretKeyLogin;
