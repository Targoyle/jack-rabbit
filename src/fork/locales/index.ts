import { channelEn, channelJa } from '@/fork/locales/channel';
import { emojiEn, emojiJa } from '@/fork/locales/emoji';
import { feedbackEn, feedbackJa } from '@/fork/locales/feedback';
import { postingEn, postingJa } from '@/fork/locales/posting';
import { signerEn, signerJa } from '@/fork/locales/signer';
import { updateEn, updateJa } from '@/fork/locales/update';

/**
 * Texts added by the fork. The upstream locale files hold them under the `fork` key,
 * so that merging upstream changes touches one line per language.
 */
export const forkJa = {
  channel: channelJa,
  emoji: emojiJa,
  feedback: feedbackJa,
  posting: postingJa,
  signer: signerJa,
  update: updateJa,
};

export const forkEn = {
  channel: channelEn,
  emoji: emojiEn,
  feedback: feedbackEn,
  posting: postingEn,
  signer: signerEn,
  update: updateEn,
} satisfies typeof forkJa;
