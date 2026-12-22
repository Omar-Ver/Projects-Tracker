// Report charts in plain SVG:
//   columns / stacked columns / lines / area on one value axis (never two),
//   horizontal bars (long names read better), ranked share bars (instead of a pie: bars on one baseline compare more
//   exactly) and a split bar (one whole cut into its five largest parts and "Other", instead of a donut).
// At most three series, thin marks with 4px rounded data-ends, 2px surface gaps between stacked segments, hairline grid,
// a legend for two or more series, hover / keyboard tooltips. The table under the chart has every value.
import { useEffect, useMemo, useRef, useState } from 'react'

const SERIES = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)', 'var(--series-5)', 'var(--series-6)']
/** Plot size: shorter, with a narrower axis margin, on a phone so the bars get the room. */
const frame = (width) => width < 480
  ? { H: 230, PAD: { top: 12, right: 8, bottom: 40, left: 44 } }
  : { H: 300, PAD: { top: 16, right: 16, bottom: 44, left: 64 } }

/** The kinds a chart can take, with what each needs: lines / area need a time axis, stacked two measures or more. */
export const CHART_KINDS = [
  { key: 'columns', label: 'Columns' },
  { key: 'bars', label: 'Bars' },
  { key: 'stacked', label: 'Stacked', needs: 'several' },
  { key: 'lines', label: 'Lines', needs: 'time' },
  { key: 'area', label: 'Area', needs: 'time' },
  { key: 'share', label: 'Share of total' },
  { key: 'split', label: 'Split of total' },
]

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

/** Bar from the baseline y0 to y, rounded (r) at the data end, square at the baseline. */
function barPath(x, w, y0, y, round = 4) {
  const r = Math.min(round, w / 2, Math.abs(y0 - y))
  if (y <= y0) return `M${x},${y0} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y0} Z`
  return `M${x},${y0} V${y - r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y - r} V${y0} Z`
}

const num = (v) => Number(v) || 0

/**
 * kind: one of CHART_KINDS.  categories: x labels.  series: [{ key, label, values }] (up to 3; share / split / area
 * use the first).  format(v): how a value reads (money, count, %).  shortFormat(v): axis ticks.
 */
export default function ReportChart({ kind, categories, series, format, shortFormat, title }) {
  const [ref, width] = useWidth()
  const [tip, setTip] = useState(null)   // { x, y, i }
  const single = ['share', 'split', 'area'].includes(kind)
  const shown = series.slice(0, single ? 1 : 3)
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
      {kind === 'share' ? <ShareBars categories={categories} s={shown[0]} format={format} />
        : kind === 'split' ? <SplitBar categories={categories} s={shown[0]} format={format} />
        : kind === 'bars' ? <HBars categories={categories} series={shown} format={format} />
        : <Plot kind={kind} width={width} categories={categories} series={shown} format={format} shortFormat={shortFormat} tip={tip} setTip={setTip} title={title} />}
    </div>
  )
}

