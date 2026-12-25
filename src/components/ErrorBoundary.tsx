import { Component, type ErrorInfo, type ReactNode } from 'react';
import { formatReadableError } from '../lib/firebase';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: formatReadableError(error),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('App ErrorBoundary:', error, info);
  }

  handleReload = (): void => {
    this.setState({ hasError: false, message: '' });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F4F7FA] flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-[#DCE3EC] rounded-2xl p-6 text-center shadow-sm">
            <h1 className="text-lg font-bold text-[#0F2544]">Terjadi Kendala Aplikasi</h1>
            <p className="mt-2 text-sm text-[#4A607A] leading-relaxed">
              {this.state.message || 'Mohon muat ulang halaman untuk melanjutkan.'}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="mt-5 w-full min-h-[44px] rounded-xl bg-[#0F2544] text-white text-sm font-semibold hover:bg-[#17345D] transition-colors cursor-pointer"
            >
              Muat Ulang Halaman
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
