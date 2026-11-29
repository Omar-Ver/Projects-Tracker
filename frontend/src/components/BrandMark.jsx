import { useSettings } from '../context'

/** Company logo (from Settings) or the "A" monogram, plus the company name. `onDark` for the navy sidebar. */
export default function BrandMark({ subtitle, size = 'md', onDark = false, compact = false }) {
  const { settings } = useSettings()
  const name = settings?.companyName || 'Advansys ESC'
  const box = size === 'lg' ? 'h-12 w-12 text-xl' : 'h-10 w-10 text-lg'
  const monogram = name.trim().charAt(0).toUpperCase()
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      {settings?.logoDataUrl ? (
        <img src={settings.logoDataUrl} alt="" className={`${box} shrink-0 rounded-xl bg-white object-contain p-0.5`} />
      ) : (
        <span className={`flex ${box} shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-400 to-indigo-700 font-extrabold text-white shadow-[0_0_18px_-4px_rgba(0,180,216,0.7)]`}>
          {monogram}
        </span>
      )}
      {/* compact: logo only on desktop (minimized sidebar) */}
      <div className={`min-w-0 leading-tight ${compact ? 'lg:hidden' : ''}`}>
        <p className={`truncate font-bold tracking-tight ${size === 'lg' ? 'text-lg' : 'text-[17px]'} ${onDark ? 'text-white' : ''}`}>{name}</p>
        {subtitle && <p className={`truncate text-xs ${onDark ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'}`}>{subtitle}</p>}
      </div>
    </div>
  )
}
