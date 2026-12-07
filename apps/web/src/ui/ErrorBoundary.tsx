import { House, OctagonAlert, RotateCcw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { Button, buttonClasses } from './Button';
import { EmptyState } from './EmptyState';

export interface ErrorFallbackProps {
  error: Error;
  reset: () => void;
}

/** Экран «что-то пошло не так»: понятные слова, повтор и выход на главную — без тупика. */
export function ErrorFallback({ error, reset }: ErrorFallbackProps) {
  const t = useT();
  return (
    <div role="alert" className="grid min-h-[50dvh] place-items-center">
      <EmptyState
        size="lg"
        icon={OctagonAlert}
        title={t('common.errors.title')}
        description={
          <>
            <p>{t('common.errors.body')}</p>
            {import.meta.env.DEV && (
              <pre className="mt-4 max-w-xl overflow-auto rounded-lg bg-surface-2 p-3 text-left text-xs text-ink-muted">
                {error.message}
              </pre>
            )}
          </>
        }
        action={
          <>
            <Button icon={<RotateCcw />} onClick={reset}>
              {t('common.actions.retry')}
            </Button>
            {/* Обычная ссылка: граница может стоять выше роутера. */}
            <a href="/" className={buttonClasses({ variant: 'secondary' })}>
              <House aria-hidden="true" />
              {t('common.notFound.home')}
            </a>
          </>
        }
      />
    </div>
  );
}

export interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: (props: ErrorFallbackProps) => ReactNode;
  /** Смена ключа сбрасывает ошибку (например, переход на другой адрес). */
  resetKey?: unknown;
  onError?: (error: Error, info: ErrorInfo) => void;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/** Ошибка в одном экране не должна ронять всё приложение (и демонстрацию жюри). */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ui] необработанная ошибка экрана', error, info.componentStack);
    this.props.onError?.(error, info);
  }

  override componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.error && !Object.is(prevProps.resetKey, this.props.resetKey)) this.reset();
  }

  private readonly reset = (): void => {
    this.setState({ error: null });
  };

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    const render = this.props.fallback ?? ((props: ErrorFallbackProps) => <ErrorFallback {...props} />);
    return render({ error, reset: this.reset });
  }
}
