import { type Component, createSignal, onCleanup, onMount, Show } from 'solid-js';

import { Portal } from 'solid-js/web';

import BasicModal from '@/components/modal/BasicModal';
import useConfig from '@/core/useConfig';
import { feedbackClient, type SendResult } from '@/fork/feedback/client';
import { collectDiagnostics } from '@/fork/feedback/collect';
import { redact } from '@/fork/feedback/redact';
import { buildDiagnosticText, buildReportBody, MAX_COMMENT_LENGTH } from '@/fork/feedback/report';
import { useTranslation } from '@/i18n/useTranslation';
import usePool, { relaySocketRegistry } from '@/nostr/usePool';

type FeedbackDialogProps = {
  onClose: () => void;
};

/** How long the copy button shows how it went. */
const COPY_LABEL_MS = 2_500;

/**
 * For browsers that refuse `navigator.clipboard`: copies through a selection.
 * The text goes into a field made for it, because it is not on the screen in one piece.
 */
const copyBySelecting = (text: string, parent: HTMLElement): boolean => {
  const field = document.createElement('textarea');
  field.value = text;
  field.readOnly = true;
  field.setAttribute('aria-hidden', 'true');
  // 16px keeps iOS from zooming in on the field.
  field.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px';
  parent.appendChild(field);
  field.focus();
  field.select();
  field.setSelectionRange(0, text.length);
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field.remove();
  }
};

