import { createRoot } from 'react-dom/client';
import '@fontsource/ibm-plex-sans-thai/400.css';
import '@fontsource/ibm-plex-sans-thai/500.css';
import '@fontsource/ibm-plex-sans-thai/600.css';
import '@fontsource/ibm-plex-sans-thai/700.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/prompt/600.css';
import '@fontsource/prompt/700.css';
import '@fontsource/prompt/800.css';
import './ui/theme.css';
import * as React from 'react';
import * as jsx from 'react/jsx-runtime';
import * as sdk from './sdk';
import { startDevice } from './state/device';
import { App } from './ui/App';

// labs are built without these and take them from here, so every lab shares one React and one set of stores
(globalThis as any).__LABVERSE__ = { react: React, 'react/jsx-runtime': jsx, '@sdk': sdk };
startDevice();

createRoot(document.getElementById('root')!).render(<App />);
