export function LogoMark({ size = 40 }: { size?: number }) {
  return <img src="/brand/logo.webp" width={size} height={size} alt="Logo ENFANTS BÉNIS Schools" className="shrink-0 rounded-full bg-white object-contain shadow-sm ring-2 ring-gold-400/70" />;
}
export function Logo({ light = false, compact = false }: { light?: boolean; compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <LogoMark size={compact ? 30 : 46} />
      <span className="leading-tight">
        <span className={`block whitespace-nowrap font-extrabold tracking-wide ${compact ? 'text-[13px] leading-none' : 'text-lg'} ${light ? 'text-white' : 'text-navy-800'}`}>ENFANTS BÉNIS</span>
        <span className={`mt-0.5 block text-[9px] font-semibold uppercase tracking-[0.25em] ${light ? 'text-gold-400' : 'text-gold-600'}`}>Schools</span>
      </span>
    </span>
  );
}
