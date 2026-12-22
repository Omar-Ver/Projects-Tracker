/** A column name shown above a value on phones, where the table header is hidden. */
export function MobileLabel({ children }) {
  return <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400 md:hidden">{children}</p>
}

/** Compact headcount: active, resigning, vacant (the last two only when there are any). Each count stays beside its word. */
export function People({ m, noPo = 0 }) {
  const item = 'whitespace-nowrap'
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs font-normal">
      <span className={item}><b className="text-sm tabular-nums text-slate-900 dark:text-white">{m.activeEmployees}</b> active</span>
      {noPo > 0 && <span className={`${item} text-amber-700 dark:text-amber-400`} title="Working without a PO yet">+ <b className="text-sm tabular-nums">{noPo}</b> no PO yet</span>}
      {m.resigningEmployees > 0 && <span className={`${item} text-amber-700 dark:text-amber-400`}><b className="text-sm tabular-nums">{m.resigningEmployees}</b> resigning</span>}
      {m.openVacancies > 0 && <span className={`${item} text-sky-700 dark:text-sky-400`}><b className="text-sm tabular-nums">{m.openVacancies}</b> vacant</span>}
    </div>
  )
}

export function Stat({ label, value, danger, sub, wrap = false }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      {/* an amount stays on one line; plain text (staff counts) may wrap */}
      <div className={`font-semibold tabular-nums ${wrap ? '' : 'whitespace-nowrap'} ${danger ? 'text-rose-600' : ''}`}>{value}</div>
      {sub && <p className="text-[11px] tabular-nums text-slate-500">{sub}</p>}
    </div>
  )
}
