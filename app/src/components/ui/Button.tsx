'use client';

import { ButtonHTMLAttributes, ReactNode } from 'react';
import { Spinner } from './Spinner';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: ReactNode;
}

const variantStyles = {
  primary:
    'btn-cta',
  secondary:
    'bg-white/[0.04] text-m-text-primary border border-white/[0.08] hover:border-white/[0.15] hover:bg-white/[0.06]',
  ghost: 'text-m-text-secondary hover:text-m-text-primary hover:bg-white/[0.04] active:bg-white/[0.06]',
};

const sizeStyles = {
  sm: 'px-4 py-1.5 text-sm rounded-full',
  md: 'px-5 py-2.5 text-sm rounded-full',
  lg: 'px-7 py-3 text-base rounded-full',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  disabled,
  className = '',
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 font-medium
        transition-all duration-200 ease-snap
        focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-m-accent/50 focus-visible:ring-offset-1 focus-visible:ring-offset-m-void
        hover:scale-[1.02] active:scale-[0.98]
        ${variantStyles[variant]} ${sizeStyles[size]}
        ${disabled || loading ? 'opacity-40 cursor-not-allowed hover:scale-100 active:scale-100 saturate-0' : 'cursor-pointer'}
        ${className}`}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <Spinner size="sm" />}
      {!loading && icon && <span className="shrink-0">{icon}</span>}
      {children}
    </button>
  );
}
