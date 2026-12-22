import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { api, errorText } from '../../api'
import { useToast } from '../../context'
import { Field, IconButton, Modal } from '../../components/ui'
import { CARDS, DEFAULT_LAYOUT, saveLayout } from './layout'

/** Show, hide and order the cards, and choose the saved view the Dashboard opens on. available: the cards this user may see. */
export default function Customise({ layout, available, onClose, onSaved }) {
  const toast = useToast()
  const [l, setL] = useState(layout)
  const [views, setViews] = useState([])
  const [busy, setBusy] = useState(false)
  useEffect(() => { api.get('/api/saved-filters?scope=dashboard').then(setViews).catch(() => {}) }, [])
  const list = l.order.filter((k) => available.includes(k))
  const move = (k, by) => setL((x) => {
    const to = list[list.indexOf(k) + by], order = [...x.order], a = order.indexOf(k), b = order.indexOf(to)
    order[a] = to; order[b] = k
    return { ...x, order }
  })
  const toggle = (k) => setL((x) => ({ ...x, hidden: x.hidden.includes(k) ? x.hidden.filter((h) => h !== k) : [...x.hidden, k] }))
  const save = async () => {
    setBusy(true)
    try { await saveLayout(l); toast.success('Dashboard saved', 'It looks like this for you only.'); onSaved(l) }
    catch (e) { toast.error('Could not save', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title="Customise my dashboard"
      footer={<>
        <button className="btn-ghost mr-auto" onClick={() => setL(DEFAULT_LAYOUT)}>Reset</button>
        <button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>Save</button></>}>
      <p className="mb-2 text-sm text-slate-600 dark:text-slate-400">Untick a card to hide it, or move it up or down. Only you see these changes.</p>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
        {list.map((k, i) => {
          const name = CARDS.find((c) => c.key === k).label
          return (
            <li key={k} className="flex items-center gap-2 px-3 py-1.5">
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-1.5 text-sm font-medium">
                <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={!l.hidden.includes(k)} onChange={() => toggle(k)} />{name}
              </label>
              <IconButton icon={ArrowUp} label={`Move ${name} up`} disabled={i === 0} onClick={() => move(k, -1)} />
              <IconButton icon={ArrowDown} label={`Move ${name} down`} disabled={i === list.length - 1} onClick={() => move(k, 1)} />
            </li>
          )
        })}
      </ul>
      <Field className="mt-4" label="Open on" hint={views.length ? 'One of your saved views, or one shared with everyone.' : 'Save some filters first (Saved › Save these filters) to open on them.'}>
        <select className="input" value={views.some((v) => v.id === l.view) ? l.view : ''} onChange={(e) => setL({ ...l, view: Number(e.target.value) || null })}>
          <option value="">Everything (no filters)</option>
          {views.map((v) => <option key={v.id} value={v.id}>{v.name}{v.mine ? '' : ` · shared by ${v.owner}`}</option>)}
        </select>
      </Field>
    </Modal>
  )
}
