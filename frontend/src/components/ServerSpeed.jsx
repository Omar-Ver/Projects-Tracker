// Settings → System (administrators only): how long the server takes to answer, with the slowest answers that an average hides.
import { useCallback, useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { api, errorText } from '../api'
import { fmtDateTime } from '../format'
import { Skeleton } from './ui'

const time = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`)
const tone = (ms, slow) => (ms >= slow ? 'text-rose-600 dark:text-rose-400' : ms >= slow / 2 ? 'text-amber-700 dark:text-amber-400' : '')
const FEW = 8

export default function ServerSpeed() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [all, setAll] = useState(false)
  const load = useCallback(() => {
    setBusy(true)
    return api.get('/api/system/speed').then((d) => { setData(d); setError(null) }).catch((e) => setError(errorText(e))).finally(() => setBusy(false))
  }, [])
  useEffect(() => { load() }, [load])

  const rows = data ? (all ? data.requests : data.requests.slice(0, FEW)) : []
  const cell = (ms) => <td className={`td whitespace-nowrap text-right tabular-nums ${tone(ms, data.slowMs)}`}>{time(ms)}</td>
  return (
    <section className="card mt-4 p-4 sm:mt-5 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-2xl">
          <h2 className="font-semibold">Server speed</h2>
          <p className="mt-1 text-[13px] text-slate-500 dark:text-slate-400 sm:text-sm">
            How long the server takes to answer{data ? `, since it last started (${fmtDateTime(data.since)})` : ''}. Anything over {data ? time(data.slowMs) : '2.0 s'} is also written to the server's log.
          </p>
        </div>
        <button type="button" className="btn-secondary" onClick={load} disabled={busy}><RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />Refresh</button>
      </div>
      {error ? <p className="mt-4 text-sm text-rose-600 dark:text-rose-400">{error}</p>
        : !data ? <Skeleton className="mt-4 h-24 w-full" />
          : <>
            <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[['Usual', time(data.all.usual), 'half are faster', data.all.usual], ['Slowest 5%', time(data.all.slowest5), 'take at least this', data.all.slowest5],
                ['Slowest 1%', time(data.all.slowest1), 'take at least this', data.all.slowest1], [`Over ${time(data.slowMs)}`, data.all.overLimit.toLocaleString(), `of ${data.all.count.toLocaleString()} requests`, 0]].map(([k, v, hint, ms]) => (
                <div key={k} className="rounded-lg bg-slate-50 px-3 py-2.5 dark:bg-surface-raised">
                  <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">{k}</dt>
                  <dd className={`mt-0.5 text-lg font-semibold tabular-nums ${tone(ms, data.slowMs)}`}>{v}</dd>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>
                </div>
              ))}
            </dl>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr><th className="th">Request</th><th className="th text-right">Times</th><th className="th text-right">Usual</th><th className="th text-right">Slowest 5%</th><th className="th text-right">Slowest 1%</th><th className="th text-right">Slowest</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.request}>
                      <td className="td break-all font-mono text-xs">{r.request}</td>
                      <td className="td text-right tabular-nums">{r.count.toLocaleString()}</td>
                      {cell(r.usual)}{cell(r.slowest5)}{cell(r.slowest1)}{cell(r.slowest)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data.requests.length > FEW && <button type="button" className="mt-3 text-sm font-semibold text-brand-600 hover:underline dark:text-brand-400" onClick={() => setAll((x) => !x)}>
              {all ? 'Show only the slowest' : `Show all ${data.requests.length} kinds of request`}</button>}
          </>}
    </section>
  )
}
