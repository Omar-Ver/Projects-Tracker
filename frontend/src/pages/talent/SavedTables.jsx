// Saved candidate tables: pick one, keep the current one under a name, start with one, share it.
import { useState } from 'react'
import { BookmarkPlus, Star, Users } from 'lucide-react'
import { api, errorText } from '../../api'
import { useToast } from '../../context'
import { Dlg } from './parts'

const WHO = [['me', 'Only me'], ['some', 'People I choose'], ['all', 'Everyone in the Talent Pool']]
const sharing = (t) => (t.everyone ? 'all' : t.people.length ? 'some' : 'me')

/** saved: {tables, people}; picked: the one in use; changed: the table no longer looks like it; setup: what would be saved now. */
export default function SavedTables({ saved, picked, changed, setup, onPick, onSaved }) {
  const toast = useToast()
  const [dlg, setDlg] = useState(null), [busy, setBusy] = useState(false)
  const run = async (fn, done) => {
    setBusy(true)
    try { const id = await fn(); await onSaved(id); if (done) toast.success(done); setDlg(null) } catch (e) { toast.error('That did not work', errorText(e)) } finally { setBusy(false) }
  }
  const body = (t, more) => ({ name: t.name, setup: t.setup, everyone: t.everyone, people: t.people, ...more })
  const sharedWith = (t) => (t.everyone ? 'Shared with everyone in the Talent Pool' : t.people.length ? `Shared with ${t.people.map((id) => saved.people.find((p) => p.id === id)?.fullName).filter(Boolean).join(', ') || 'nobody active'}` : 'Only you see it')
  return (
    <div className="t-box" style={{ marginBottom: 14 }}>
      <p className="t-sec" style={{ marginTop: 0 }}>Saved tables {!saved.tables.length && <span className="t-mut t-sm">choose your usual columns and filters below, then save them here</span>}</p>
      <div className="t-pills" role="group" aria-label="Saved tables">
        {saved.tables.map((t) => (
          <button key={t.id} type="button" aria-pressed={picked?.id === t.id} onClick={() => onPick(t)} title={t.mine ? sharedWith(t) : `Shared by ${t.owner}`}>
            {t.first && <Star className="t-i" style={{ width: 13, height: 13, fill: 'currentColor', marginRight: 5 }} aria-label="Your default" />}{t.name}
            {!t.mine ? <small style={{ margin: '0 0 0 6px' }}>by {t.owner}</small> : (t.everyone || t.people.length > 0) && <Users className="t-i" style={{ width: 13, height: 13, marginLeft: 6 }} aria-label="Shared" />}
          </button>))}
      </div>
      <div className="t-sm" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 14px', marginTop: 10 }}>
        <button type="button" className="t-btn t-s" onClick={() => setDlg({ kind: 'save' })}><BookmarkPlus className="t-i" />Save as new</button>
        {picked && <>
          <span className="t-mut">{picked.mine ? sharedWith(picked) : `Shared by ${picked.owner}`}{changed ? '. Changed since it was saved' : ''}</span>
          {changed && <button type="button" className="t-lk" onClick={() => onPick(picked)}>Undo the changes</button>}
          {picked.mine && changed && <button type="button" className="t-lk" disabled={busy} onClick={() => run(async () => { await api.put(`/api/talent/tables/${picked.id}`, body(picked, { setup })); return picked.id }, 'Changes saved')}>Save the changes</button>}
          <button type="button" className="t-lk" disabled={busy} onClick={() => run(async () => { await api.put('/api/talent/tables/first', { id: picked.first ? null : picked.id }) }, picked.first ? 'It is no longer your default' : `"${picked.name}" opens by itself from now on`)}>{picked.first ? 'Remove as my default' : 'Make it my default'}</button>
          {picked.mine && <button type="button" className="t-lk" onClick={() => setDlg({ kind: 'edit', t: picked })}>Rename or share</button>}
          {picked.canDelete && <button type="button" className="t-lk" style={{ color: 'var(--bad)' }} onClick={() => setDlg({ kind: 'delete', t: picked })}>Delete</button>}
        </>}
      </div>
      {dlg?.kind === 'delete' && <Dlg title={`Delete "${dlg.t.name}"?`} width={420} onClose={() => setDlg(null)}
        footer={<><button type="button" className="t-btn" onClick={() => setDlg(null)}>Cancel</button><button type="button" className="t-btn t-no" disabled={busy} onClick={() => run(async () => { await api.del(`/api/talent/tables/${dlg.t.id}`) }, 'Saved table deleted')}>Delete</button></>}>
        <p>{dlg.t.everyone || dlg.t.people.length ? 'It also goes away for the people it is shared with. ' : ''}Candidates are not touched.</p></Dlg>}
      {(dlg?.kind === 'save' || dlg?.kind === 'edit') && <SaveDlg t={dlg.t} people={saved.people} noDefault={!saved.tables.some((x) => x.first)} setup={setup} body={body} onClose={() => setDlg(null)} onSaved={onSaved} />}
    </div>
  )
}

