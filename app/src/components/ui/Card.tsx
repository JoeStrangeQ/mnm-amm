'use client';

import { HTMLAttributes } from 'react';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'outlined';
}

export function Card({
  variant = 'default',
  className = '',
  children,
  ...props
}: CardProps) {
  const base = 'rounded-xl p-6 transition-all duration-flow ease-flow';
  const variants = {
    default:
      'bg-m-surface border border-m-border hover:border-m-border-active hover:bg-m-surface-raised/50 hover:shadow-lg hover:shadow-black/30',
    outlined:
      'border border-m-border hover:border-m-border-active',
  };

  return (
    <div className={`${base} ${variants[variant]} ${className}`} {...props}>
      {children}
    </div>
  );
}
