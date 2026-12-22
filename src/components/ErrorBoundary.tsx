import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Something went wrong.' };
  }

  componentDidCatch(error: Error) {
    console.error('Application error boundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#09090B] text-[#F4F3EF] flex items-center justify-center p-6">
          <div className="max-w-md w-full border border-white/10 bg-[#121215] rounded-2xl p-8 text-center">
            <h1 className="font-display text-2xl font-medium tracking-tight mb-3">
              Something interrupted Vesper
            </h1>
            <p className="text-sm text-[#A1A1AA] mb-6 leading-relaxed">
              {this.state.message.startsWith('{')
                ? 'A database permission or connection issue occurred. Please sign in and try again.'
                : this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 text-sm font-medium bg-[#E5A93C] text-[#09090B] rounded-lg hover:bg-[#F2B705] transition-colors whitespace-nowrap"
            >
              Reload app
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
