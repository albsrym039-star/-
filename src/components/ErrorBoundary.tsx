import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw, RotateCcw } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { recordHandledError } from '../lib/systemHealth';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'حدث خطأ غير متوقع في عرض الصفحة.',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    recordHandledError('boundary', error);
    console.error('Ledger ErrorBoundary:', error, info);
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen flex items-center justify-center bg-[#f7f5ef] dark:bg-navy-950 p-6"
        >
          <div className="max-w-md w-full bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-8 text-center">
            <BrandLogo size="lg" className="mx-auto mb-5" />
            <h1 className="text-lg font-bold text-navy-900 dark:text-[#f4f1e8] mb-2">
              تعذر تحميل الواجهة مؤقتاً
            </h1>
            <p className="text-sm text-slate-600 dark:text-[#96a7b9] mb-6 leading-relaxed">
              تم رصد الخطأ تلقائياً وحماية بياناتك بالكامل على هذا الجهاز. يمكنك المحاولة مجدداً
              مباشرة أو إعادة تحميل الصفحة.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={this.handleReset}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-semibold text-sm transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                استرداد تلقائي
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-[#e4decf] dark:border-navy-700 bg-[#f7f5ef] dark:bg-navy-850 hover:bg-slate-100 dark:hover:bg-navy-700 text-navy-900 dark:text-[#f4f1e8] text-sm font-medium transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                إعادة التحميل
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
