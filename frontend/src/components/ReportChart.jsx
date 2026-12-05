// Report charts in plain SVG: columns, lines (over time) and ranked share bars (instead of a pie: bars on one
// baseline compare more exactly). One y-axis only, at most three series, thin marks with 4px rounded data-ends,
// hairline grid, legend for two or more series, hover / keyboard tooltips. The table under the chart has every value.
import { useEffect, useMemo, useState } from 'react'

const SERIES = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)']
/** Plot size: shorter, with a narrower axis margin, on a phone so the bars get the room. */
const frame = (width) => width < 480
  ? { H: 230, PAD: { top: 12, right: 8, bottom: 40, left: 44 } }
  : { H: 300, PAD: { top: 16, right: 16, bottom: 44, left: 64 } }

/**
 * The chart's width, kept in step with its box. A callback ref, so the box is measured whenever it appears (the
 * first render may be the "nothing to chart" message, and a one-time effect would then never measure: the chart
 * stayed 640px wide and pushed phone screens sideways).
 */
function useWidth() {
  const [node, setNode] = useState(null)
  const [w, setW] = useState(640)
  useEffect(() => {
    if (!node) return
    setW(Math.max(220, Math.floor(node.getBoundingClientRect().width)) || 640)
    const ro = new ResizeObserver(([e]) => setW(Math.max(220, Math.floor(e.contentRect.width))))
    ro.observe(node)
    return () => ro.disconnect()
  }, [node])
  return [setNode, w]
}

/** 0-based "nice" ticks covering [min, max]. */
function ticks(min, max, count = 5) {
  if (min === max) { max = max === 0 ? 1 : max * 1.2; min = Math.min(0, min) }
  const span = max - min, raw = span / count
  const pow = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => span / s <= count) || raw
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step
  const out = []
  for (let v = lo; v <= hi + step / 1e6; v += step) out.push(Number(v.toFixed(10)))
  return out
}

/** Bar from the baseline y0 to y, 4px rounded at the data end, square at the baseline. */
function barPath(x, w, y0, y) {
  const r = Math.min(4, w / 2, Math.abs(y0 - y))
  if (y <= y0) return `M${x},${y0} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y0} Z`
  return `M${x},${y0} V${y - r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y - r} V${y0} Z`
}

/**
 * kind: 'columns' | 'lines' | 'share'.  categories: x labels.  series: [{ key, label, values }] (up to 3).
 * format(v): how a value reads (money, count, %).  shortFormat(v): axis ticks.
 */
export default function ReportChart({ kind, categories, series, format, shortFormat, title }) {
  const [ref, width] = useWidth()
  const [tip, setTip] = useState(null)   // { x, y, i }
  const shown = series.slice(0, 3)
  if (!categories.length || !shown.length) return <p className="p-6 text-center text-sm text-slate-500">Nothing to chart for these settings.</p>
  return (
    <div className="viz-root relative" ref={ref}>
      {shown.length > 1 && (
        <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs" style={{ color: 'var(--viz-ink-2)' }} aria-label="Legend">
          {shown.map((s, i) => (
            <li key={s.key} className="flex items-center gap-1.5">
              {kind === 'lines'
                ? <svg width="16" height="8" aria-hidden="true"><line x1="0" y1="4" x2="16" y2="4" stroke={SERIES[i]} strokeWidth="2" strokeLinecap="round" /></svg>
                : <svg width="10" height="10" aria-hidden="true"><rect width="10" height="10" rx="2" fill={SERIES[i]} /></svg>}
              {s.label}
            </li>
          ))}
        </ul>
      )}
      {kind === 'share'
        ? <ShareBars categories={categories} s={shown[0]} format={format} />
        : <Plot kind={kind} width={width} categories={categories} series={shown} format={format} shortFormat={shortFormat} tip={tip} setTip={setTip} title={title} />}
    </div>
  )
}

