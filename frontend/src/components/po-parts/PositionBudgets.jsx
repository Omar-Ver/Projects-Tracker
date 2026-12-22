import { useEffect, useState } from 'react'
import { api, errorText } from '../../api'
import { useToast } from '../../context'
import { plainAmount } from '../../format'
import { Modal } from '../ui'

/** What is left on a line item right now: line budget − amount billed (utilized) so far. */
export function lineLeft(li) {
  return Number(li.metrics.remaining)
}

/**
 * Set the position budget of a PO's lines (after a PO is created, or from a line's "needs a position budget" alert).
 * po: { id | poId, poNumber, currency, lineItems: [{ id | lineItemId, lineNumber, description, monthlyRate, positionBudget }] }
 */
export function PositionBudgetsModal({ po, onlyLineId, justCreated, onClose, onSaved }) {
  const toast = useToast()
  const poId = po.poId ?? po.id
  const all = [...po.lineItems]
    .map((l) => ({ ...l, lid: l.lineItemId ?? l.id }))
    .filter((l) => !onlyLineId || l.lid === onlyLineId)
    .sort((a, b) => String(a.lineNumber).localeCompare(String(b.lineNumber), undefined, { numeric: true }))
  // while some lines still have no position budget, only those are listed (the set is fixed when the pop-up opens,
  // so a line doesn't vanish while its budget is being typed); with none missing, every line is listed to change one
  const [missingIds] = useState(() => new Set(all.filter((l) => l.positionBudget == null).map((l) => l.lid)))
  const onlyMissing = !onlyLineId && missingIds.size > 0
  const lines = onlyMissing ? all.filter((l) => missingIds.has(l.lid)) : all
  const [values, setValues] = useState(() => Object.fromEntries(lines.map((l) => [l.lid, l.positionBudget ?? ''])))
  const suggestions = useBudgetSuggestions(poId)
  const suggested = lines.filter((l) => suggestions[l.lid]?.length > 0).length
  const [saving, setSaving] = useState(false)
  const changed = lines.filter((l) => values[l.lid] !== '' && Number(values[l.lid]) >= 0 && Number(values[l.lid]) !== Number(l.positionBudget ?? NaN))
  const missing = lines.filter((l) => values[l.lid] === '' || values[l.lid] == null).length
  const save = async () => {
    setSaving(true)
    let done = 0
    try {
      for (const l of changed) {
        await api.put(`/api/purchase-orders/${poId}/line-items/${l.lid}/position-budget`, { positionBudget: Number(values[l.lid]) })
        done++
      }
      toast.success('Position budgets saved', `${done} line(s) on ${po.poNumber}`)
      onSaved?.(); onClose()
    } catch (e) {
      toast.error('Could not save all position budgets', `${done} saved. ${errorText(e)}`)
      if (done) onSaved?.()
    } finally { setSaving(false) }
  }
  const single = !!onlyLineId
  return (
    <Modal open onClose={onClose} title={single ? `Position budget · ${po.poNumber} line ${lines[0]?.lineNumber}` : `Position budgets · ${po.poNumber}`} width={single ? 'max-w-lg' : 'max-w-2xl'}
      footer={<>
        {!single && <span className="mr-auto self-center text-xs text-slate-500">{missing ? `${missing} line(s) still without a position budget` : 'All lines have a position budget'}</span>}
        <button className="btn-secondary" onClick={onClose}>{single ? 'Cancel' : 'Set later'}</button>
        <button className="btn-primary" disabled={saving || changed.length === 0} onClick={save}>Save{changed.length > 1 ? ` (${changed.length})` : ''}</button>
      </>}>
      <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">
        {single ? 'What we pay for each position on this line after our margin.' : <>{justCreated ? <>PO <b>{po.poNumber}</b> was created. </> : null}Set what we pay for each position per line after our margin.</>}
        {onlyMissing && all.length > lines.length && <> Only the <b>{lines.length}</b> line{lines.length === 1 ? '' : 's'} still missing one {lines.length === 1 ? 'is' : 'are'} listed.</>}
        {' '}New hires on a line get its position budget by default. Lines without one show a <span className="font-semibold text-amber-700 dark:text-amber-400">Position budget needed</span> alert on the PO until it's set.
        {suggested > 0 && <> <b>{suggested}</b> line{suggested === 1 ? '' : 's'} {suggested === 1 ? 'has' : 'have'} budgets already used for the same role on other POs: click one to use it, or type your own.</>}
      </p>
      <div className="max-h-[55vh] divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
        {lines.map((l, i) => (
          <div key={l.lid} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Line {l.lineNumber}</p>
              <p className="break-words text-xs text-slate-500">{l.description} · rate {plainAmount(l.monthlyRate)}/mo</p>
            </div>
            <input type="number" min="0" step="0.01" className="input w-40" placeholder="Position budget" autoFocus={i === 0}
              aria-label={`Position budget for line ${l.lineNumber}`}
              value={values[l.lid]} onChange={(e) => setValues((v) => ({ ...v, [l.lid]: e.target.value }))} />
            <span className="w-10 text-xs text-slate-500">{po.currency}</span>
            {suggestions[l.lid]?.length > 0 && (
              <div className="basis-full">
                <BudgetSuggestions list={suggestions[l.lid]} value={values[l.lid]} currency={po.currency}
                  onPick={(v) => setValues((s) => ({ ...s, [l.lid]: v }))} />
              </div>
            )}
          </div>
        ))}
      </div>
    </Modal>
  )
}

/** Position budgets already used for the same role (or the same rate) on other POs: click one to use it, or type your own. */
export function BudgetSuggestions({ list, value, currency, onPick }) {
  if (!list || list.length === 0) return null
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      <span className="text-[11px] text-slate-500">Used on other POs:</span>
      {list.map((s) => {
        const picked = value !== '' && value != null && Number(value) === Number(s.positionBudget)
        return (
          <button key={s.positionBudget} type="button" onClick={() => onPick(String(Number(s.positionBudget)))}
            title={`${s.match === 'SAME_ROLE' ? 'Same role' : 'Same monthly rate'} on: ${s.sources.join(', ')}`}
            className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset transition ${picked
              ? 'bg-indigo-600 text-white ring-indigo-600'
              : s.match === 'SAME_ROLE'
                ? 'bg-indigo-50 text-indigo-700 ring-indigo-300 hover:bg-indigo-100 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-500/40'
                : 'bg-slate-50 text-slate-600 ring-slate-300 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-600'}`}>
            {picked && '✓ '}{plainAmount(s.positionBudget)} {currency}
            <span className="font-normal opacity-75"> · {s.match === 'SAME_ROLE' ? 'same role' : 'same rate'} · {s.sources[0]}{s.sources.length > 1 ? ` +${s.sources.length - 1}` : ''}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Suggestions for every line of a PO, keyed by line id. */
export function useBudgetSuggestions(poId) {
  const [map, setMap] = useState({})
  useEffect(() => {
    if (!poId) return
    let cancel = false
    api.get(`/api/purchase-orders/${poId}/position-budget-suggestions`).then((r) => { if (!cancel) setMap(r || {}) }).catch(() => {})
    return () => { cancel = true }
  }, [poId])
  return map
}