function Plot({ kind, width, categories, series, format, shortFormat, tip, setTip, title }) {
  const { H, PAD } = frame(width)
  const stacked = kind === 'stacked'
  const line = kind === 'lines' || kind === 'area'
  const innerW = width - PAD.left - PAD.right, innerH = H - PAD.top - PAD.bottom
  const n = categories.length
  // stacked: the axis covers each column's positive and negative totals
  const all = stacked
    ? categories.flatMap((_, i) => [series.reduce((a, s) => a + Math.max(0, num(s.values[i])), 0), series.reduce((a, s) => a + Math.min(0, num(s.values[i])), 0)])
    : series.flatMap((s) => s.values.map(num))
  const t = ticks(Math.min(0, ...all), Math.max(0, ...all))
  const lo = t[0], hi = t[t.length - 1]
  const y = (v) => PAD.top + innerH - ((v - lo) / (hi - lo || 1)) * innerH
  const band = innerW / n
  const cx = (i) => PAD.left + band * i + band / 2
  const y0 = y(0)
  // x labels: as many as fit
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(innerW / 64))))
  const maxChars = Math.max(5, Math.floor((band * every) / 6.6))   // an 11px label is ~6.6px a character
  const barW = stacked ? Math.max(2, Math.min(24, band * 0.62)) : Math.max(2, Math.min(24, (band * 0.72 - 2 * (series.length - 1)) / series.length))
  const groupW = stacked ? barW : barW * series.length + 2 * (series.length - 1)
  const top = (i) => (stacked
    ? y(series.reduce((a, s) => a + Math.max(0, num(s.values[i])), 0))
    : Math.min(...series.map((s) => y(num(s.values[i])))))

  const pointer = (ev) => {
    const box = ev.currentTarget.getBoundingClientRect()
    const px = ((ev.clientX - box.left) / box.width) * width
    const i = Math.max(0, Math.min(n - 1, Math.floor((px - PAD.left) / band)))
    setTip({ i, x: cx(i), y: top(i) })
  }
  return (
    <div className="relative">
      <svg width={width} height={H} role="img" aria-label={title} className="block select-none"
        onPointerMove={line ? pointer : undefined} onPointerLeave={() => setTip(null)}>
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
        {!line && categories.map((c, i) => {
          let pos = 0, neg = 0
          const lastPos = series.map((s) => num(s.values[i])).findLastIndex((v) => v > 0)
          const lastNeg = series.map((s) => num(s.values[i])).findLastIndex((v) => v < 0)
          return (
            <g key={i} tabIndex={0} aria-label={`${c}: ${series.map((s) => `${s.label} ${format(s.values[i])}`).join(', ')}`}
              onPointerEnter={() => setTip({ i, x: cx(i), y: top(i) })}
              onFocus={() => setTip({ i, x: cx(i), y: top(i) })} onBlur={() => setTip(null)}
              className="outline-none">
              {/* hit area: the whole band, bigger than the bars */}
              <rect x={PAD.left + band * i} y={PAD.top} width={band} height={innerH} fill="transparent" />
              {tip?.i === i && <rect x={PAD.left + band * i + 1} y={PAD.top} width={band - 2} height={innerH} fill="var(--viz-grid)" opacity="0.5" />}
              {series.map((s, k) => {
                const v = num(s.values[i])
                if (v === 0) return null
                if (!stacked) return <path key={s.key} d={barPath(cx(i) - groupW / 2 + k * (barW + 2), barW, y0, y(v))} fill={SERIES[k]} />
                // stacked: each segment sits on the ones below it, with a 2px surface gap; only the outer one is rounded
                const from = v > 0 ? pos : neg, to = from + v
                if (v > 0) pos = to; else neg = to
                const outer = k === (v > 0 ? lastPos : lastNeg)
                const gapA = from === 0 ? 0 : v > 0 ? -1 : 1, gapB = outer ? 0 : v > 0 ? 1 : -1
                return <path key={s.key} d={barPath(cx(i) - barW / 2, barW, y(from) + gapA, y(to) + gapB, outer ? 4 : 0)} fill={SERIES[k]} />
              })}
            </g>
          )
        })}
        {line && <>
          {tip && <line x1={tip.x} x2={tip.x} y1={PAD.top} y2={PAD.top + innerH} stroke="var(--viz-axis)" strokeWidth="1" />}
          {series.map((s, k) => (
            <g key={s.key}>
              {kind === 'area' && (
                <path d={`M${cx(0)},${y0} ${s.values.map((v, i) => `L${cx(i)},${y(num(v))}`).join(' ')} L${cx(n - 1)},${y0} Z`} fill={SERIES[k]} opacity="0.1" />
              )}
              <polyline fill="none" stroke={SERIES[k]} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"
                points={s.values.map((v, i) => `${cx(i)},${y(num(v))}`).join(' ')} />
              {s.values.map((v, i) => (n <= 24 || i === n - 1 || tip?.i === i) && (
                <circle key={i} cx={cx(i)} cy={y(num(v))} r="4" fill={SERIES[k]} stroke="var(--viz-surface)" strokeWidth="2" />
              ))}
            </g>
          ))}
        </>}
      </svg>
      {tip && (
        <div className="pointer-events-none absolute z-10 min-w-36 -translate-x-1/2 -translate-y-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-white/10 dark:bg-surface-card"
          style={{ left: Math.max(80, Math.min(width - 80, tip.x)), top: Math.max(56, tip.y - 8) }}>
          <p className="mb-1 font-medium" style={{ color: 'var(--viz-ink-2)' }}>{categories[tip.i]}</p>
          {series.map((s, k) => (
            <p key={s.key} className="flex items-center gap-2">
              <svg width="12" height="4" aria-hidden="true"><line x1="0" y1="2" x2="12" y2="2" stroke={SERIES[k]} strokeWidth="2" strokeLinecap="round" /></svg>
              <b className="tabular-nums" style={{ color: 'var(--viz-ink)' }}>{format(s.values[tip.i])}</b>
              <span style={{ color: 'var(--viz-ink-2)' }}>{s.label}</span>
            </p>
          ))}
          {stacked && series.length > 1 && (
            <p className="mt-1 border-t border-slate-100 pt-1 dark:border-white/10" style={{ color: 'var(--viz-ink-2)' }}>
              Total <b className="tabular-nums" style={{ color: 'var(--viz-ink)' }}>{format(series.reduce((a, s) => a + num(s.values[tip.i]), 0))}</b>
            </p>
          )}
        </div>
      )}
    </div>
  )
}

