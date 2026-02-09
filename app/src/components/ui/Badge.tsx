'use client';

interface BadgeProps {
  variant?: 'default' | 'success' | 'warning' | 'error' | 'info';
  size?: 'sm' | 'md';
  dot?: boolean;
  children: React.ReactNode;
  className?: string;
}

const variantStyles = {
  default: 'bg-m-surface-raised text-m-text-secondary border border-m-border',
  success: 'bg-m-accent-hot/15 text-m-accent-hot',
  warning: 'bg-m-accent-warn/15 text-m-accent-warn',
  error: 'bg-m-accent-danger/15 text-m-accent-danger',
  info: 'bg-m-accent/15 text-m-accent',
};

const dotColors = {
  default: 'bg-m-text-tertiary',
  success: 'bg-m-accent-hot',
  warning: 'bg-m-accent-warn',
  error: 'bg-m-accent-danger',
  info: 'bg-m-accent',
};

const sizeStyles = {
  sm: 'px-2 py-0.5 text-[10px]',
  md: 'px-2.5 py-0.5 text-xs',
};

export function Badge({
  variant = 'default',
  size = 'md',
  dot = false,
  className = '',
  children,
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-medium ${sizeStyles[size]} ${variantStyles[variant]} ${className}`}
    >
      {dot && (
        <span
          className={`w-1.5 h-1.5 rounded-full ${dotColors[variant]} animate-pulse`}
        />
      )}
      {children}
    </span>
  );
}
