'use client';

import { HTMLAttributes } from 'react';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'outlined' | 'elevated' | 'glow' | 'glass';
}

export function Card({
  variant = 'default',
  className = '',
  children,
  ...props
}: CardProps) {
  const base = 'rounded-2xl p-4 md:p-6 transition-all duration-flow ease-flow';
  const variants = {
    default:
      'bg-white/[0.02] border border-white/[0.06] backdrop-blur-sm shadow-lg shadow-black/20',
    outlined:
      'border border-white/[0.06] hover:border-white/[0.1]',
    elevated:
      'bg-white/[0.03] border border-white/[0.06] shadow-xl shadow-black/40 backdrop-blur-sm hover:shadow-2xl hover:shadow-black/50 hover:border-white/[0.1]',
    glow:
      'bg-white/[0.02] border border-white/[0.06] backdrop-blur-sm hover:border-m-accent/20 hover:shadow-[0_0_24px_rgba(168,102,221,0.06)]',
    glass:
      'glass-card',
  };

  return (
    <div className={`${base} ${variants[variant]} ${className}`} {...props}>
      {children}
    </div>
  );
}
