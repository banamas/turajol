import '@fontsource-variable/inter';
import '@fontsource/montserrat/600.css';
import '@fontsource/montserrat/700.css';
import '@fontsource/montserrat/800.css';
import './styles.css';

import { QueryClientProvider } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { registerServiceWorker } from './app/serviceWorker';
import { BootstrapProvider } from './lib/bootstrap';
import { I18nProvider, useT } from './lib/i18n';
import { createQueryClient } from './lib/query';
import { initTheme } from './lib/theme';
import { Button, ErrorBoundary, Splash, ToastProvider } from './ui';

/** Приложение водителя: тему с первого кадра ставит index.html (светлая или выбранная водителем тёмная). */
const onDriver = window.location.pathname.startsWith('/driver');
/** Заставка водителя — в цветах его темы (токен фона), без тёмно-синей вспышки между светлыми экранами. */
const bootTone = onDriver ? 'light' : 'brand';

function BootSplash() {
  const t = useT();
  return <Splash tone={bootTone} message={t('common.bootstrap.loading')} />;
}

function BootError({ retry }: { retry: () => void }) {
  const t = useT();
  return (
    <Splash
      tone={bootTone}
      state="error"
      title={t('common.bootstrap.failedTitle')}
      message={t('common.bootstrap.failedBody')}
      action={
        <Button variant="accent" size="lg" icon={<RotateCcw />} onClick={retry}>
          {t('common.actions.retry')}
        </Button>
      }
    />
  );
}

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('В index.html нет элемента #root');

const presetTheme = document.documentElement.dataset.theme;
initTheme();
// Тема персонала не перебивает выбор водителя до того, как его приложение загрузится (useDriverTheme).
if (onDriver && presetTheme) document.documentElement.dataset.theme = presetTheme;
registerServiceWorker();
const queryClient = createQueryClient();

createRoot(rootElement).render(
  <StrictMode>
    <ErrorBoundary>
      <I18nProvider>
        <QueryClientProvider client={queryClient}>
          <ToastProvider>
            <BootstrapProvider fallback={<BootSplash />} renderError={(_error, retry) => <BootError retry={retry} />}>
              <App />
            </BootstrapProvider>
          </ToastProvider>
        </QueryClientProvider>
      </I18nProvider>
    </ErrorBoundary>
  </StrictMode>,
);
