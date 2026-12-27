import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || '予期しない問題が発生しました。',
    };
  }

  componentDidCatch(error: Error) {
    console.error('ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] px-4 text-[var(--text-ink)]">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center space-y-4">
            <div className="font-kyokasho text-4xl font-semibold">写。</div>
            <h1 className="text-base font-semibold">画面の表示で問題が発生しました</h1>
            <p className="text-xs leading-relaxed text-[var(--text-muted)]">
              再読み込みをお試しください。改善しない場合は管理者へお知らせください。
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg bg-[var(--accent-ai)] px-5 py-2.5 text-sm font-medium text-white hover:bg-[var(--accent-ai-hover)]"
            >
              画面を再読み込み
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