const FeedbackDialog: Component<FeedbackDialogProps> = (props) => {
  const i18n = useTranslation();
  const pool = usePool();
  const { config } = useConfig();
  const client = feedbackClient();

  let dialogRef: HTMLDivElement | undefined;
  let diagnosticRef: HTMLTextAreaElement | undefined;
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  const [comment, setComment] = createSignal('');
  const [diagnosticText, setDiagnosticText] = createSignal<string>();
  const [available, setAvailable] = createSignal<boolean>();
  const [sending, setSending] = createSignal(false);
  const [result, setResult] = createSignal<SendResult>();
  const [copied, setCopied] = createSignal<'copied' | 'copyManually'>();

  const unavailable = () => available() === false;
  const sent = () => result()?.type === 'sent';
  const canSend = () => available() === true && diagnosticText() != null && !sending() && !sent();

  onMount(() => {
    client
      .checkAvailability()
      .then(setAvailable)
      .catch(() => setAvailable(false));

    collectDiagnostics({
      connectionStatus: pool().listConnectionStatus(),
      relaySnapshots: relaySocketRegistry.snapshot(Date.now()),
      relayCount: config().relayUrls.length,
      columnTypes: config().columns.map((column) => column.columnType),
    })
      .then((diagnostics) => setDiagnosticText(buildDiagnosticText(diagnostics)))
      .catch((err) => {
        console.error('failed to collect diagnostics', err);
        setDiagnosticText(`failed to collect diagnostics: ${redact(String(err))}`);
      });
  });

  onCleanup(() => clearTimeout(copyTimer));

  const handleSend = () => {
    const text = diagnosticText();
    if (!canSend() || text == null) return;

    setSending(true);
    setResult(undefined);
    client
      .send(buildReportBody(comment(), text))
      .then(setResult)
      .catch((err) => console.error('failed to send the report', err))
      .finally(() => setSending(false));
  };

  const handleCopy = async () => {
    const diagnostics = diagnosticText();
    if (diagnostics == null) return;

    // The same text as the one that is sent, so that the comment is not lost.
    const text = buildReportBody(comment(), diagnostics);
    let ok: boolean;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      ok = dialogRef != null && copyBySelecting(text, dialogRef);
      // Leaves the longer part selected for copying by hand.
      if (!ok) {
        diagnosticRef?.focus();
        diagnosticRef?.select();
      }
    }
    setCopied(ok ? 'copied' : 'copyManually');
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => setCopied(undefined), COPY_LABEL_MS);
  };

  const statusText = (): string => {
    if (sending()) return i18n.t('fork.feedback.sending');

    const current = result();
    switch (current?.type) {
      case 'sent':
        if (current.id == null) return i18n.t('fork.feedback.sent');
        return [
          i18n.t('fork.feedback.sent'),
          `${i18n.t('fork.feedback.receipt')}${current.id}`,
          i18n.t('fork.feedback.receiptNote'),
        ].join('\n');
      case 'rateLimited':
        return i18n.t('fork.feedback.rateLimited');
      case 'rejected':
        return [
          i18n.t('fork.feedback.rejected', { status: current.status }),
          i18n.t('fork.feedback.copyHint'),
        ].join('\n');
      case 'unreachable':
        return [i18n.t('fork.feedback.unreachable'), i18n.t('fork.feedback.copyHint')].join('\n');
      default:
        break;
    }

    if (unavailable()) return i18n.t('fork.feedback.unavailable');
    if (available() == null) return i18n.t('fork.feedback.checking');
    return '';
  };

  return (
    // Outside the About dialog, so that it covers that dialog instead of scrolling with it.
    <Portal>
      <BasicModal onClose={() => props.onClose()}>
        <div
          ref={dialogRef}
          class="flex flex-col gap-4 p-4"
          role="dialog"
          aria-labelledby="feedback-title"
        >
          <h2 id="feedback-title" class="text-xl font-bold">
            {i18n.t('fork.feedback.title')}
          </h2>

          <p class="text-sm">{i18n.t('fork.feedback.description')}</p>

          <div class="flex flex-col items-start gap-1">
            <label class="font-bold" for="feedback-comment">
              {i18n.t('fork.feedback.comment')}
            </label>
            <textarea
              id="feedback-comment"
              class="w-full rounded-md border-border bg-bg ring-border focus:border-border focus:ring-primary disabled:bg-bg-tertiary"
              rows="4"
              maxlength={MAX_COMMENT_LENGTH}
              value={comment()}
              disabled={sending() || sent()}
              onInput={(ev) => setComment(ev.currentTarget.value)}
            />
          </div>

          <div class="flex flex-col items-start gap-1">
            <label class="font-bold" for="feedback-diagnostics">
              {i18n.t('fork.feedback.diagnostics')}
            </label>
            <textarea
              id="feedback-diagnostics"
              ref={diagnosticRef}
              class="scrollbar w-full rounded-md border-border bg-bg-tertiary font-mono text-xs ring-border focus:border-border focus:ring-primary"
              rows="12"
              readonly
              value={diagnosticText() ?? ''}
              placeholder={i18n.t('fork.feedback.collecting')}
            />
          </div>

          <div class="text-sm break-all whitespace-pre-wrap" role="status" aria-live="polite">
            {statusText()}
          </div>

          <div class="flex flex-wrap gap-2">
            <Show when={!unavailable()}>
              <button
                type="button"
                class="rounded-sm border border-transparent p-2 font-bold text-primary-fg"
                classList={{
                  'bg-primary hover:bg-primary-hover': canSend(),
                  'bg-primary-disabled': !canSend(),
                }}
                disabled={!canSend()}
                onClick={handleSend}
              >
                {i18n.t('fork.feedback.send')}
              </button>
            </Show>
            <button
              type="button"
              class="rounded-sm border border-primary p-2 font-bold text-primary hover:border-primary-hover hover:text-primary-hover"
              disabled={diagnosticText() == null}
              onClick={() => {
                handleCopy().catch((err) => console.error('failed to copy', err));
              }}
            >
              {i18n.t(`fork.feedback.${copied() ?? 'copy'}`)}
            </button>
            <button
              type="button"
              class="rounded-sm border border-primary p-2 font-bold text-primary hover:border-primary-hover hover:text-primary-hover"
              onClick={() => props.onClose()}
            >
              {i18n.t(`fork.feedback.${unavailable() || sent() ? 'close' : 'cancel'}`)}
            </button>
          </div>
        </div>
      </BasicModal>
    </Portal>
  );
};

export default FeedbackDialog;
