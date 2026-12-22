import { Show, onMount, type Component } from 'solid-js';

import { updateAvailable, watchForUpdate } from '@/fork/update/updateAvailable';
import { useTranslation } from '@/i18n/useTranslation';
import isMobile from '@/utils/isMobile';

const CORNER =
  'right-[calc(env(safe-area-inset-right)+1rem)] bottom-[calc(env(safe-area-inset-bottom)+1.25rem)]';
const CORNER_FROM_SM =
  'sm:right-[calc(env(safe-area-inset-right)+1rem)] sm:bottom-[calc(env(safe-area-inset-bottom)+1.25rem)]';

/**
 * A phone has the post button at the bottom centre while the window is narrower
 * than `sm`, so the notice goes right above it. The width stays within the one
 * of the post form, which opens over the same place and then hides the notice.
 */
const ABOVE_POST_BUTTON =
  'max-sm:bottom-[calc(env(safe-area-inset-bottom)+6rem)] max-sm:left-[50vw] max-sm:max-w-[calc(100vw-10rem)] max-sm:-translate-x-1/2';

/**
 * One line that tells that a newer version is out, with a button to reload.
 * It is `absolute` in the frame of the page, below the dialogs and the post form.
 */
const UpdateNotice: Component = () => {
  const i18n = useTranslation();
  const mobile = isMobile();

  onMount(watchForUpdate);

  return (
    <Show when={updateAvailable()}>
      <div
        role="status"
        class="absolute z-5 flex items-center gap-1.5 rounded-md border border-border bg-bg py-1 pr-1 pl-2.5 text-xs whitespace-nowrap text-fg shadow-md"
        classList={{
          [CORNER]: !mobile,
          [`${ABOVE_POST_BUTTON} ${CORNER_FROM_SM}`]: mobile,
        }}
      >
        <span class="min-w-0 truncate">
          <Show when={mobile} fallback={i18n.t('fork.update.available')}>
            <span class="sm:hidden">{i18n.t('fork.update.availableShort')}</span>
            <span class="max-sm:hidden">{i18n.t('fork.update.available')}</span>
          </Show>
        </span>
        <button
          type="button"
          class="shrink-0 rounded-sm bg-primary px-2.5 py-1.5 font-bold text-primary-fg hover:bg-primary-hover"
          onClick={() => window.location.reload()}
        >
          {i18n.t('fork.update.reload')}
        </button>
      </div>
    </Show>
  );
};

export default UpdateNotice;
