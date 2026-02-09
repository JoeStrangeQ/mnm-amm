'use client';

interface BadgeProps {
  variant?: 'default' | 'success' | 'warning' | 'error' | 'info';
  dot?: boolean;
  children: React.ReactNode;
  className?: string;
}

const variantStyles = {
  default: 'bg-v-surface-raised text-v-text-secondary border border-v-border',
  success: 'bg-v-accent-hot/15 text-v-accent-hot',
  warning: 'bg-v-accent-warn/15 text-v-accent-warn',
  error: 'bg-v-accent-danger/15 text-v-accent-danger',
  info: 'bg-v-accent/15 text-v-accent',
};

const dotColors = {
  default: 'bg-v-text-tertiary',
  success: 'bg-v-accent-hot',
  warning: 'bg-v-accent-warn',
  error: 'bg-v-accent-danger',
  info: 'bg-v-accent',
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
