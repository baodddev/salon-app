import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './styles/tokens.css';
import './styles/app.css';
import { AuthProvider } from '@salon/shared/auth';
import { SalonDataProvider } from './lib/salon-data';
import { LanguageProvider } from './lib/language';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LanguageProvider>
      <AuthProvider>
        <SalonDataProvider>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </SalonDataProvider>
      </AuthProvider>
    </LanguageProvider>
  </StrictMode>,
);
