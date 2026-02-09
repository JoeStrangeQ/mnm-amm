'use client';

import { HTMLAttributes } from 'react';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'outlined' | 'elevated' | 'glow';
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
    elevated:
      'bg-m-surface border border-m-border shadow-lg shadow-black/40 hover:shadow-xl hover:shadow-black/50 hover:border-m-border-active',
    glow:
      'bg-m-surface border border-m-border hover:border-m-accent/30 hover:shadow-[0_0_24px_rgba(168,102,221,0.08)] hover:bg-m-surface-raised/50',
  };

  return (
    <div className={`${base} ${variants[variant]} ${className}`} {...props}>
      {children}
    </div>
  );
}
