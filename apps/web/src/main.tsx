import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ensureRandomUUID } from '@robbie-brain/ui';
import { App } from './App';
import '@robbie-brain/ui/styles.css';

ensureRandomUUID();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
