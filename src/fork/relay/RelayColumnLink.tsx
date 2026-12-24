import { type Component } from 'solid-js';

import { createRelaysColumn } from '@/core/column';
import useConfig from '@/core/useConfig';
import { useRequestCommand } from '@/hooks/useCommandBus';

type RelayColumnLinkProps = {
  relayUrl: string;
  /** Called after the column is added, so that the screens covering it can be closed. */
  onAdded?: () => void;
};

/**
 * The URL of a relay. Pressing it adds a column of that relay, like `wss://` URLs in notes do.
 */
const RelayColumnLink: Component<RelayColumnLinkProps> = (props) => {
  const { saveColumn } = useConfig();
  const request = useRequestCommand();

  const addColumn = () => {
    saveColumn(createRelaysColumn({ name: props.relayUrl, relayUrls: [props.relayUrl] }));
    request({ command: 'moveToLastColumn' }).catch((err) => console.error(err));
    props.onAdded?.();
  };

  return (
    <button
      type="button"
      class="block max-w-full truncate text-start text-sm underline select-text"
      onClick={addColumn}
    >
      {props.relayUrl}
    </button>
  );
};

export default RelayColumnLink;
