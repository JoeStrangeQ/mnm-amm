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
          className={`glass-input rounded-xl px-4 py-3
            text-m-text-primary placeholder:text-m-text-tertiary font-mono
            focus:outline-none
            ${error ? 'border-m-accent-danger/40 focus:border-m-accent-danger focus:shadow-[0_0_16px_rgba(255,61,87,0.1)]' : ''}
            ${success ? 'border-m-accent-hot/40 focus:border-m-accent-hot focus:shadow-[0_0_16px_rgba(182,209,98,0.1)]' : ''}
            ${className}`}
          {...props}
        />
        {error && <p className="text-xs text-m-accent-danger">{error}</p>}
      </div>
    );
  }
);

Input.displayName = 'Input';
