import { createBrowserRouter, RouterProvider } from 'react-router';
import { routes } from '@/routes';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/global.css';
import './styles/dark.css';
import { applyTheme, savedTheme } from '@/lib/theme';
import { InsightsProvider } from '@/lib/state';

// Normalize basename: strip trailing slash so it matches URLs like /lwr/application/ai/c-app
const rawBasePath = (globalThis as any).SFDC_ENV?.basePath;
const basename =
  typeof rawBasePath === 'string' ? rawBasePath.replace(/\/+$/, '') : undefined;
// Apply the remembered theme before the first paint, so a dark-theme user never sees a light flash.
applyTheme(savedTheme());

const router = createBrowserRouter(routes, { basename });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <InsightsProvider>
      <RouterProvider router={router} />
    </InsightsProvider>
  </StrictMode>
);
