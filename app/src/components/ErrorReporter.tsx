'use client';

import { Component, ReactNode, useEffect, useRef, useCallback, useState } from 'react';

// --- Error Toast (shows actual error) ---
function ErrorToast({ errors, onDismiss }: { errors: string[]; onDismiss: () => void }) {
  if (errors.length === 0) return null;
  return (
    <div style={{
      position: 'fixed', bottom: 20, right: 20, zIndex: 99999,
      background: '#1a1a2e', border: '1px solid #e74c3c', borderRadius: 8,
      padding: '12px 16px', color: '#f0f0f0', fontSize: 13,
      boxShadow: '0 4px 12px rgba(0,0,0,0.3)', maxWidth: 480, minWidth: 280,
      fontFamily: 'monospace',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span style={{ color: '#e74c3c', fontWeight: 'bold', fontSize: 14, fontFamily: 'sans-serif' }}>⚠️ Error</span>
        <button onClick={onDismiss} style={{
          background: 'none', border: 'none', color: '#888', cursor: 'pointer', fontSize: 16,
        }}>✕</button>
      </div>
      {errors.slice(-3).map((err, i) => (
        <div key={i} style={{
          padding: '4px 0', borderTop: i > 0 ? '1px solid #333' : 'none',
          color: '#ccc', fontSize: 11, wordBreak: 'break-word', maxHeight: 200, overflow: 'auto', whiteSpace: 'pre-wrap',
        }}>
          {err}
        </div>
      ))}
    </div>
  );
}

// --- Dedup + Rate Limit helpers ---
const recentErrors = new Map<string, number>();
let reportCount = 0;
let reportWindowStart = 0;

function shouldReport(key: string): boolean {
  const now = Date.now();
  const last = recentErrors.get(key);
  if (last && now - last < 60_000) return false;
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
  } catch { /* never let reporting break the app */ }
}

// --- Global Handler Hook ---
function useGlobalErrorHandlers(onError: (msg: string) => void) {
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
      onError(event.message + (event.error?.stack ? '\n' + event.error.stack.slice(0, 1000) : ''));
    };

    const handleRejection = (event: PromiseRejectionEvent) => {
      const msg = event.reason?.message || String(event.reason);
      const stack = event.reason?.stack || '';
      const key = `rejection:${msg}`;
      if (!shouldReport(key)) return;
      sendReport({
        message: `Unhandled Promise Rejection: ${msg}`,
        stack: stack.slice(0, 500),
        url: window.location.href,
        timestamp: new Date().toISOString(),
      });
      onError(msg + (stack ? '\n' + stack.slice(0, 1000) : ''));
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
interface EBProps { children: ReactNode; onError: (msg: string) => void }
interface EBState { hasError: boolean; errorMsg: string }

class ErrorBoundary extends Component<EBProps, EBState> {
  state: EBState = { hasError: false, errorMsg: '' };

  static getDerivedStateFromError(error: Error): EBState {
    return { hasError: true, errorMsg: error.message };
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
    this.props.onError(error.message);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 40, textAlign: 'center', color: '#e74c3c' }}>
          <h2>Something went wrong</h2>
          <pre style={{
            marginTop: 12, padding: 12, background: '#111', borderRadius: 8,
            color: '#ff8888', fontSize: 12, textAlign: 'left', maxWidth: 600,
            margin: '12px auto', overflow: 'auto', maxHeight: 200,
            fontFamily: 'monospace', wordBreak: 'break-word', whiteSpace: 'pre-wrap',
          }}>
            {this.state.errorMsg}
          </pre>
          <button onClick={() => this.setState({ hasError: false, errorMsg: '' })} style={{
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
  const [errors, setErrors] = useState<string[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  const handleError = useCallback((msg: string) => {
    setErrors(prev => [...prev.slice(-2), msg]);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setErrors([]), 8000);
  }, []);

  useGlobalErrorHandlers(handleError);

  return (
    <ErrorBoundary onError={handleError}>
      {children}
      <ErrorToast errors={errors} onDismiss={() => setErrors([])} />
    </ErrorBoundary>
  );
}
