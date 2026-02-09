'use client';

import { forwardRef, InputHTMLAttributes } from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, className = '', ...props }, ref) => {
    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label className="text-sm text-v-text-secondary font-medium">{label}</label>
        )}
        <input
          ref={ref}
          className={`bg-v-surface border border-v-border rounded-lg px-4 py-2.5
            text-v-text-primary placeholder:text-v-text-tertiary
            focus:border-v-accent focus:outline-none focus:ring-1 focus:ring-v-accent/30
            focus:shadow-[0_0_12px_rgba(0,229,255,0.15)]
            transition-all duration-200 ease-snap ${error ? 'border-v-accent-danger' : ''} ${className}`}
          {...props}
        />
        {error && <p className="text-xs text-v-accent-danger">{error}</p>}
      </div>
    );
  }
);

Input.displayName = 'Input';