/** Horizontal bars in the report's own order, one row per category; a single measure gets its value at the tip. */
function HBars({ categories, series, format }) {
  const max = Math.max(1e-9, ...series.flatMap((s) => s.values.map((v) => Math.abs(num(v)))))
  const rows = categories.slice(0, 40)
  return (
    <ul className="space-y-2" aria-label="Bars">
      {rows.map((c, i) => (
        <li key={`${c}-${i}`} tabIndex={0} title={`${c}: ${series.map((s) => `${s.label} ${format(s.values[i])}`).join(', ')}`}
          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-xs sm:grid-cols-[minmax(6rem,12rem)_1fr_auto]">
          <span className="truncate" style={{ color: 'var(--viz-ink-2)' }}>{c}</span>
          <span className="order-last col-span-2 space-y-0.5 sm:order-none sm:col-span-1">
            {series.map((s, k) => (
              <svg key={s.key} height={series.length > 1 ? 9 : 14} width="100%" aria-hidden="true" preserveAspectRatio="none" className="block">
                <rect x="0" y="1" height={series.length > 1 ? 7 : 12} rx={series.length > 1 ? 3 : 4} width={`${Math.max(0, (Math.max(0, num(s.values[i])) / max) * 100)}%`} fill={SERIES[k]} />
              </svg>
            ))}
          </span>
          <span className="whitespace-nowrap tabular-nums">
            {series.length === 1 ? <b style={{ color: 'var(--viz-ink)' }}>{format(series[0].values[i])}</b> : null}
          </span>
        </li>
      ))}
      {categories.length > rows.length && <li className="text-xs text-slate-500">…and {categories.length - rows.length} more (see the table).</li>}
    </ul>
  )
}

