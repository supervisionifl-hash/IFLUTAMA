import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AppearanceProvider } from './lib/AppearanceContext.tsx';
import { BrandingProvider } from './lib/BrandingContext.tsx';
import { CopyProvider } from './lib/CopyContext.tsx';
import { LiquidThemeProvider } from './lib/LiquidThemeContext.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <LiquidThemeProvider>
    <AppearanceProvider>
      <BrandingProvider>
        <CopyProvider>
          <App />
        </CopyProvider>
      </BrandingProvider>
    </AppearanceProvider>
  </LiquidThemeProvider>
);
