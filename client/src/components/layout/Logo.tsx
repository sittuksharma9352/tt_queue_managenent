export function Logo({ light }: { light?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-2 font-extrabold tracking-tight whitespace-nowrap ${light ? 'text-white' : 'text-brand-900'}`}>
      <img src="/favicon.svg" alt="" className="size-8" />
      <span className="text-lg">
        TT <span className={light ? 'text-accent-300' : 'text-brand-700'}>Arena</span>
      </span>
    </span>
  );
}
