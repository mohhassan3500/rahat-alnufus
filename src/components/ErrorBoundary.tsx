import { Component, ErrorInfo, ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Handled gracefully by UI fallback
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#F6F7F4] dark:bg-[#0E1311] text-[#1C2420] dark:text-[#EDF2EE] flex items-center justify-center p-6"
        >
          <div className="max-w-sm w-full bg-white dark:bg-[#171F1B] rounded-3xl border border-stone-200 dark:border-stone-800 p-6 text-center space-y-4 shadow-sm">
            <h1 className="font-display text-2xl font-bold">راحة النفوس والقلوب (ب)</h1>
            <p className="text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
              حدث عارض مؤقت أثناء عرض الصفحة. اضغط على الزر أدناه لإعادة فتح التطبيق بسلاسة.
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false });
                window.location.reload();
              }}
              className="w-full min-h-[46px] rounded-xl bg-[#156C36] text-white text-sm font-medium hover:bg-[#11572B] transition-colors"
            >
              إعادة تحميل التطبيق
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
