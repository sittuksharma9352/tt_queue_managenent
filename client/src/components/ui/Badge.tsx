import type { ReactNode } from 'react';

const tones = {
  green: 'bg-accent-100 text-brand-900',
  dark: 'bg-brand-900 text-white',
  gray: 'bg-gray-100 text-gray-700',
  amber: 'bg-amber-100 text-amber-900',
  red: 'bg-red-100 text-red-800',
};

export function Badge({ tone = 'gray', children }: { tone?: keyof typeof tones; children: ReactNode }) {
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${tones[tone]}`}>{children}</span>;
}
