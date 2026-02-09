'use client';

interface BadgeProps {
  variant?: 'default' | 'success' | 'warning' | 'error' | 'info';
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

export function Badge({
  variant = 'default',
  dot = false,
  className = '',
  children,
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${variantStyles[variant]} ${className}`}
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
