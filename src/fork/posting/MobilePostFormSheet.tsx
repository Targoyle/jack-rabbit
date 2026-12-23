import { createEffect, createSignal, onCleanup, type Component, type JSX } from 'solid-js';

import { keyboardLayout, type KeyboardLayout } from '@/fork/posting/keyboardLayout';

type MobilePostFormSheetProps = {
  opened: boolean;
  pinned: boolean;
  children: JSX.Element;
};

const MobilePostFormSheet: Component<MobilePostFormSheetProps> = (props) => {
  let sheetRef: HTMLDivElement | undefined;

  const [layout, setLayout] = createSignal<KeyboardLayout>();

  const visible = () => props.opened || props.pinned;
  const keyboardOpen = () => layout()?.keyboardOpen ?? false;
  const fullWidth = () => props.opened || keyboardOpen();

  createEffect(() => {
    const viewport = window.visualViewport;
    if (viewport == null || !visible()) {
      setLayout(undefined);
      return;
    }

    const measure = () => {
      const frame = sheetRef?.offsetParent;
      if (frame == null) return;
      setLayout(
        keyboardLayout({
          frameBottom: frame.getBoundingClientRect().bottom,
          layoutHeight: document.documentElement.clientHeight,
          viewportHeight: viewport.height,
          viewportOffsetTop: viewport.offsetTop,
          scale: viewport.scale,
        }),
      );
    };

    measure();
    viewport.addEventListener('resize', measure);
    viewport.addEventListener('scroll', measure);
    window.addEventListener('scroll', measure);
    onCleanup(() => {
      viewport.removeEventListener('resize', measure);
      viewport.removeEventListener('scroll', measure);
      window.removeEventListener('scroll', measure);
    });
  });

  const style = (): JSX.CSSProperties => {
    const current = layout();
    if (current == null) return {};
    return {
      bottom: `${current.coveredHeight}px`,
      '--post-form-text-max-height': `min(40vh, calc(${current.visibleHeight}px - env(safe-area-inset-top) - 10rem))`,
    };
  };

  return (
    <div
      ref={sheetRef}
      class="right-0 bottom-0 z-10 rounded-t-xl border-t border-border bg-r-sidebar px-2 pt-2 shadow-[0_-4px_16px_rgb(0_0_0/0.25)]"
      classList={{
        absolute: visible(),
        hidden: !visible(),
        'left-0': fullWidth(),
        'left-14': !fullWidth(),
        'pb-1': keyboardOpen(),
        'pb-[calc(env(safe-area-inset-bottom)+0.25rem)]': !keyboardOpen(),
      }}
      style={style()}
    >
      {props.children}
    </div>
  );
};

export default MobilePostFormSheet;
