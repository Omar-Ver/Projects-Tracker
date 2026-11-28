import { Briefcase } from 'lucide-react'
import { useSettings } from '../context'

/** Company logo (from Settings) or the default icon, plus the company name. */
export default function BrandMark({ subtitle, size = 'md' }) {
  const { settings } = useSettings()
  const name = settings?.companyName || 'PO Workforce'
  const box = size === 'lg' ? 'h-12 w-12' : 'h-9 w-9'
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      {settings?.logoDataUrl ? (
        <img src={settings.logoDataUrl} alt="" className={`${box} shrink-0 rounded-xl object-contain`} />
      ) : (
        <span className={`flex ${box} shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm`}>
          <Briefcase className={size === 'lg' ? 'h-6 w-6' : 'h-5 w-5'} />
        </span>
      )}
      <div className="min-w-0 leading-tight">
        <p className={`truncate font-bold ${size === 'lg' ? 'text-lg' : 'text-sm'}`}>{name}</p>
        {subtitle && <p className="truncate text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
      </div>
    </div>
  )
}