/** Ranked horizontal bars, largest first, one hue, with each part's share of the total. */
function ShareBars({ categories, s, format }) {
  const rows = useMemo(() => categories.map((c, i) => ({ c, v: Math.max(0, num(s.values[i])) }))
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

/** Rough width of a short label at 11px semibold (digits, "." and "%"), plus the segment's inner padding. */
const labelWidth = (text) => text.length * 6.6 + 12

/** One whole split into parts: a segmented bar of the five largest and "Other". Every share is printed: inside its
 *  segment when it fits, otherwise just under it with a small tick (on a second line if it would touch its neighbour). */
function SplitBar({ categories, s, format }) {
  const parts = useMemo(() => {
    const all = categories.map((c, i) => ({ c: String(c), v: Math.max(0, num(s.values[i])) })).filter((p) => p.v > 0).sort((a, b) => b.v - a.v)
    if (all.length <= 6) return all.map((p, i) => ({ ...p, color: SERIES[i] }))
    const rest = all.slice(5)
    return [...all.slice(0, 5).map((p, i) => ({ ...p, color: SERIES[i] })),
      { c: `Other (${rest.length})`, v: rest.reduce((a, p) => a + p.v, 0), color: 'var(--series-other)', other: rest.map((p) => p.c) }]
  }, [categories, s])
  const total = parts.reduce((a, p) => a + p.v, 0)
  // the bar's width decides which shares fit inside their segment
  const barRef = useRef(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = barRef.current
    if (!el) return undefined
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [parts.length])
  if (!parts.length) return <p className="p-6 text-center text-sm text-slate-500">No positive values to split.</p>
  const pct = (v) => `${((v / total) * 100).toFixed(1)}%`
  // where each segment sits (gaps of 2px between them), and whether its share fits inside
  const gap = 2, usable = Math.max(0, width - gap * (parts.length - 1))
  let x = 0
  const geo = parts.map((p) => {
    const w = usable * (p.v / total), g = { left: x, w, center: x + w / 2, fits: width > 0 && w >= labelWidth(pct(p.v)) }
    x += w + gap
    return g
  })
  // shares that don't fit go under the bar, centred on their segment, kept inside the bar's width; a label that
  // would touch one already placed goes to the next line down (as many lines as needed)
  const outside = []
  const lineEnd = []
  parts.forEach((p, i) => {
    if (geo[i].fits || !width) return
    const lw = labelWidth(pct(p.v)) - 8
    const left = Math.min(Math.max(geo[i].center - lw / 2, 0), Math.max(0, width - lw))
    let line = lineEnd.findIndex((end) => left >= end + 4)
    if (line < 0) line = lineEnd.length
    lineEnd[line] = left + lw
    outside.push({ i, left, line, lw })
  })
  const lines = outside.length ? Math.max(...outside.map((o) => o.line)) + 1 : 0
  return (
    <div>
      <div ref={barRef} className="flex h-7 w-full gap-0.5" role="img" aria-label={`${s.label}: ${parts.map((p) => `${p.c} ${format(p.v)} (${pct(p.v)})`).join(', ')}`}>
        {parts.map((p, i) => (
          <div key={p.c} tabIndex={0} className="flex min-w-0 items-center justify-center overflow-hidden rounded px-1.5 text-[11px] font-semibold"
            style={{ width: `${(p.v / total) * 100}%`, background: p.color, color: i === 3 && !p.other ? '#0b0b0b' : '#ffffff' }}
            title={`${p.c}: ${format(p.v)} (${pct(p.v)})${p.other ? ` · ${p.other.join(', ')}` : ''}`}>
            {geo[i].fits && <span className="whitespace-nowrap tabular-nums">{pct(p.v)}</span>}
          </div>
        ))}
      </div>
      {/* shares too wide for their segment: under it, with a tick pointing up at it */}
      {lines > 0 && (
        <div className="relative w-full text-[11px] font-semibold tabular-nums" style={{ height: lines * 18 + 4, color: 'var(--viz-ink)' }} aria-hidden="true">
          {outside.map(({ i, left, line, lw }) => (
            <span key={parts[i].c}>
              <span className="absolute w-px" style={{ left: geo[i].center, top: 0, height: 4 + line * 18, background: parts[i].color }} />
              <span className="absolute whitespace-nowrap text-center" style={{ left, top: 4 + line * 18, width: lw, lineHeight: '16px' }}>{pct(parts[i].v)}</span>
            </span>
          ))}
        </div>
      )}
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs" style={{ color: 'var(--viz-ink-2)' }} aria-label="Legend">
        {parts.map((p) => (
          <li key={p.c} className="flex items-center gap-1.5" title={p.other ? p.other.join(', ') : undefined}>
            <svg width="10" height="10" aria-hidden="true"><rect width="10" height="10" rx="2" fill={p.color} /></svg>
            {p.c} <b className="tabular-nums" style={{ color: 'var(--viz-ink)' }}>{format(p.v)}</b>
            <span style={{ color: 'var(--viz-muted)' }}>{pct(p.v)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
