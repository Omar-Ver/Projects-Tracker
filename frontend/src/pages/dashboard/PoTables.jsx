// Projects, purchase orders and their timeline: one card with three tabs, for the same selection.
import { Fragment } from 'react'
import { ChevronRight, Pencil, Search, Trash2 } from 'lucide-react'
import { useAuth } from '../../context'
import { fmtDate, money } from '../../format'
import { Empty, IconButton, TableSkeleton, usePref } from '../../components/ui'
import { People } from '../../components/po-parts/bits'
import { PoCard } from '../../components/po'
import { runOutText } from './SideCards'
import { Meter, NET, PLANNED, bad, link, muted, plural, whole } from './parts'

const td = 'min-w-0 px-0 py-0 align-middle md:border-t md:border-slate-200 md:px-3.5 md:py-3 dark:md:border-slate-800 [overflow-wrap:anywhere]'
const tr = 'grid grid-cols-2 gap-x-3 gap-y-2 border-t border-slate-200 px-4 py-3 md:table-row dark:border-slate-800'
const Name = ({ children }) => <span className={`mb-0.5 block text-[11.5px] md:hidden ${muted}`}>{children}</span>

/** The four figures of a project, PO, line or total. */
function Cells({ m, cur, unit, closed, bold = '', noPo }) {
  const amt = (v) => <span title={money(v, cur)}>{cur !== unit && cur ? `${cur} ` : ''}{whole(v)}</span>
  const left = Number(m.remaining), after = Number(m.remainingAfterPlan)
  return <>
    <td className={`${td} ${bold} text-sm tabular-nums md:text-right`}><Name>PO value</Name>{amt(m.totalValue)}</td>
    <td className={`${td} order-last col-span-2 text-sm md:order-none`}><Name>Used</Name><Meter m={m} className="mb-1.5 h-[7px] rounded" />
      <span className={`text-[12.5px] tabular-nums ${m.utilizationPct > 100 ? bad : muted}`}>{amt(m.utilized)} · {m.utilizationPct}%</span></td>
    <td className={`${td} text-sm tabular-nums md:text-right`}><Name>Left</Name>
      {closed ? <><b className={muted}>—</b><span className={`block text-[12.5px] ${muted}`}>PO closed</span></>
        : <><b className={left < 0 ? bad : ''}>{amt(m.remaining)}</b><span className={`block text-[12.5px] ${after < 0 ? bad : muted}`}>{whole(after)} after plan</span></>}</td>
    <td className={`${td} col-span-2 text-sm`}><People m={m} noPo={noPo} /></td>
  </>
}

function Exp({ open, onClick, title, sub, pad = '', disabled, extra }) {
  const text = <span className="min-w-0"><span className="block font-semibold">{title}</span><span className={`block text-[12.5px] font-normal ${muted}`}>{sub}</span>{extra}</span>
  return disabled ? <div className={`text-sm ${pad}`}>{text}</div> : (
    <button type="button" aria-expanded={open} onClick={onClick} className={`flex min-w-0 flex-1 items-center gap-2.5 text-left text-sm ${pad}`}>
      <ChevronRight className={`h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none ${muted} ${open ? 'rotate-90' : ''}`} />{text}
    </button>
  )
}

const Head = ({ name, unit }) => (<>
  <colgroup className="hidden md:table-column-group"><col className="w-[31%]" /><col className="w-[14%]" /><col className="w-[21%]" /><col className="w-[16%]" /><col className="w-[18%]" /></colgroup>
  <thead className="hidden md:table-header-group"><tr>{[name, `PO value${unit ? ` (${unit})` : ''}`, 'Used', 'Left', 'People'].map((h, i) => (
    <th key={h} className={`px-3.5 py-3 text-xs font-semibold ${muted} ${i === 1 || i === 3 ? 'text-right' : 'text-left'}`}>{h}</th>))}</tr></thead></>)

