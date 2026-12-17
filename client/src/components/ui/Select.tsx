import { useId, type SelectHTMLAttributes } from 'react';

interface Props extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  hideLabel?: boolean;
  hint?: string;
}

export function Select({ label, hideLabel, hint, className = '', children, ...rest }: Props) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'mb-1 block text-sm font-medium text-gray-700'}>
        {label}
      </label>
      <select
        id={id}
        {...rest}
        className="h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-base outline-none focus:border-brand-700 focus:ring-2 focus:ring-accent-200 sm:text-sm"
      >
        {children}
      </select>
      {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
    </div>
  );
}
