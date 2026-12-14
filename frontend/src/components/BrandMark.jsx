import { useSettings } from '../context'

/** Company logo (from Settings) or the "A" monogram tile, plus the company name. `onDark` for the sidebar. */
export default function BrandMark({ subtitle, size = 'md', onDark = false, compact = false }) {
  const { settings } = useSettings()
  const name = settings?.companyName || 'Advansys ESC'
  const box = size === 'lg' ? 'h-12 w-12 text-xl' : 'h-9 w-9 text-sm'
  const monogram = name.trim().charAt(0).toUpperCase()
  return (
    <div className="flex min-w-0 items-center gap-3">
      {settings?.logoDataUrl ? (
        <img src={settings.logoDataUrl} alt="" className={`${box} shrink-0 rounded-xl bg-white object-contain p-0.5`} />
      ) : (
        <span className={`grid ${box} shrink-0 place-items-center rounded-xl border border-cyan-300/30 bg-gradient-to-br from-cyan-400/20 to-blue-500/10 font-black tracking-tight text-cyan-600 shadow-[0_0_24px_rgba(14,165,233,.12)] dark:text-cyan-200`}>
          {monogram}
        </span>
      )}
      {/* compact: logo only on desktop (minimized sidebar) */}
      <div className={`min-w-0 flex-1 overflow-hidden whitespace-nowrap transition-opacity duration-200 ${compact ? 'lg:opacity-0' : 'opacity-100 lg:delay-100'}`}>
        <p className={`truncate font-bold tracking-tight ${size === 'lg' ? 'text-lg' : 'text-[13px]'} text-slate-900 dark:text-white`}>{name}</p>
        {subtitle && <p className={`truncate text-xs text-slate-500 dark:text-slate-400`}>{subtitle}</p>}
      </div>
    </div>
  )
}
