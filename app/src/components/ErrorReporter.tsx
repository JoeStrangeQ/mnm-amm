'use client';

import { Component, ReactNode, useEffect, useRef, useCallback, useState } from 'react';

// --- Error Toast ---
function ErrorToast({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <div style={{
      position: 'fixed', bottom: 20, right: 20, zIndex: 99999,
      background: '#1a1a2e', border: '1px solid #e74c3c', borderRadius: 8,
      padding: '12px 20px', color: '#f0f0f0', fontSize: 14,
      boxShadow: '0 4px 12px rgba(0,0,0,0.3)', maxWidth: 360,
    }}>
      ⚠️ Error detected — our team has been notified
    </div>
  );
}

// --- Dedup + Rate Limit helpers ---
const recentErrors = new Map<string, number>();
let reportCount = 0;
let reportWindowStart = 0;

function shouldReport(key: string): boolean {
  const now = Date.now();
  // Dedup: same error within 60s
  const last = recentErrors.get(key);
  if (last && now - last < 60_000) return false;
  // Rate limit: 5/min
  if (now - reportWindowStart > 60_000) {
    reportCount = 0;
    reportWindowStart = now;
  }
  if (reportCount >= 5) return false;
  recentErrors.set(key, now);
  reportCount++;
  return true;
}

async function sendReport(data: { message: string; stack?: string; url?: string; component?: string; timestamp: string }) {
  try {
    await fetch('/api/error-report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  } catch {
    // never let reporting break the app
  }
}

// --- Global Handler Hook ---
function useGlobalErrorHandlers(onError: () => void) {
  useEffect(() => {
    const handleError = (event: ErrorEvent) => {
      const key = `${event.message}:${event.filename}:${event.lineno}`;
      if (!shouldReport(key)) return;
      sendReport({
        message: event.message,
        stack: event.error?.stack?.slice(0, 500),
        url: window.location.href,
        timestamp: new Date().toISOString(),
      });
      onError();
    };

    const handleRejection = (event: PromiseRejectionEvent) => {
      const msg = event.reason?.message || String(event.reason);
      const key = `rejection:${msg}`;
      if (!shouldReport(key)) return;
      sendReport({
        message: `Unhandled Promise Rejection: ${msg}`,
        stack: event.reason?.stack?.slice(0, 500),
        url: window.location.href,
        timestamp: new Date().toISOString(),
      });
      onError();
    };

    window.addEventListener('error', handleError);
    window.addEventListener('unhandledrejection', handleRejection);
    return () => {
      window.removeEventListener('error', handleError);
      window.removeEventListener('unhandledrejection', handleRejection);
    };
  }, [onError]);
}

// --- Error Boundary ---
interface EBProps { children: ReactNode; onError: () => void }
interface EBState { hasError: boolean }

class ErrorBoundary extends Component<EBProps, EBState> {
  state: EBState = { hasError: false };

  static getDerivedStateFromError(): EBState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    const key = `boundary:${error.message}`;
    if (!shouldReport(key)) return;
    sendReport({
      message: error.message,
      stack: error.stack?.slice(0, 500),
      url: typeof window !== 'undefined' ? window.location.href : '',
      component: info.componentStack?.slice(0, 200),
      timestamp: new Date().toISOString(),
    });
    this.props.onError();
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 40, textAlign: 'center', color: '#e74c3c' }}>
          <h2>Something went wrong</h2>
          <button onClick={() => this.setState({ hasError: false })} style={{
            marginTop: 16, padding: '8px 16px', background: '#e74c3c', color: '#fff',
            border: 'none', borderRadius: 6, cursor: 'pointer',
          }}>
            Try Again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// --- Main Export ---
export function ErrorReporter({ children }: { children: ReactNode }) {
  const [showToast, setShowToast] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  const handleError = useCallback(() => {
    setShowToast(true);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setShowToast(false), 5000);
  }, []);

  useGlobalErrorHandlers(handleError);

  return (
    <ErrorBoundary onError={handleError}>
      {children}
      <ErrorToast visible={showToast} />
    </ErrorBoundary>
  );
}
