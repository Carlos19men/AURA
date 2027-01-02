import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/commissioner/flar.css';
import { App } from './App';
import { getAppConfig } from './config/app-config';
import './styles/tokens.css';
import './styles/global.css';

const ROOT_ELEMENT_ID = 'root';

// Validate environment configuration on startup before rendering the UI.
getAppConfig();

const rootElement = document.getElementById(ROOT_ELEMENT_ID);

if (!rootElement) {
  throw new Error(`Missing root element #${ROOT_ELEMENT_ID}.`);
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
