import { Component, type ErrorInfo, type ReactNode } from 'react';

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  error: Error | null;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (import.meta.env.DEV) {
      console.error('Ошибка интерфейса приложения:', error, info.componentStack);
    } else {
      console.error('Ошибка интерфейса приложения');
    }
  }

  render() {
    const { error } = this.state;
    if (!error) {
      return this.props.children;
    }

    return (
      <div className="ios-canvas flex min-h-[100dvh] items-center justify-center p-4">
        <div className="ios-sheet w-full max-w-md space-y-4 rounded-3xl p-6">
          <div className="space-y-1.5">
            <h1 className="text-base font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
              Произошла ошибка интерфейса
            </h1>
            <p className="text-[13px] leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
              Экран временно не удалось отобразить. Попробуйте обновить страницу или вернуться к списку.
            </p>
          </div>

          {import.meta.env.DEV && error.message && (
            <div className="max-h-28 overflow-auto rounded-2xl border border-slate-900/[0.1] bg-slate-900/[0.04] px-3 py-2 font-mono text-xs text-[#3A3A3C] dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-[#D1D1D6]">
              {error.message}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="ios-btn-blue inline-flex h-9 items-center justify-center rounded-full px-4 text-xs font-semibold"
            >
              Обновить страницу
            </button>
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              className="ios-pill-btn inline-flex h-9 items-center justify-center rounded-full border border-slate-900/[0.14] bg-white px-4 text-xs font-medium text-[#1C1C1E] transition hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
            >
              Попробовать продолжить
            </button>
          </div>
        </div>
      </div>
    );
  }
}
