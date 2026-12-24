// The budget of an open position: shown with a way to add or change it, with or without a PO.
// Used by the Opened Positions table and the open position lists.
import { useState } from 'react'
import { Pencil, Plus, Wallet } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { money, posId } from '../format'
import { Field, Modal, Spinner } from './ui'

/** v: an open position (VacancyDto). Nothing at all for people who may not see budgets. */
export function PositionBudget({ v, className = '' }) {
  const { can } = useAuth()
  const [editing, setEditing] = useState(false)
  if (!can.see.budget) return null
  const has = v.positionBudget != null
  const mayEdit = can.po.positions && (v.status === 'OPEN' || v.status === 'ON_HOLD')
  if (!has && !mayEdit) return null
  const amount = <><span className="text-slate-500 dark:text-slate-400">Budget</span> <span className="whitespace-nowrap font-medium tabular-nums">{money(v.positionBudget, v.currency)}</span></>
  return (
    <>
      {!mayEdit ? <span className={`text-xs ${className}`}>{amount}</span> : (
        <button type="button" onClick={() => setEditing(true)} aria-label={has ? `Change the budget of ${posId(v.id)}` : `Add a budget to ${posId(v.id)}`}
          className={`group rounded text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${has ? '' : 'font-semibold text-indigo-600 hover:underline dark:text-indigo-400'} ${className}`}>
          {has ? <>{amount} <Pencil className="inline h-3 w-3 align-[-1px] text-slate-400 group-hover:text-indigo-600 dark:group-hover:text-indigo-300" /></>
            : <span className="inline-flex items-center gap-0.5 whitespace-nowrap"><Plus className="h-3 w-3" />Add budget</span>}
        </button>
      )}
      {editing && <BudgetModal v={v} onClose={() => setEditing(false)} />}
    </>
  )
}

function BudgetModal({ v, onClose }) {
  const toast = useToast()
  const { refresh } = useSystem()
  const [value, setValue] = useState(v.positionBudget == null ? '' : String(v.positionBudget))
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const changed = value === '' ? v.positionBudget != null : Number(value) !== Number(v.positionBudget ?? NaN)
  const save = async () => {
    setBusy(true); setError(null)
    try {
      const r = await api.put(`/api/vacancies/${v.id}/budget`, { positionBudget: value === '' ? null : Number(value) })
      toast.success('Position budget saved', `${v.role} · ${posId(v.id)}: ${r.positionBudget == null ? 'no budget' : money(r.positionBudget, r.currency)}`)
      onClose(); refresh()
    } catch (e) { setError(e.fieldErrors?.positionBudget || null); toast.error('Could not save the budget', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Position budget · ${posId(v.id)}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={!changed || busy} onClick={save}>{busy ? <Spinner className="h-4 w-4" /> : <Wallet className="h-4 w-4" />}Save budget</button></>}>
      <form className="space-y-4 text-sm" onSubmit={(e) => { e.preventDefault(); if (changed && !busy) save() }}>
        <p className="text-slate-600 [overflow-wrap:anywhere] dark:text-slate-400"><b>{v.role}</b> · {v.projectName}{v.poMissing ? ', no PO yet' : `, PO ${v.poNumber} line ${v.lineNumber}`}</p>
        <Field label="Position budget / month" error={error}
          hint={v.poMissing ? 'It stays with the position. When you assign the PO you can keep it or change it.' : v.vacatedByEmployeeId ? 'Empty: the budget of the person they replace is used.' : 'Whoever is hired for it starts with this budget.'}>
          <input type="number" min="0" step="0.01" className="input" autoFocus value={value} onChange={(e) => { setValue(e.target.value); setError(null) }} />
        </Field>
      </form>
    </Modal>
  )
}
