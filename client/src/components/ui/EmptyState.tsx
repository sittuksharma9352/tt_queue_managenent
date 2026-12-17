import type { ReactNode } from 'react';

export function EmptyState({ icon = '🏓', title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
      <div className="text-4xl" aria-hidden="true">
        {icon}
      </div>
      <p className="font-semibold text-gray-800">{title}</p>
      {children && <div className="max-w-sm text-sm text-gray-500">{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
