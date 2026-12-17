import type { ReactNode } from 'react';
import { Logo } from './Logo';

export function AuthLayout({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <aside className="hidden flex-col justify-between bg-gradient-to-br from-brand-950 via-brand-900 to-brand-800 p-10 text-white lg:flex">
        <Logo light />
        <div>
          <h2 className="text-4xl leading-tight font-extrabold">
            Fair queue.
            <br />
            Automatic partners.
            <br />
            <span className="text-accent-300">Winner stays.</span>
          </h2>
          <p className="mt-4 max-w-sm text-white/75">Scan the QR code at the table and TT Arena handles the rest – no more arguments about who's next.</p>
        </div>
        <p className="text-xs text-white/50">Office Table Tennis Management</p>
      </aside>
      <main className="flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          <h1 className="text-2xl font-extrabold text-gray-900">{title}</h1>
          <p className="mt-1 mb-6 text-sm text-gray-500">{subtitle}</p>
          {children}
        </div>
      </main>
    </div>
  );
}
