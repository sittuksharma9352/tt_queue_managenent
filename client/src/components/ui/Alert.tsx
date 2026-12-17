import type { ReactNode } from 'react';

const tones = {
  error: 'bg-red-50 text-red-800 ring-red-200',
  warning: 'bg-amber-50 text-amber-900 ring-amber-200',
  info: 'bg-accent-100 text-brand-900 ring-accent-300',
  success: 'bg-brand-800 text-white ring-brand-900',
};

export function Alert({ tone = 'info', children, action }: { tone?: keyof typeof tones; children: ReactNode; action?: ReactNode }) {
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex items-start justify-between gap-3 rounded-xl px-4 py-3 text-sm ring-1 ${tones[tone]}`}>
      <div>{children}</div>
      {action}
    </div>
  );
}
