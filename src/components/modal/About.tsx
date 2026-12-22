import { type Component, createResource, createSignal, For, Show } from 'solid-js';

import BasicModal from '@/components/modal/BasicModal';
import SafeLink from '@/components/utils/SafeLink';
import FeedbackDialog from '@/fork/feedback/FeedbackDialog';
import { commit, forkAuthorPubkey, repositoryUrl, sourceUrl, upstreamUrl } from '@/fork/forkInfo';
import WasmTierLabel from '@/fork/WasmTierLabel';
import useModalState from '@/hooks/useModalState';
import { useTranslation } from '@/i18n/useTranslation';
import resolveAsset from '@/utils/resolveAsset';

type AboutProps = {
  onClose: () => void;
};

type PackageInfo = {
  self: {
    name: string;
    author: string;
    version: string;
    homepage: string;
    licenseSpdx: string;
    licenseText: string;
  };
  packages: {
    name: string;
    version: string;
    licenseSpdx: string;
    licenseText: string;
  }[];
};

const fetchPackageInfo = async (): Promise<PackageInfo> => {
  const res = await fetch(resolveAsset('packageInfo.json'));
  const body = await res.text();
  return JSON.parse(body) as PackageInfo;
};

const authorPubkey = '96203d66276e3214ea93b6c78a577c3c9a7279f9ee7e51b22f3b8c17643a819c';

const About: Component<AboutProps> = (props) => {
  const i18n = useTranslation();

  const { showProfile } = useModalState();

  const [packageInfo] = createResource(fetchPackageInfo);
  const [showFeedback, setShowFeedback] = createSignal(false);

  return (
    <BasicModal onClose={props.onClose}>
      <div class="p-8">
        <div class="flex flex-col items-center pt-8">
          <img
            src={resolveAsset('images/jack-rabbit_app_256.png')}
            alt="Logo"
            width="64"
            height="64"
          />

          <h1 class="my-4">
            JackRabbit{' '}
            <span id="app-version">
              <Show when={commit} fallback="(dev)">
                {' '}
                ({commit})
              </Show>
            </span>
          </h1>
          <p class="text-sm">
            An unofficial version of{' '}
            <SafeLink class="text-link underline" href={upstreamUrl}>
              Rabbit
            </SafeLink>
            , modified since 2026-12-21.
          </p>
          <WasmTierLabel />
        </div>

        <div class="my-4 flex justify-center gap-3">
          <SafeLink
            class="rounded-sm border-2 border-primary px-4 py-2 font-bold text-primary hover:border-primary-hover hover:text-primary-hover"
            href={sourceUrl}
          >
            {i18n.t('about.sourceCode')}
          </SafeLink>
          <button
            type="button"
            class="rounded-sm border-2 border-primary px-4 py-2 font-bold text-primary hover:border-primary-hover hover:text-primary-hover"
            onClick={() => setShowFeedback(true)}
          >
            {i18n.t('about.bugReport')}
          </button>
        </div>
        <Show when={showFeedback()}>
          <FeedbackDialog onClose={() => setShowFeedback(false)} />
        </Show>

        <h2 class="my-4 text-xl font-bold">{i18n.t('about.termOfService')}</h2>

        <p class="my-4">
          Copyright &copy; 2023, 2024{' '}
          <button
            type="button"
            class="inline text-link underline"
            onClick={() => showProfile(authorPubkey)}
          >
            Shusui Moyatani
          </button>{' '}
          and{' '}
          <SafeLink
            class="text-link underline"
            href="https://github.com/syusui-s/rabbit/graphs/contributors"
          >
            Rabbit contributors
          </SafeLink>
          <br />
          Modifications copyright &copy; 2026{' '}
          <button
            type="button"
            class="inline text-link underline"
            onClick={() => showProfile(forkAuthorPubkey)}
          >
            Targoyle
          </button>{' '}
          and{' '}
          <SafeLink class="text-link underline" href={repositoryUrl}>
            JackRabbit contributors
          </SafeLink>
        </p>

        <pre class="max-h-96 overflow-auto rounded-sm bg-bg-tertiary p-2 text-sm">
          {i18n.t('about.agplText')}
        </pre>

        <p>
          <SafeLink class="text-link underline" href="https://gpl.mhatta.org/agpl.ja.html">
            {i18n.t('about.agplTranslationJa')}
          </SafeLink>
        </p>

        <pre class="scrollbar max-h-96 overflow-auto rounded-sm bg-bg-tertiary p-4 text-xs">
          {packageInfo()?.self.licenseText}
        </pre>

        <details class="my-4">
          <summary class="cursor-pointer">
            <h2 class="inline text-xl font-bold">{i18n.t('about.usingLibraries')}</h2>
          </summary>

          <For each={packageInfo()?.packages ?? []}>
            {(p) => (
              <details class="mt-2">
                <summary class="cursor-pointer">
                  <h3 class="inline font-mono">
                    {p.name}@{p.version} ({p.licenseSpdx})
                  </h3>
                </summary>
                <pre class="scrollbar mt-2 max-h-96 overflow-auto rounded-sm bg-bg-tertiary p-4 text-xs">
                  {p.licenseText}
                </pre>
              </details>
            )}
          </For>
        </details>
      </div>
    </BasicModal>
  );
};

export default About;