export default function PoTables({ data, loading, runOuts, today, unit, filtered, fullPos, projects, open, onToggle, onEditProject, onDeleteProject, onChanged, className }) {
  const { can } = useAuth()
  const [picked, setTab] = usePref('dash.tab', 'projects')
  const tabs = [can.see.dashProjects && ['projects', 'Projects'], can.see.dashPos && ['pos', 'Purchase orders'], can.see.dashPos && ['time', 'Timeline']].filter(Boolean)
  const tab = tabs.some(([k]) => k === picked) ? picked : tabs[0]?.[0]
  const pos = data?.purchaseOrders || []
  const lasts = Object.fromEntries((runOuts || []).map((r) => [r.poId, r]))
  const curOf = (projectId) => { const c = [...new Set(pos.filter((p) => p.projectId === projectId).map((p) => p.currency))]; return c.length === 1 ? c[0] : undefined }
  const ends = (p) => `${p.status === 'CLOSED' ? 'closed · ' : ''}${p.endDate < today ? 'ended' : 'ends'} ${fmtDate(p.endDate)}`
  const early = (p) => lasts[p.poId]?.beforeEnd && <span className={`block text-[12.5px] font-medium ${bad}`}>{runOutText(lasts[p.poId])}</span>
  const total = data && (
    <tr className={`${tr} bg-slate-50 font-semibold dark:bg-surface-raised/60`}><td className={`${td} col-span-2 text-sm`}>Total · {plural(data.totals.poCount, 'PO')}</td>
      <Cells m={data.totals.metrics} cur={unit} unit={unit} noPo={data.totals.waiting.active + data.totals.waiting.resigning} /></tr>)
  const lines = (p, pad) => p.lineItems.map((l) => (
    <tr key={l.lineItemId} className={`${tr} bg-slate-50/70 dark:bg-surface-raised/40`}>
      <td className={`${td} col-span-2 text-sm ${pad}`}><b className="font-semibold">{l.lineNumber} · {l.description}</b>
        <span className={`block text-[12.5px] ${muted}`}>{l.employees.map((e) => e.fullName).join(', ') || 'Nobody on this line'} · {whole(l.monthlyRate)} a month</span></td>
      <Cells m={l.metrics} cur={p.currency} unit={unit} closed={p.status === 'CLOSED'} />
    </tr>))
  const none = projects.filter((p) => p.poCount === 0 && !data?.projects.some((x) => x.projectId === p.id))

  return (
    <section className={`card min-w-0 overflow-hidden ${className}`}>
      <div role="tablist" aria-label="Show" className="flex flex-wrap items-center gap-1 border-b border-slate-200 px-3.5 pt-2 dark:border-slate-800">
        {tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
          className={`-mb-px border-b-2 px-3 py-2.5 text-sm font-semibold ${tab === k ? 'border-indigo-600 text-indigo-700 dark:border-cyan-400 dark:text-cyan-300' : `border-transparent ${muted} hover:text-slate-800 dark:hover:text-slate-100`}`}>{l}</button>)}
      </div>
      {!data ? (loading && <TableSkeleton rows={6} cols={5} />) : (tab === 'projects' ? data.projects : pos).length === 0
        ? <Empty icon={Search} title="Nothing matches">Try another search or clear the filters.</Empty>
        : <div className={`transition-opacity ${loading ? 'opacity-60' : ''}`}>
          {tab === 'projects' && (
            <table className="block w-full md:table md:table-fixed"><Head name="Project" unit={unit} />
              <tbody className="block md:table-row-group">
                {data.projects.map((p) => {
                  const own = pos.filter((x) => x.projectId === p.projectId), k = `j${p.projectId}`, full = projects.find((x) => x.id === p.projectId)
                  return (
                    <Fragment key={k}>
                      <tr className={`${tr} group`}>
                        <td className={`${td} col-span-2`}><div className="flex items-center gap-1">
                          <Exp open={!!open[k]} onClick={() => onToggle(k)} disabled={!own.length} title={p.projectName} sub={[p.clientName, plural(p.poCount, 'PO')].filter(Boolean).join(' · ')} />
                          {can.projects && full && <span className="ml-auto flex shrink-0 opacity-60 focus-within:opacity-100 group-hover:opacity-100">
                            <IconButton icon={Pencil} label={`Edit ${p.projectName}`} onClick={() => onEditProject(full)} />
                            {can.del.projects && <IconButton icon={Trash2} danger label={`Delete ${p.projectName}`} onClick={() => onDeleteProject(full)} />}</span>}
                        </div></td>
                        <Cells m={p.metrics} cur={curOf(p.projectId) || unit} unit={unit} noPo={p.waitingForPo} />
                      </tr>
                      {open[k] && own.map((x) => (
                        <Fragment key={x.poId}>
                          <tr className={`${tr} bg-slate-50/70 dark:bg-surface-raised/40`}>
                            <td className={`${td} col-span-2`}><Exp pad="md:pl-6" open={!!open[`p${x.poId}`]} onClick={() => onToggle(`p${x.poId}`)} title={x.poNumber} sub={ends(x)} extra={early(x)} /></td>
                            <Cells m={x.metrics} cur={x.currency} unit={unit} closed={x.status === 'CLOSED'} />
                          </tr>
                          {open[`p${x.poId}`] && lines(x, 'md:!pl-[4.25rem]')}
                        </Fragment>
                      ))}
                    </Fragment>
                  )
                })}
                {total}
              </tbody>
            </table>
          )}
          {tab === 'pos' && (
            <table className="block w-full md:table md:table-fixed"><Head name="Purchase order" unit={unit} />
              <tbody className="block md:table-row-group">
                {pos.map((p) => {
                  // a filter that leaves one PO opens it: that is what was looked for
                  const k = `o${p.poId}`, on = open[k] ?? (filtered && pos.length === 1)
                  return (
                    <Fragment key={k}>
                      <tr className={tr}><td className={`${td} col-span-2`}><Exp open={on} onClick={() => onToggle(k, !on)} title={p.poNumber} sub={`${p.projectName} · ${ends(p)}`}
                        extra={<>{early(p)}{p.overLimitLines > 0 && <span className={`block text-[12.5px] font-medium ${bad}`}>{plural(p.overLimitLines, 'line')} over the limit</span>}</>} /></td>
                        <Cells m={p.metrics} cur={p.currency} unit={unit} closed={p.status === 'CLOSED'} /></tr>
                      {on && <tr className="block md:table-row"><td colSpan={5} className="block p-0 md:table-cell"><PoCard bare po={p} fullPo={fullPos.find((x) => x.id === p.poId)} projects={projects} onChanged={onChanged} /></td></tr>}
                    </Fragment>
                  )
                })}
                {total}
              </tbody>
            </table>
          )}
          {tab === 'time' && <Timeline pos={pos} lasts={lasts} today={today} />}
        </div>}
      {tab === 'projects' && can.projects && !filtered && none.length > 0 && (
        <p className={`border-t border-slate-200 px-4 py-3 text-[12.5px] dark:border-slate-800 ${muted}`}>Projects without POs: {none.map((p, i) => (
          <span key={p.id}>{i > 0 && ', '}<button type="button" className={`${link} !text-[12.5px]`} onClick={() => onEditProject(p)}>{p.name}</button>
            {can.del.projects && <button type="button" className={`ml-1 hover:underline ${bad}`} onClick={() => onDeleteProject(p)}>(delete)</button>}</span>))}</p>
      )}
    </section>
  )
}

