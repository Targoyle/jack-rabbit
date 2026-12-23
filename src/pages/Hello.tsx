import { createSignal, onMount, Show, type Component } from 'solid-js';

import { useNavigate } from '@solidjs/router';

import SignerExtensions from '@/components/SignerExtensions';
import SafeLink from '@/components/utils/SafeLink';
import { repositoryUrl, sourceUrl, upstreamUrl } from '@/fork/forkInfo';
import SecretKeyLogin from '@/fork/signer/SecretKeyLogin';
import usePersistStatus from '@/hooks/usePersistStatus';
import { useTranslation } from '@/i18n/useTranslation';
import { loginWithExtension, needsSecretKey } from '@/nostr/signer/signerStore';
import resolveAsset from '@/utils/resolveAsset';

type SignerStatus = 'checking' | 'available' | 'unavailable';

const useSignerStatus = () => {
  const [signerStatus, setSignerStatus] = createSignal<SignerStatus>('checking');

  const checkStatus = () => {
    if (window.nostr != null) {
      setSignerStatus('available');
    } else {
      setSignerStatus('unavailable');
    }
  };

  onMount(() => {
    let count = 0;
    const intervalId = setInterval(() => {
      checkStatus();
      if (count >= 10) clearInterval(intervalId);
      count += 1;
    }, 1000);
  });

  return signerStatus;
};

const Hello: Component = () => {
  const i18n = useTranslation();
  const signerStatus = useSignerStatus();
  const navigate = useNavigate();
  const { persistStatus, loggedIn } = usePersistStatus();

  const handleLogin = () => {
    loggedIn();
    navigate('/');
  };

  const handleExtensionLogin = () => {
    loginWithExtension();
    handleLogin();
  };

  onMount(() => {
    if (persistStatus().loggedIn && !needsSecretKey()) {
      navigate('/');
    }
  });

  return (
    <div class="mx-auto flex max-w-screen-sm flex-col items-center p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] text-fg">
      <div class="flex flex-col items-center gap-4 rounded-sm p-4">
        <img src={resolveAsset('images/jack-rabbit_256.png')} width="96" alt="logo" height="96" />
        <h1 class="text-5xl font-black text-primary">
          <span class="text-link">Jack</span>Rabbit
        </h1>
        <div>JackRabbit is a Web client for Nostr.</div>
        <div class="text-sm text-fg-secondary">
          An unofficial, modified version of{' '}
          <SafeLink class="underline hover:text-fg-tertiary" href={upstreamUrl}>
            Rabbit
          </SafeLink>
          .
        </div>
      </div>
      <div class="rounded-md p-8 shadow-md">
        {/*
          The three states share one grid cell, and the tallest one is always laid
          out, so that the fields below do not move when the check finishes.
        */}
        <div class="grid *:col-start-1 *:row-start-1">
          <Show when={signerStatus() === 'checking'}>
            <p class="place-self-center text-center">{i18n.t('hello.signerChecking')}</p>
          </Show>
          <div classList={{ invisible: signerStatus() !== 'unavailable' }}>
            <h2 class="font-bold">{i18n.t('fork.signer.extensionNotFound')}</h2>
            <p>{i18n.t('fork.signer.extensionNotFoundMessage')}</p>
            <SignerExtensions />
            <div class="flex flex-col items-center gap-2">
              <p class="text-sm">{i18n.t('hello.reloadAfterInstall')}</p>
              <button
                class="rounded-sm border border-primary px-4 py-2 text-sm font-bold text-primary hover:text-primary-hover"
                onClick={() => window.location.reload()}
              >
                {i18n.t('hello.reload')}
              </button>
            </div>
          </div>
          <Show when={signerStatus() === 'available'}>
            <button
              class="place-self-center rounded-sm bg-primary p-4 text-lg font-bold text-primary-fg hover:shadow-md"
              onClick={handleExtensionLogin}
            >
              {i18n.t('hello.loginWithSigner')}
            </button>
          </Show>
        </div>
        <SecretKeyLogin onLogin={handleLogin} />
      </div>
      <div class="mt-4 flex flex-col items-center gap-1.5 text-center text-xs text-fg-secondary">
        <p>
          <span class="inline-block">
            Copyright &copy; 2023, 2024{' '}
            <SafeLink class="underline hover:text-fg-tertiary" href="https://github.com/syusui-s/">
              Shusui Moyatani
            </SafeLink>
          </span>{' '}
          <span class="inline-block">
            and{' '}
            <SafeLink
              class="underline hover:text-fg-tertiary"
              href="https://github.com/syusui-s/rabbit/graphs/contributors"
            >
              Rabbit contributors
            </SafeLink>
          </span>
        </p>
        <p>
          <span class="inline-block">Modifications copyright &copy; 2026 Targoyle</span>{' '}
          <span class="inline-block">
            and{' '}
            <SafeLink class="underline hover:text-fg-tertiary" href={repositoryUrl}>
              JackRabbit contributors
            </SafeLink>
          </span>
        </p>
        <p>
          <SafeLink class="underline hover:text-fg-tertiary" href={sourceUrl}>
            Source code (AGPL-3.0-or-later)
          </SafeLink>
        </p>
      </div>
    </div>
  );
};

export default Hello;