function Plot({ kind, width, categories, series, format, shortFormat, tip, setTip, title }) {
  const { H, PAD } = frame(width)
  const innerW = width - PAD.left - PAD.right, innerH = H - PAD.top - PAD.bottom
  const all = series.flatMap((s) => s.values.map((v) => Number(v) || 0))
  const t = ticks(Math.min(0, ...all), Math.max(0, ...all))
  const lo = t[0], hi = t[t.length - 1]
  const y = (v) => PAD.top + innerH - ((v - lo) / (hi - lo || 1)) * innerH
  const n = categories.length, band = innerW / n
  const cx = (i) => PAD.left + band * i + band / 2
  const y0 = y(0)
  // x labels: as many as fit
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(innerW / 64))))
  const maxChars = Math.max(5, Math.floor((band * every) / 6.6))   // an 11px label is ~6.6px a character
  const barW = Math.max(2, Math.min(24, (band * 0.72 - 2 * (series.length - 1)) / series.length))
  const groupW = barW * series.length + 2 * (series.length - 1)

  const pointer = (ev) => {
    const box = ev.currentTarget.getBoundingClientRect()
    const px = ((ev.clientX - box.left) / box.width) * width
    const i = Math.max(0, Math.min(n - 1, Math.floor((px - PAD.left) / band)))
    setTip({ i, x: cx(i), y: Math.min(...series.map((s) => y(Number(s.values[i]) || 0))) })
  }
  return (
    <div className="relative">
      <svg width={width} height={H} role="img" aria-label={title} className="block select-none"
        onPointerMove={kind === 'lines' ? pointer : undefined} onPointerLeave={() => setTip(null)}>
        {t.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} stroke={v === 0 ? 'var(--viz-axis)' : 'var(--viz-grid)'} strokeWidth="1" shapeRendering="crispEdges" />
            <text x={PAD.left - 8} y={y(v)} dy="0.32em" textAnchor="end" fontSize="11" fill="var(--viz-muted)" className="tabular-nums">{shortFormat(v)}</text>
          </g>
        ))}
        {/* labels counted back from the last one, so the spacing stays even and the latest point is always named */}
        {categories.map((c, i) => (n - 1 - i) % every === 0 && (
          <text key={i} x={cx(i)} y={H - PAD.bottom + 18} textAnchor="middle" fontSize="11" fill="var(--viz-muted)">
            <title>{c}</title>{String(c).length > maxChars ? `${String(c).slice(0, maxChars - 1)}…` : c}
          </text>
        ))}
        {kind === 'columns' && categories.map((c, i) => (
          <g key={i} tabIndex={0} aria-label={`${c}: ${series.map((s) => `${s.label} ${format(s.values[i])}`).join(', ')}`}
            onPointerEnter={() => setTip({ i, x: cx(i), y: Math.min(...series.map((s) => y(Number(s.values[i]) || 0))) })}
            onFocus={() => setTip({ i, x: cx(i), y: Math.min(...series.map((s) => y(Number(s.values[i]) || 0))) })} onBlur={() => setTip(null)}
            className="outline-none">
            {/* hit area: the whole band, bigger than the bars */}
            <rect x={PAD.left + band * i} y={PAD.top} width={band} height={innerH} fill="transparent" />
            {tip?.i === i && <rect x={PAD.left + band * i + 1} y={PAD.top} width={band - 2} height={innerH} fill="var(--viz-grid)" opacity="0.5" />}
            {series.map((s, k) => {
              const v = Number(s.values[i]) || 0
              const x = cx(i) - groupW / 2 + k * (barW + 2)
              return v === 0 ? null : <path key={s.key} d={barPath(x, barW, y0, y(v))} fill={SERIES[k]} />
            })}
          </g>
        ))}
        {kind === 'lines' && <>
          {tip && <line x1={tip.x} x2={tip.x} y1={PAD.top} y2={PAD.top + innerH} stroke="var(--viz-axis)" strokeWidth="1" />}
          {series.map((s, k) => (
            <g key={s.key}>
              <polyline fill="none" stroke={SERIES[k]} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"
                points={s.values.map((v, i) => `${cx(i)},${y(Number(v) || 0)}`).join(' ')} />
              {s.values.map((v, i) => (n <= 24 || i === n - 1 || tip?.i === i) && (
                <circle key={i} cx={cx(i)} cy={y(Number(v) || 0)} r="4" fill={SERIES[k]} stroke="var(--viz-surface)" strokeWidth="2" />
              ))}
            </g>
          ))}
        </>}
      </svg>
      {tip && (
        <div className="pointer-events-none absolute z-10 min-w-36 -translate-x-1/2 -translate-y-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-white/10 dark:bg-[#0f1b30]"
          style={{ left: Math.max(80, Math.min(width - 80, tip.x)), top: Math.max(56, tip.y - 8) }}>
          <p className="mb-1 font-medium" style={{ color: 'var(--viz-ink-2)' }}>{categories[tip.i]}</p>
          {series.map((s, k) => (
            <p key={s.key} className="flex items-center gap-2">
              <svg width="12" height="4" aria-hidden="true"><line x1="0" y1="2" x2="12" y2="2" stroke={SERIES[k]} strokeWidth="2" strokeLinecap="round" /></svg>
              <b className="tabular-nums" style={{ color: 'var(--viz-ink)' }}>{format(s.values[tip.i])}</b>
              <span style={{ color: 'var(--viz-ink-2)' }}>{s.label}</span>
            </p>
          ))}
        </div>
      )}
    </div>
  )
}

/** Ranked horizontal bars, largest first, one hue, with each part's share of the total. */
function ShareBars({ categories, s, format }) {
  const rows = useMemo(() => categories.map((c, i) => ({ c, v: Math.max(0, Number(s.values[i]) || 0) }))
    .filter((r) => r.v > 0).sort((a, b) => b.v - a.v), [categories, s])
  const total = rows.reduce((a, r) => a + r.v, 0)
  const max = rows[0]?.v || 1
  if (!rows.length) return <p className="p-6 text-center text-sm text-slate-500">No positive values to compare.</p>
  return (
    <ul className="space-y-2" aria-label={`${s.label}: share of the total`}>
      {rows.slice(0, 25).map((r) => (
        // phones: name and value on one line, the bar under them; wider: name, bar, value side by side
        <li key={r.c} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-xs sm:grid-cols-[minmax(6rem,12rem)_1fr_auto]" tabIndex={0}
          title={`${r.c}: ${format(r.v)} (${((r.v / total) * 100).toFixed(1)}%)`}>
          <span className="truncate" style={{ color: 'var(--viz-ink-2)' }}>{r.c}</span>
          <svg height="14" width="100%" aria-hidden="true" preserveAspectRatio="none" className="order-last col-span-2 sm:order-none sm:col-span-1">
            <rect x="0" y="1" height="12" rx="4" width={`${Math.max(0.5, (r.v / max) * 100)}%`} fill="var(--series-1)" />
          </svg>
          <span className="whitespace-nowrap tabular-nums"><b style={{ color: 'var(--viz-ink)' }}>{format(r.v)}</b>
            <span className="ml-1.5" style={{ color: 'var(--viz-muted)' }}>{((r.v / total) * 100).toFixed(1)}%</span></span>
        </li>
      ))}
      {rows.length > 25 && <li className="text-xs text-slate-500">…and {rows.length - 25} more (see the table).</li>}
    </ul>
  )
}
