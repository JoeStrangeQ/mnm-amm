'use client';

import { forwardRef, InputHTMLAttributes } from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  success?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, success, className = '', ...props }, ref) => {
    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label className="text-sm text-m-text-primary/70 font-medium">{label}</label>
        )}
        <input
          ref={ref}
          className={`bg-m-surface border border-m-border rounded-lg px-4 py-2.5
            text-m-text-primary placeholder:text-m-text-tertiary
            focus:border-m-accent focus:outline-none focus:ring-1 focus:ring-m-accent/30
            focus:shadow-[0_0_12px_rgba(168,102,221,0.15)]
            transition-all duration-200 ease-snap
            ${error ? 'border-m-accent-danger focus:border-m-accent-danger focus:ring-m-accent-danger/30' : ''}
            ${success ? 'border-m-accent-hot/50 focus:border-m-accent-hot focus:ring-m-accent-hot/30' : ''}
            ${className}`}
          {...props}
        />
        {error && <p className="text-xs text-m-accent-danger">{error}</p>}
      </div>
    );
  }
);

Input.displayName = 'Input';
