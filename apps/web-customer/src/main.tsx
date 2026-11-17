import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@salon/shared/theme.css';
import './app.css';
import { AuthProvider } from '@salon/shared/auth';
import { SalonDataProvider } from './lib/salon-data';
import App from './App';
import { LanguageProvider } from './lib/language';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LanguageProvider><AuthProvider>
      <SalonDataProvider>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </SalonDataProvider>
    </AuthProvider></LanguageProvider>
  </StrictMode>,
);
