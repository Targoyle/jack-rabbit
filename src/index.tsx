/* @refresh reload */
import { render } from 'solid-js/web';

import '@/fork/feedback/errorLog';
import '@/fork/feedback/lifecycleLog';
import '@/index.css';
import App from '@/App';

render(() => <App />, document.getElementById('root') as HTMLElement);
