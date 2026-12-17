import { useId, useState } from 'react';

export interface Column {
  key: string;
  /** Short label on the x axis (may be blank to thin out crowded axes). */
  label: string;
  /** Full label for the tooltip and table. */
  fullLabel: string;
  value: number;
}

function niceMax(v: number): number {
  if (v <= 4) return Math.max(1, Math.ceil(v));
  const step = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / step) * step;
}

/**
 * Single-series column chart in plain HTML: ≤24px columns with a 4px rounded top on one baseline,
 * hairline gridlines, a hover/focus tooltip per column, the peak labelled directly, and a table
 * view for screen readers and exact values.
 */
export function ColumnChart({ columns, unit, height = 160 }: { columns: Column[]; unit: string; height?: number }) {
  const [active, setActive] = useState<number | null>(null);
  const tableId = useId();
  const max = niceMax(Math.max(0, ...columns.map((c) => c.value)));
  const ticks = [max, max / 2, 0].map((t) => (Number.isInteger(t) ? t : Math.round(t * 10) / 10));
  const peak = columns.reduce((best, c, i) => (c.value > (columns[best]?.value ?? -1) ? i : best), 0);
  const total = columns.reduce((s, c) => s + c.value, 0);

  return (
    <figure className="m-0 pt-4">
      <div className="flex gap-2">
        {/* y axis */}
        <div className="relative w-6 shrink-0 text-right text-[11px] text-gray-500 tabular-nums" style={{ height }} aria-hidden="true">
          {ticks.map((t, i) => (
            <span key={i} className="absolute right-0 -translate-y-1/2" style={{ top: `${(i / (ticks.length - 1)) * 100}%` }}>
              {t}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          {/* gridlines */}
          <div className="pointer-events-none absolute inset-x-0 top-0" style={{ height }} aria-hidden="true">
            {ticks.map((_, i) => (
              <div key={i} className={`absolute inset-x-0 h-px ${i === ticks.length - 1 ? 'bg-gray-300' : 'bg-gray-100'}`} style={{ top: `${(i / (ticks.length - 1)) * 100}%` }} />
            ))}
          </div>
          {/* columns */}
          <div className="relative flex items-end gap-0.5" style={{ height }} role="img" aria-label={`${total} ${unit} in total; peak ${columns[peak]?.value ?? 0} on ${columns[peak]?.fullLabel ?? ''}. Full values in the table below.`}>
            {columns.map((c, i) => {
              const h = max > 0 ? (c.value / max) * height : 0;
              const isPeak = i === peak && c.value > 0;
              return (
                <div
                  key={c.key}
                  tabIndex={0}
                  onMouseEnter={() => setActive(i)}
                  onMouseLeave={() => setActive((a) => (a === i ? null : a))}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive((a) => (a === i ? null : a))}
                  className="relative flex h-full min-w-0 flex-1 cursor-default items-end justify-center outline-none focus-visible:bg-accent-100/60"
                  aria-label={`${c.fullLabel}: ${c.value} ${unit}`}
                >
                  {isPeak && (
                    <span className="absolute text-[11px] font-semibold text-gray-700 tabular-nums" style={{ bottom: h + 2 }} aria-hidden="true">
                      {c.value}
                    </span>
                  )}
                  <div
                    className={`w-full max-w-6 rounded-t-[4px] transition-colors ${active === i ? 'bg-brand-900' : 'bg-brand-700'}`}
                    style={{ height: c.value > 0 ? Math.max(2, h) : 0 }}
                  />
                  {active === i && (
                    <div role="tooltip" className="pointer-events-none absolute z-10 -translate-y-2 rounded-lg bg-gray-900 px-2 py-1 text-xs whitespace-nowrap text-white shadow-lg" style={{ bottom: h + 4 }}>
                      <span className="font-semibold tabular-nums">{c.value}</span> {unit} · {c.fullLabel}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {/* x axis */}
          <div className="mt-1 flex gap-0.5 text-[11px] text-gray-500" aria-hidden="true">
            {columns.map((c) => (
              <span key={c.key} className="min-w-0 flex-1 truncate text-center">
                {c.label}
              </span>
            ))}
          </div>
        </div>
      </div>
      <details className="mt-2 text-xs text-gray-500">
        <summary className="cursor-pointer select-none hover:text-gray-700">Show as table</summary>
        <table id={tableId} className="mt-1 w-full max-w-xs">
          <tbody>
            {columns.map((c) => (
              <tr key={c.key} className="border-t border-gray-100">
                <td className="py-0.5">{c.fullLabel}</td>
                <td className="py-0.5 text-right tabular-nums">{c.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
