import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { App } from './App';
import { loadConfig } from './config';
import { ConfigProvider } from './config-provider';
import { getBrowserStorage } from './persistence/persistence-middleware';
import { restoreSnapshot } from './persistence/restore-snapshot';
import { createAppStore } from './store';
import '../shared/styles/tokens.css';
import '../shared/styles/base.css';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root element #root is missing from index.html');
}

const configResult = loadConfig();

createRoot(container).render(
  <StrictMode>
    {configResult.match(
      (config) => {
        // The restored snapshot is the preloaded state, so the first render shows the resumed step.
        const store = createAppStore(restoreSnapshot(getBrowserStorage(), Date.now()), config);
        return (
          <ConfigProvider config={config}>
            <Provider store={store}>
              <App />
            </Provider>
          </ConfigProvider>
        );
      },
      () => (
        <p role="alert">La aplicación no está configurada</p>
      ),
    )}
  </StrictMode>,
);
