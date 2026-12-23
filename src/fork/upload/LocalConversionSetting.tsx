import { localConversionEnabled, setLocalConversionEnabled } from '@/fork/upload/localConversion';
import { useTranslation } from '@/i18n/useTranslation';

/** The switch of the experiment, in the posting settings. */
const LocalConversionSetting = () => {
  const i18n = useTranslation();

  return (
    <label class="mb-2 flex cursor-pointer items-start gap-2 rounded-sm border border-border p-2 shadow-sm">
      <input
        type="checkbox"
        class="mt-1 rounded-sm border-border text-primary focus:ring-primary"
        checked={localConversionEnabled()}
        onChange={(ev) => setLocalConversionEnabled(ev.currentTarget.checked)}
      />
      <span>
        {i18n.t('fork.posting.localConversion')}
        <span class="block text-sm text-fg-secondary">
          {i18n.t('fork.posting.localConversionDescription')}
        </span>
      </span>
    </label>
  );
};

export default LocalConversionSetting;
