'use client';

import { ButtonHTMLAttributes } from 'react';
import { Spinner } from './Spinner';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}

const variantStyles = {
  primary:
    'bg-m-accent text-m-void font-semibold hover:brightness-110 active:brightness-95 shadow-md shadow-m-accent/20 hover:shadow-lg hover:shadow-m-accent/30',
  secondary:
    'bg-m-surface-raised text-m-text-primary border border-m-border hover:border-m-border-active hover:bg-m-border/50',
  ghost: 'text-m-text-primary hover:bg-m-surface-raised active:bg-m-border/30',
};

const sizeStyles = {
  sm: 'px-3 py-1.5 text-sm rounded-lg',
  md: 'px-4 py-2.5 text-sm rounded-lg',
  lg: 'px-6 py-3 text-base rounded-xl',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 font-medium
        transition-all duration-200 ease-snap
        hover:scale-[1.02] active:scale-[0.98]
        ${variantStyles[variant]} ${sizeStyles[size]}
        ${disabled || loading ? 'opacity-40 cursor-not-allowed hover:scale-100 active:scale-100 saturate-0' : 'cursor-pointer'}
        ${className}`}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <Spinner size="sm" />}
      {children}
    </button>
  );
}