function SaveDlg({ t, people, noDefault, setup, body, onClose, onSaved }) {
  const toast = useToast()
  const [name, setName] = useState(t?.name || ''), [who, setWho] = useState(t ? sharing(t) : 'me'), [chosen, setChosen] = useState(t?.people || [])
  const [first, setFirst] = useState(!t && noDefault), [q, setQ] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const list = people.filter((p) => p.fullName.toLowerCase().includes(q.trim().toLowerCase()))
  const with_ = chosen.filter((id) => people.some((p) => p.id === id))
  const ok = name.trim() && (who !== 'some' || with_.length)
  const save = async () => {
    setBusy(true); setError('')
    const share = { name: name.trim(), everyone: who === 'all', people: who === 'some' ? with_ : [] }
    try {
      let id = t?.id
      if (t) await api.put(`/api/talent/tables/${t.id}`, body(t, share)); else id = (await api.post('/api/talent/tables', { setup, ...share })).id
      if (first) await api.put('/api/talent/tables/first', { id })
      await onSaved(id)
      toast.success(t ? 'Saved' : `"${share.name}" saved`, who === 'all' ? 'Everyone in the Talent Pool can use it.' : who === 'some' ? `Shared with ${with_.length} ${with_.length === 1 ? 'person' : 'people'}.` : 'Only you see it.')
      onClose()
    } catch (e) { setError(errorText(e)); setBusy(false) }
  }
  return (
    <Dlg title={t ? 'Rename or share' : 'Save this table'} sub={t ? null : 'Keeps the columns, their names, the date format, who is in it, and the subject and text of the e-mail. Not the names or words typed into the rows.'} width={480} onClose={onClose}
      footer={<><button type="button" className="t-btn" onClick={onClose}>Cancel</button><button type="button" className="t-btn t-p" disabled={!ok || busy} onClick={save}>Save</button></>}>
      <label className="t-f">Name<input className="t-in" maxLength={80} value={name} placeholder="For example: Weekly list for the client" onChange={(e) => { setName(e.target.value); setError('') }} onKeyDown={(e) => e.key === 'Enter' && ok && !busy && save()} /></label>
      {error && <p role="alert" className="t-sm" style={{ color: 'var(--bad)', marginTop: 4 }}>{error}</p>}
      <p className="t-sec">Who can use it</p>
      <div className="t-pills" role="group" aria-label="Who can use it">{WHO.map(([k, l]) => <button key={k} type="button" aria-pressed={who === k} onClick={() => setWho(k)}>{l}</button>)}</div>
      {who === 'some' && (people.length ? <>
        {people.length > 6 && <input className="t-in" type="search" style={{ width: '100%', marginTop: 10 }} placeholder="Search a name" aria-label="Search people" value={q} onChange={(e) => setQ(e.target.value)} />}
        <div className="t-pick" style={{ maxHeight: 220, marginTop: 8 }}>{list.map((p) => <label key={p.id}><input type="checkbox" checked={chosen.includes(p.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, p.id] : chosen.filter((x) => x !== p.id))} /><span>{p.fullName}</span></label>)}
          {!list.length && <p className="t-mut" style={{ padding: 10 }}>Nobody matches.</p>}</div></>
        : <p className="t-mut t-sm" style={{ marginTop: 8 }}>Nobody else can see the Talent Pool yet. An administrator can give them access.</p>)}
      {who !== 'me' && <p className="t-mut t-sm" style={{ marginTop: 8 }}>They can use it but not change it. They see only the candidates, clients and salaries they may see themselves.</p>}
      {!t && <label style={{ display: 'flex', gap: 8, marginTop: 14 }}><input type="checkbox" checked={first} onChange={(e) => setFirst(e.target.checked)} />Make it my default: it opens by itself</label>}
    </Dlg>
  )
}
