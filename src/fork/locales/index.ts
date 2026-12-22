import { channelEn, channelJa } from '@/fork/locales/channel';
import { feedbackEn, feedbackJa } from '@/fork/locales/feedback';
import { signerEn, signerJa } from '@/fork/locales/signer';

/**
 * Texts added by the fork. The upstream locale files hold them under the `fork` key,
 * so that merging upstream changes touches one line per language.
 */
export const forkJa = { channel: channelJa, feedback: feedbackJa, signer: signerJa };

export const forkEn = {
  channel: channelEn,
  feedback: feedbackEn,
  signer: signerEn,
} satisfies typeof forkJa;