/** Each PO's dates against each other: solid = money used, dashed line = today, small mark = where its money ends. */
function Timeline({ pos, lasts, today }) {
  const list = [...pos].filter((p) => p.startDate && p.endDate).sort((a, b) => a.endDate.localeCompare(b.endDate))
  const from = Date.parse([today, ...list.map((p) => p.startDate)].sort()[0]), to = Date.parse([today, ...list.map((p) => p.endDate)].sort().pop())
  const at = (d) => Math.min(100, Math.max(0, ((Date.parse(d) - from) / (to - from || 1)) * 100))
  const years = []
  for (let y = new Date(from).getUTCFullYear() + 1; y <= new Date(to).getUTCFullYear(); y++) years.push(y)
  const every = Math.ceil(years.length / 8)
  const row = 'grid items-center gap-x-3.5 gap-y-1.5 py-2 md:grid-cols-[230px_1fr]'
  return (
    <div className="px-4 pb-5 pt-4">
      <div className={row}><span className={`text-[12.5px] ${muted}`}>Bar = PO dates · solid = money used</span>
        <div className={`relative h-[18px] text-[11.5px] ${muted}`}>{years.filter((_, i) => i % every === 0).map((y) => <span key={y} className="absolute" style={{ left: `${Math.min(94, at(`${y}-01-01`))}%` }}>{y}</span>)}</div></div>
      {list.map((p) => {
        const l = at(p.startDate), w = Math.max(0.6, at(p.endDate) - l), r = lasts[p.poId]
        return (
          <div key={p.poId} className={row}>
            <span className="min-w-0 text-sm"><b className="[overflow-wrap:anywhere]">{p.poNumber}</b><span className={`block text-[12.5px] ${muted}`}>{p.projectName} · {p.metrics.utilizationPct}% used</span></span>
            <div className="relative h-[26px] rounded-[7px] bg-slate-100 dark:bg-surface-raised" title={`${fmtDate(p.startDate)} to ${fmtDate(p.endDate)}${r?.beforeEnd ? ` · ${runOutText(r)}` : ''}`}>
              <div className={`absolute inset-y-0 overflow-hidden rounded-[7px] ${PLANNED}`} style={{ left: `${l}%`, width: `${w}%` }}><i className={`block h-full ${NET}`} style={{ width: `${Math.min(100, p.metrics.utilizationPct)}%` }} /></div>
              {r?.beforeEnd && <i className="absolute inset-y-0 w-1 -translate-x-1/2 bg-amber-400" style={{ left: `${at(r.lastsUntil)}%` }} />}
              <i className="absolute -inset-y-1.5 border-l-2 border-rose-500" style={{ left: `${at(today)}%` }} />
            </div>
          </div>
        )
      })}
      <p className={`mt-2 flex flex-wrap gap-x-4 text-[12.5px] ${muted}`}><span><b className="text-rose-500">|</b> Today. When the solid part passes this line, a PO is spending faster than its time.</span>
        {list.some((p) => lasts[p.poId]?.beforeEnd) && <span><b className="text-amber-500">|</b> Its money runs out here at today&apos;s spending.</span>}</p>
    </div>
  )
}
