import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('Sector Zero UI error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-dvh w-full items-center justify-center bg-[#0B0E11] px-5 text-[#E6EDF3]">
          <div className="w-full max-w-md rounded-2xl border border-[#EF4444]/30 bg-[#141920] p-6 text-center">
            <h1 className="font-display text-3xl font-bold tracking-wide text-white">
              Display error recovered
            </h1>
            <p className="mt-2 text-sm text-[#9BA7B4]">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 min-h-[46px] w-full rounded-xl bg-[#10B981] text-sm font-semibold text-[#0B0E11] hover:bg-[#16CC90]"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
