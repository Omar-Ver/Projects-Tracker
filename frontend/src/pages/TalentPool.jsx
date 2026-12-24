// The Talent Pool: every globe is an open position, every bubble a candidate who passed the internal interviews.
// Hover a bubble for their profile, drag it to another globe or to the pipeline, drop a CV anywhere to add someone.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, Check, ChevronDown, Copy, FileText, Orbit, Plus, Repeat, Table2, Volume2, X } from 'lucide-react'
import { levelInTitle } from '../components/Seniority'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, plainAmount } from '../format'
import { PageSkeleton, copyText, useKept, usePref } from '../components/ui'
import TakePicture, { openLinkedin } from '../components/TakePicture'
import { Globe, Mini, OverCoin, Stars, overText, Tags, resultText } from './talent/parts'
import { AcceptDlg, AddDlg, AssignDlg, CompareDlg, DiscardDlg, PartyDlg, PositionDlg, ProfileDlg, RejectDlg, RemoveDlg } from './talent/dialogs'
import AddToPositionDlg from './talent/AddToPosition'
import TableDlg from './talent/TableDlg'
import { Pool, days, list, makeModel, pipeHue, posId, usePool } from './talent/model'
import Farewell from './talent/Farewell'
import { beep, calm, createScene, pop } from './talent/scene'
import './talent/talent.css'

/** The client filter's choice for positions whose project has no client. */
const NO_CLIENT = '__none__'

export default function TalentPool() {
  const [board, setBoard] = useState(null), [error, setError] = useState(null)
  const { version } = useSystem()
  const asked = useRef(0)
  const load = useCallback(async () => {
    const n = ++asked.current
    try { const b = await api.get('/api/talent'); if (n === asked.current) { setBoard(b); setError(null) } } catch (e) { if (n === asked.current) setError(errorText(e)) }
  }, [])
  // others work here too: look again when coming back to this tab
  useEffect(() => {
    load()
    const back = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [load, version])
  if (!board) return error ? <div className="card p-6 text-sm text-rose-600">{error} <button className="btn-secondary ml-2" onClick={load}>Try again</button></div> : <PageSkeleton />
  return <Board board={board} load={load} />
}

/** Shooting stars of the night sky: across (%), down (px, like the still stars), first one after, then one every so many seconds. */
const SHOOTS = [[78, 60, 1.5, 9], [48, 130, 5, 13], [96, 230, 8, 11], [62, 370, 11, 17], [30, 40, 14, 15], [90, 520, 3.5, 19], [70, 760, 6, 12], [98, 930, 10, 16], [52, 1120, 2.5, 14], [86, 1330, 8.5, 13]]
const SKY = [[4, 90], [46, 40], [74, 190], [14, 560], [66, 820], [30, 1200], [80, 1500]]
const has = (e) => [...(e.dataTransfer?.types || [])].includes('Files')

function Board({ board, load }) {
  const { can } = useAuth()
  const toast = useToast(), navigate = useNavigate()
  const canEdit = can.talentEdit, canDecide = can.talentDecide
  const [playing, setPlaying] = useState([]), [stage, setStage] = useState(null)   // farewells on screen; one whose globe isn't on the page now
  const m = useMemo(() => makeModel(board, playing), [board, playing])
  const [view, setView] = useKept('talent-view', 'globes')
  const [q, setQ] = useKept('talent-q', ''), [fcKept, setFc] = useKept('talent-client', ''), [fpKept, setFp] = useKept('talent-project', ''), [ft, setFt] = useKept('talent-type', '')
  const [group, setGroup] = usePref('talent-group', 'project'), [small, setSmall] = usePref('talent-small', false), [keyOn, setKeyOn] = usePref('talent-key', true)
  const [showRej, setShowRej] = usePref('talent-rejected', true), [sound, setSound] = usePref('talent-sound', false)
  const [folded, setFolded] = useKept('talent-folded', [])
  const [att, setAtt] = useState(''), [dockOpen, setDockOpen] = useState(false), [born, setBorn] = useState(null), [fresh, setFresh] = useState(true)
  const [dlgs, setDlgs] = useState([]), [card, setCard] = useState(null), [note, setNote] = useState(null), [dropping, setDropping] = useState(false), [taking, setTaking] = useState(null)
  const pipeNow = useRef(false)
  const root = useRef(null), layer = useRef(null), scene = useRef(null), skip = useRef(false), seq = useRef(0)

  // ---- pop-ups, one on top of another
  const open = useCallback((type, props = {}) => { setCard(null); const key = ++seq.current; setDlgs((d) => [...d, { key, type, ...props }]) }, [])
  const close = (key) => setDlgs((d) => d.filter((x) => x.key !== key))
  // to one position: several at once, from CVs or the pipeline; else one CV, then where they go
  const add = useCallback((pre = [], files = null) => (pre.length === 1 ? open('addTo', { pid: pre[0], files }) : open('add', { pre, files, later: pipeNow.current })), [open])

  // ---- telling what happened, with a way back
  const noteTimer = useRef(0)
  const toastPool = useCallback((text, undo) => { clearTimeout(noteTimer.current); setNote({ text, undo }); noteTimer.current = setTimeout(() => setNote(null), undo ? 9000 : 3500) }, [])
  useEffect(() => () => clearTimeout(noteTimer.current), [])
  const refresh = useCallback(async (id) => { if (id) { setBorn([id].flat()); setTimeout(() => setBorn(null), 900) } await load() }, [load])

  const act = useMemo(() => {
    const url = (c, rest) => `/api/talent/candidates/${c.id}${rest}`
    const run = async (work, bornId) => {
      try { await work(); await refresh(bornId); return true } catch (e) { toast.error('That did not work', errorText(e)); await load(); return false }
    }
    const back = (work) => async () => { setNote(null); if (await run(work)) toastPool('Undone') }
    // c as they were before: back off the positions, rejected again where they had been
    const unput = async (c, ids) => {
      const rejected = ids.filter((i) => c.apps[i]?.st === 'rej'), added = ids.filter((i) => !rejected.includes(i))
      if (added.length) await api.post(url(c, '/positions/remove'), { vacancyIds: added })
      for (const i of rejected) await api.post(url(c, '/decision/reject'), { vacancyIds: [i], reason: c.apps[i].reason, then: 'PIPELINE', title: c.pipelineTitle, availableFrom: c.availableFrom })
    }
    return {
      /** Several people on one position. Who could not be added is named; the caller reloads. */
      async putMany(people, pid) {
        const done = [], failed = []
        for (const c of people) { try { await api.post(url(c, '/positions'), { vacancyIds: [pid] }); done.push(c) } catch (e) { failed.push(`${c.fullName} (${errorText(e)})`) } }
        return { done, failed, undo: back(async () => { for (const c of done) await unput(c, [pid]) }) }
      },
      async put(c, ids) {
        if (!await run(() => api.post(url(c, '/positions'), { vacancyIds: ids }), c.id)) return false
        beep(sound, [420, 560])
        toastPool(`${c.fullName} is now on ${list(ids)}`, back(() => unput(c, ids)))
        return true
      },
      async toPipeline(c, p) {
        const rest = m.running(c).filter((k) => k !== p.id)
        if (!await run(() => api.post(url(c, '/positions/remove'), { vacancyIds: [p.id] }))) return false
        toastPool(rest.length ? `${c.fullName} is off ${posId(p.id)}, still on ${list(rest)}` : `${c.fullName} is in the pipeline`, back(() => api.post(url(c, '/positions'), { vacancyIds: [p.id], undo: true })))
        return true
      },
      async mistake(c) {
        const on = m.running(c)
        if (!await run(() => api.post(url(c, '/added-by-mistake')))) return false
        toastPool(`${c.fullName} was removed from the Talent Pool`, back(async () => { await api.post(url(c, '/restore')); if (on.length) await api.post(url(c, '/positions'), { vacancyIds: on, undo: true }) }))
        return true
      },
      async reject(c, ids, body) {
        if (!await run(() => api.post(url(c, '/decision/reject'), { vacancyIds: ids, ...body }))) return false
        beep(sound, [240, 170], 0.06, 'triangle')
        toastPool(`${c.fullName} was rejected for ${list(ids)}${body.then === 'DISCARD' ? ' and discarded' : body.then ? ' and kept in the pipeline' : ''}`, back(() => api.post(url(c, '/decision/undo-reject'), { vacancyIds: ids })))
        return true
      },
      async accept(c, p, left, emptied) {
        const leaving = [...(root.current?.querySelectorAll(`.t-b[data-c="${c.id}"]`) || [])].filter((e) => left.includes(parseInt(e.dataset.k, 10)))
        try { await api.post(url(c, `/decision/accept/${p.id}`)) } catch (e) { toast.error('Not accepted', errorText(e)); await load(); return false }
        // the bubbles on the other globes burst before those globes are redrawn without them
        beep(sound, [523, 659, 784, 1047], 0.08, 'triangle')
        leaving.forEach((e) => { pop(e, c.color, layer.current); e.style.opacity = 0 })
        if (leaving.length && !calm()) await new Promise((r) => { setTimeout(r, 450) })
        await refresh()
        setDlgs([{ key: ++seq.current, type: 'party', id: c.id, pid: p.id, left, emptied }])
        return true
      },
      async unaccept(c, p) { const ok = await run(() => api.post(url(c, `/decision/undo-accept/${p.id}`))); if (ok) toastPool(`${c.fullName} is back in the running`); return ok },
      async joinDate(c, p, date) { const ok = await run(() => api.put(url(c, `/decision/joining/${p.id}`), { date })); if (ok) toastPool(date ? `${c.fullName} joins on ${fmtDate(date)}` : `No joining date yet for ${c.fullName}`); return ok },
      async more(c, p, on, reason) { const ok = await run(() => api.put(url(c, `/decision/more/${p.id}`), { open: on, reason: reason?.trim() || null })); if (ok) toastPool(on ? `${posId(p.id)} takes more candidates` : `${posId(p.id)} is closed to others again`); return ok },
      async discard(c) { const ok = await run(() => api.post(url(c, '/decision/discard'))); if (ok) toastPool(`${c.fullName} was discarded`, back(() => api.post(url(c, '/restore')))); return ok },
      async restore(c) { if (await run(() => api.post(url(c, '/restore')))) toastPool(`${c.fullName} is back in the pipeline`, canDecide ? back(() => api.post(url(c, '/decision/discard'))) : null) },
      async client(c, p, status) { const ok = await run(() => api.put(url(c, `/positions/${p.id}/client-status`), { status: status || null })); if (ok) toastPool(status ? `${c.fullName}, ${posId(p.id)}: ${status}` : `Client status cleared for ${c.fullName}`); return ok },
      async erase(c) { const ok = await run(() => api.del(url(c, ''))); if (ok) toastPool(`${c.fullName} was deleted`); return ok },
    }
  }, [m, sound, canDecide, refresh, load, toast, toastPool])

  /** On to the hiring form for someone accepted: for those who may hire; the others copy its address for them. */
  const hireLink = (c, p, big) => {
    const to = `/add?talent=${c.id}&vacancy=${p.id}`, cls = big ? 't-big' : 't-btn t-s t-ok'
    if (p.poMissing && can.emp.fill && !can.hireWithoutPo) return <button type="button" className={cls} disabled title="This position has no PO yet, and hiring without a PO is a permission of its own">Waiting for its PO</button>
    if (can.emp.fill && can.see.employees) return <button type="button" className={cls} disabled={p.onHold} onClick={() => navigate(to)}><span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>Onboard<ArrowRight className="t-i" /></span></button>
    return canDecide ? <button type="button" className={big ? 't-btn' : 't-btn t-s'} onClick={() => copyText(window.location.origin + to).then(() => toastPool('Link copied. Send it to whoever adds employees')).catch((e) => toast.error('Could not copy', e.message))}><Copy className="t-i" />Copy the onboarding link</button> : null
  }

  const openCard = (cid, pid, el, big) => {
    if (skip.current) return
    if (big) { open('profile', { id: cid }); return }
    setCard({ cid, pid, el, pin: true })
  }
  const celebrate = (id, pid) => { beep(sound, [330, 440, 590]); setTimeout(() => root.current?.querySelector(`[data-k="${pid}-${id}"]`)?.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' }), 80) }

  // ---- what is shown
  const s = q.trim().toLowerCase()
  // the client, then only that client's projects; a kept choice that is gone from the board no longer filters
  const clients = [...new Set(m.positions.map((p) => p.client).filter(Boolean))].sort((a, b) => a.localeCompare(b)), noClient = m.positions.some((p) => !p.client)
  const fc = clients.includes(fcKept) || (fcKept === NO_CLIENT && noClient) ? fcKept : ''
  const ofClient = (p) => !fc || (fc === NO_CLIENT ? !p.client : p.client === fc)
  const projects = m.projects.filter((x) => m.positions.some((p) => p.project === x && ofClient(p))), fp = projects.includes(fpKept) ? fpKept : ''
  const within = m.positions.filter((p) => ofClient(p) && (!fp || p.project === fp) && (!ft || (ft === 'rep') === p.replacement)
    && (!s || [posId(p.id), p.title, p.project, p.team || '', ...m.people.filter((c) => c.apps[p.id]).map((c) => c.fullName)].some((x) => x.toLowerCase().includes(s))))
  const shown = att ? within.filter((p) => m.attP(p, att)) : within, narrowed = !!(fc || fp || ft || s)
  const groups = groupBy(shown, group, m)
  const isFolded = (n) => folded.includes(n) && !q && !att
  // what needs attention among the positions the filters leave
  const count = (a) => m.people.filter((c) => within.some((p) => m.hit(c, p, a))).length
  const attention = [['need', within.filter(m.needs).length, 'need candidates'], ['miss', count('miss'), 'missing an assessment'], ['ready', count('ready'), 'ready for a decision'], ['late', within.filter((p) => m.attP(p, 'late')).length, 'positions waiting too long'], ['over', count('over'), 'above the budget'], ['join', within.filter(m.joinLate).length, 'not onboarded by the joining day']].filter((a) => a[1] || a[0] === att)
  const free = m.free, pipe = view === 'pipe'
  pipeNow.current = pipe   // adding while looking at the pipeline starts there

  // ---- the moving part
  useEffect(() => { const t = setTimeout(() => setFresh(false), 2200); scene.current = createScene(root.current); scene.current.build(); return () => { clearTimeout(t); scene.current.destroy(); scene.current = null } }, [])
  useEffect(() => { scene.current?.forget() }, [small])
  // ---- those who joined: their globe says goodbye, once for each user, when nothing else is open
  const told = useRef(new Set())
  const seenBye = useCallback((ids) => api.post('/api/talent/farewells/seen', { vacancyIds: ids }).catch(() => {}), [])
  const quiet = !dlgs.length && !taking
  useEffect(() => {
    const ids = board.farewells.filter((i) => !told.current.has(i))
    if (!ids.length || !quiet) return undefined
    // only while they are looking: not in another tab, nor under one of the app's own windows
    const start = () => {
      if (document.visibilityState !== 'visible' || document.querySelector('[role=dialog][aria-modal=true]')) return false
      ids.forEach((i) => told.current.add(i))
      if (board.watches) { setCard(null); setPlaying((x) => [...x, ...ids]) } else seenBye(ids)
      return true
    }
    if (start()) return undefined
    const t = setInterval(() => { if (start()) clearInterval(t) }, 700)
    return () => clearInterval(t)
  }, [board, quiet, seenBye])
  // and when the time comes while the page is open
  useEffect(() => {
    const next = Math.min(...board.positions.map((p) => p.joining?.vanishIn).filter((s) => s > 0))
    if (next * 1000 > 2e9) return undefined
    const t = setTimeout(load, next * 1000 + 1300)   // the seconds are rounded down
    return () => clearTimeout(t)
  }, [board, load])
  // the globes that are left glide to their new places
  const places = useRef(null)
  const vanished = useCallback((id) => {
    places.current = new Map([...root.current.querySelectorAll('.t-g[data-p]')].map((e) => [e.dataset.p, e.getBoundingClientRect()]))
    setStage(null); setPlaying((x) => x.filter((i) => i !== id)); seenBye([id])
  }, [seenBye])
  useLayoutEffect(() => {
    const was = places.current
    places.current = null
    if (was && !calm()) for (const e of root.current.querySelectorAll('.t-g[data-p]')) {
      const a = was.get(e.dataset.p), b = e.getBoundingClientRect()
      if (a && (a.left !== b.left || a.top !== b.top)) e.animate([{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px)` }, { transform: 'none' }], { duration: 650, easing: 'cubic-bezier(.3,1.25,.4,1)' })
    }
  }, [playing])
  const zoomed = dlgs.find((d) => d.type === 'position')
  useLayoutEffect(() => { scene.current?.build() }, [board, view, q, fc, fp, ft, group, small, showRej, folded, att, zoomed, playing, stage])
  useEffect(() => {
    scene.current?.hold(card?.pid ? `${card.pid}-${card.cid}` : null)
    const bs = card ? [...document.querySelectorAll('.tp .t-b[data-k]')] : []
    bs.forEach((b) => b.classList.add(Number(b.dataset.c) === card.cid ? 't-hot' : 't-dim'))
    return () => bs.forEach((b) => b.classList.remove('t-hot', 't-dim'))
  }, [card])

  // ---- hover, drag and files dropped from outside: one set of listeners that always sees the latest state
  const live = useRef({})
  live.current = { m, canEdit, card, setCard, act, add, dlgs }
  const timers = useRef({})
  const later = useCallback(() => { clearTimeout(timers.current.close); timers.current.close = setTimeout(() => setCard((c) => (c?.pin ? c : null)), 240) }, [])
  const stay = useCallback(() => clearTimeout(timers.current.close), [])
  useEffect(() => {
    const T = timers.current
    const spot = (e) => e.target.closest?.('.t-main .t-b,.t-main .t-chip,.t-dock .t-b')
    let down = null, drag = null
    const L = () => live.current
    const over = (e) => {
      if (e.pointerType === 'touch' || drag) return
      const b = spot(e)
      if (!b) return
      clearTimeout(T.close); clearTimeout(T.open)
      if (L().card?.pin) return
      T.open = setTimeout(() => { if (b.isConnected && !L().dlgs.length) setCard((c) => (c?.el === b ? c : { cid: Number(b.dataset.c), pid: b.dataset.k ? parseInt(b.dataset.k, 10) : null, el: b })) }, L().card ? 60 : 130)
    }
    const out = (e) => { const b = spot(e); if (b && !b.contains(e.relatedTarget)) { clearTimeout(T.open); later() } }
    const end = () => {
      drag?.ghost.remove()
      document.querySelectorAll('.tp .t-can,.tp .t-cant,.tp .t-over').forEach((x) => x.classList.remove('t-can', 't-cant', 't-over'))
      drag = null; down = null
    }
    const press = (e) => {
      const b = spot(e)
      if (b?.classList.contains('t-b') && L().canEdit && e.button === 0) down = { b, x: e.clientX, y: e.clientY }
      if (L().card && !e.target.closest('.t-hc,.t-b,.t-chip')) setCard(null)
    }
    const move = (e) => {
      if (!down) return
      if (!drag) {
        if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 7) return
        const { m: mm } = L(), c = mm.byId.get(Number(down.b.dataset.c))
        if (!c || mm.hiredFor(c)) { down = null; return }
        clearTimeout(T.open); setCard(null)
        const from = down.b.dataset.k ? mm.byPos.get(parseInt(down.b.dataset.k, 10)) : null
        const ghost = down.b.cloneNode(true)
        ghost.removeAttribute('data-k'); ghost.className = 't-b t-in t-ghost'; ghost.style.setProperty('--d', '62px')
        layer.current.append(ghost)
        drag = { c, from, ghost, o: null }
        if (from && mm.st(c, from) === 'in' && !mm.accepted(from)) document.querySelector('.tp .t-dock')?.classList.add('t-can')
        document.querySelectorAll('.t-main .t-g[data-p]').forEach((g) => g.classList.add(mm.canPut(c, mm.byPos.get(Number(g.dataset.p))) ? 't-can' : 't-cant'))
      }
      drag.ghost.style.transform = `translate(${e.clientX - 31}px,${e.clientY - 31}px)`
      const o = document.elementFromPoint(e.clientX, e.clientY)?.closest('.t-g.t-can,.t-dock.t-can') || null
      if (o !== drag.o) { drag.o?.classList.remove('t-over'); o?.classList.add('t-over'); drag.o = o }
    }
    const up = () => {
      if (drag) {
        const { c, o, from } = drag
        skip.current = true; setTimeout(() => { skip.current = false }, 60)   // the click that ends a drag opens nothing
        end()
        if (o) { if (o.dataset.p) L().act.put(c, [Number(o.dataset.p)]); else L().act.toPipeline(c, from) }
      }
      down = null
    }
    const key = (e) => { if (e.key === 'Escape') { if (drag) end(); else if (L().card) { const el = L().card.el; setCard(null); el?.focus?.() } } }
    const scroll = () => { if (L().card && !document.querySelector('.t-hc:hover')) setCard(null) }
    // a CV dropped anywhere on the page; on a globe it goes to that position
    const mark = (el) => { document.querySelectorAll('.t-main .t-over').forEach((x) => x !== el && x.classList.remove('t-over')); el?.classList.add('t-over') }
    const fileOver = (e) => { if (!has(e)) return; e.preventDefault(); if (!L().canEdit || L().dlgs.length || document.querySelector('[role=dialog][aria-modal=true]')) return; setDropping(true); mark(e.target.closest?.('.t-main .t-g')) }
    const fileOut = (e) => { if (!e.relatedTarget) { setDropping(false); mark(null) } }
    const fileDrop = (e) => {
      if (!has(e)) return
      e.preventDefault(); setDropping(false); mark(null)
      if (!L().canEdit || L().dlgs.length || document.querySelector('[role=dialog][aria-modal=true]') || !e.dataTransfer.files.length) return
      const p = L().m.byPos.get(Number(e.target.closest?.('.t-main .t-g')?.dataset.p))
      L().add(p && !p.onHold && !L().m.closed(p) ? [p.id] : [], [...e.dataTransfer.files])
    }
    const on = [['pointerover', over], ['pointerout', out], ['pointerdown', press], ['pointermove', move], ['pointerup', up], ['pointercancel', end]]
    on.forEach(([n, f]) => document.addEventListener(n, f))
    const win = [['keydown', key], ['dragover', fileOver], ['dragleave', fileOut], ['drop', fileDrop]]
    win.forEach(([n, f]) => window.addEventListener(n, f))
    window.addEventListener('scroll', scroll, { passive: true })
    return () => {
      end(); clearTimeout(T.open); clearTimeout(T.close)
      on.forEach(([n, f]) => document.removeEventListener(n, f)); win.forEach(([n, f]) => window.removeEventListener(n, f)); window.removeEventListener('scroll', scroll)
    }
  }, [later])

  const ctx = { m, canEdit, canDecide, showRej, att, born, act, open, add, openCard, openPosition: (pid) => { if (!skip.current) open('position', { pid }) }, refresh, toastPool, celebrate, hireLink }
  const takePicture = (c) => setTaking({ id: c.id, name: c.fullName, linkedin: c.linkedin, opened: openLinkedin(c.linkedin) })
  const savePicture = async (blob) => {
    const fd = new FormData(); fd.append('file', blob, 'picture.jpg')
    try { await api.form(`/api/talent/candidates/${taking.id}/picture`, fd); await refresh(); toastPool(`Picture saved for ${taking.name}`); setTaking(null) } catch (e) { toast.error('Could not save the picture', errorText(e)) }
  }
  const foldAll = () => { const g = groups.map((x) => x[0]); setFolded(g.every((n) => folded.includes(n)) ? [] : [...new Set([...folded, ...g])]) }
  const fold = (n) => { if (att || q) { setAtt(''); setQ(''); setFolded([n]) } else setFolded(folded.includes(n) ? folded.filter((x) => x !== n) : [...folded, n]) }
  let i = 0

  return (
    <Pool.Provider value={ctx}>
      <div ref={root} className="tp -mx-4 -mt-5 sm:-mx-8 lg:-mx-12 lg:-mt-8">
        <div className="t-scene">
          <div className="t-farsky" aria-hidden="true"><div className="t-sun" />{Array.from({ length: 70 }, (_, k) => <i key={k} className="t-st" style={{ left: `${(k * 37.3) % 100}%`, top: (k * 83) % 1500, scale: `${0.4 + (k % 4) * 0.3}` }} />)}<div className="t-shoots">{SHOOTS.map(([x, y, wait, every], k) => <i key={k} style={{ left: `${x}%`, top: y, animationDelay: `${wait}s`, animationDuration: `${every}s` }} />)}</div></div>
          <div className="t-nearsky" aria-hidden="true">{SKY.map(([x, y], k) => <div key={k} className="t-cl" style={{ left: `${x}%`, top: y, scale: `${0.7 + (k % 3) * 0.25}`, animationDelay: `-${k * 13}s` }} />)}</div>
          <div className="t-main">
            <div className="t-top"><div><h1>Talent Pool</h1><p className="t-mut" style={{ marginTop: 6 }}>Every globe is an open position. Every bubble is a candidate.</p></div>
              <button type="button" className="t-btn" onClick={() => open('table', { ids: within.map((p) => p.id), pipe })}><Table2 className="t-i" />Table for e-mail or Excel</button>
              <button type="button" className="t-btn" aria-pressed={sound} onClick={() => { setSound(!sound); beep(!sound, [440, 660]) }}><Volume2 className="t-i" />Sound {sound ? 'on' : 'off'}</button>
              {canEdit && <button type="button" className="t-big" onClick={() => add()}>Add a candidate</button>}</div>
            <div className="t-hud">
              <div style={{ '--h': '#5cb8ff' }}><i>{m.positions.filter((p) => !p.onHold && !m.accepted(p)).length}</i>open positions</div>
              <div style={{ '--h': '#63d6a8' }}><i>{m.people.filter((c) => m.running(c).length).length}</i>candidates in the running</div>
              <div style={{ '--h': '#ffd84d' }}><i>{m.positions.filter((p) => m.closed(p) && !p.joining?.gone).length}</i>accepted, until they join</div>
              {m.positions.some(m.more) && <div style={{ '--h': '#a56bff' }}><i>{m.positions.filter(m.more).length}</i>accepted, open to more</div>}
              <button type="button" style={{ '--h': '#b9a2ff' }} aria-pressed={pipe} onClick={() => setView(pipe ? 'globes' : 'pipe')}><i>{free.length}</i>in the pipeline</button>
            </div>
            {!pipe && <div className="t-attn" role="group" aria-label="Needs your attention"><b>{attention.length ? 'Needs your attention' : 'Nothing needs your attention'}{narrowed ? ' in this filter' : ''}</b>
              {attention.map(([k, n, text]) => <button key={k} type="button" className={`t-at${k === 'ready' ? ' t-go' : ''}`} aria-pressed={att === k} onClick={() => setAtt(att === k ? '' : k)}><i>{n}</i>{n === 1 ? text.replace(/^need /, 'needs ').replace(/^positions /, 'position ') : text}</button>)}
              {att && <button type="button" className="t-lk t-sm" onClick={() => setAtt('')}>Show everything</button>}</div>}
            <div className="t-bar">
              <input className="t-in" type="search" style={{ flex: 1, minWidth: 170 }} placeholder={pipe ? 'Search a name or title' : 'Search ID, team or name'} aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
              {!pipe && <>
                {clients.length > 0 && <select className="t-in" aria-label="Client" value={fc} onChange={(e) => { setFc(e.target.value); setFp('') }}><option value="">All clients</option>{clients.map((x) => <option key={x}>{x}</option>)}{noClient && <option value={NO_CLIENT}>No client</option>}</select>}
                <select className="t-in" aria-label="Project" value={fp} onChange={(e) => setFp(e.target.value)}><option value="">All projects</option>{projects.map((x) => <option key={x}>{x}</option>)}</select>
                <select className="t-in" aria-label="Type" value={ft} onChange={(e) => setFt(e.target.value)}><option value="">Vacancies and replacements</option><option value="new">New vacancies</option><option value="rep">Replacements</option></select>
                <select className="t-in" aria-label="Group by" value={group} onChange={(e) => setGroup(e.target.value)}><option value="project">Group by project</option><option value="type">Group by type</option><option value="need">Needs candidates first</option><option value="wait">Longest open first</option></select>
                <button type="button" className="t-btn" aria-pressed={!showRej} onClick={() => setShowRej(!showRej)}>{showRej ? 'Hide rejected' : 'Show rejected'}</button></>}
              <span className="t-seg">{[['globes', 'Bubbles'], ['list', 'List'], ['pipe', 'Pipeline']].map(([k, l]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}</span>
            </div>
            {!pipe && <div className="t-keyb">{keyOn ? <Legend budgets={m.positions.some((p) => p.budget != null)} days={m.rules.candidateDays} accepted={m.positions.some(m.accepted)} onHide={() => setKeyOn(false)} /> : <button type="button" className="t-btn t-s" onClick={() => setKeyOn(true)}>Show the key</button>}
              <div className="t-tools">{view === 'globes' && <span className="t-seg"><button type="button" aria-pressed={!small} onClick={() => setSmall(false)}>Large</button><button type="button" aria-pressed={small} onClick={() => setSmall(true)}>Small</button></span>}
                <button type="button" className="t-btn t-s" onClick={foldAll}>{groups.length && groups.every((g) => folded.includes(g[0])) ? 'Unfold all' : 'Fold all'}</button></div></div>}
            <div className={fresh ? 't-fresh' : ''}>
              {pipe && <Pipeline q={s} />}
              {!pipe && !shown.length && <p className="t-legend">{m.positions.length ? 'No position matches. Clear the search or the filters.' : 'There is no open position now. When one is opened, its globe shows here.'}</p>}
              {!pipe && groups.map(([n, ps]) => {
                const shut = isFolded(n), need = ps.filter(m.needs).length, run = new Set(ps.flatMap((p) => m.on(p, 'in'))).size
                return (
                  <section key={n} className="t-grp" style={{ '--h': group === 'project' ? m.hue(n) : '#ffd27a' }}>
                    <div className="t-gh"><h2><button type="button" aria-expanded={!shut} onClick={() => fold(n)}><ChevronDown className="t-i" />{n}</button></h2>
                      <p>{ps.length} position{ps.length > 1 ? 's' : ''}{group !== 'need' && need ? ` · ${need} need${need > 1 ? '' : 's'} candidates` : ''}{shut && run ? ` · ${run} in the running` : ''}</p></div>
                    {shut ? null : view === 'globes' ? <div className={`t-row${small ? ' t-sm' : ''}`}>{ps.map((p) => <Globe key={p.id} p={p} i={i++} R={small ? 66 : 92} />)}</div>
                      : <ListTable ps={ps} />}
                  </section>
                )
              })}
            </div>
          </div>
        </div>
      </div>
      {createPortal(
        <div ref={layer} className="tp">
          {!pipe && (!dockOpen || !free.length
            ? <button type="button" className="t-dock t-pill" aria-expanded={false} onClick={() => !skip.current && (free.length ? setDockOpen(true) : setView('pipe'))}><Orbit className="t-i" /><span className="t-dn">Pipeline</span><span className="t-dp">Drop here to keep for later</span><span className="t-cnt t-dn" style={{ position: 'static', boxShadow: 'none' }}>{free.length}</span></button>
            : <section className="t-dock" aria-label="Pipeline"><p className="t-r t-dn">Pipeline<br /><button type="button" className="t-lk t-sm" onClick={() => setView('pipe')}>Open it</button></p><span className="t-dp">Drop here to keep for later</span>
              <ul>{free.map((c) => <li key={c.id} title={c.fullName}><Mini c={c} d={46} as="button" onClick={(e) => openCard(c.id, null, e.currentTarget)} /></li>)}</ul>
              <button type="button" className="t-xb" onClick={() => setDockOpen(false)} aria-label="Close the pipeline"><X className="t-i" /></button></section>)}
          {card && m.byId.get(card.cid) && <Card key={`${card.cid}-${card.pid}`} card={card} onClose={() => setCard(null)} stay={stay} later={later} onPicture={takePicture} />}
          {stage && m.byPos.has(stage) && <div className="t-stage"><Globe p={m.byPos.get(stage)} R={92} /></div>}
          {playing.length > 0 && <Farewell ids={playing} m={m} layer={layer} root={root} stage={stage} onStage={setStage} onGone={vanished} onSkip={() => { setStage(null); setPlaying([]); seenBye(playing) }} wait={fresh} sound={sound} />}
          {note && <div className="t-toast" role="status"><span>{note.text}</span>{note.undo && <button type="button" onClick={note.undo}>Undo</button>}</div>}
          {dropping && <div className="t-fdrop">Drop the CV anywhere, or on a globe</div>}
        </div>, document.body)}
      {dlgs.map((d) => <Dialog key={d.key} d={d} m={m} onClose={() => close(d.key)} />)}
      {taking && <TakePicture name={taking.name} linkedin={taking.linkedin} opened={taking.opened} onClose={() => setTaking(null)} onSave={savePicture} />}
    </Pool.Provider>
  )
}

/** The pop-up asked for, with the candidate and position as they are now; gone when they are. */
function Dialog({ d, m, onClose }) {
  const c = d.id && m.byId.get(d.id), p = d.pid && m.byPos.get(d.pid)
  const missing = (d.id && !c) || (d.pid && !p)
  useEffect(() => { if (missing) onClose() }, [missing]) // eslint-disable-line react-hooks/exhaustive-deps
  if (missing) return null
  switch (d.type) {
    case 'add': return <AddDlg pre={d.pre} files={d.files} later={d.later} linkedin={d.linkedin} onClose={onClose} />
    case 'addTo': return <AddToPositionDlg p={p} files={d.files} onClose={onClose} />
    case 'table': return <TableDlg ids={d.ids} pipe={d.pipe} onClose={onClose} />
    case 'profile': return <ProfileDlg c={c} onClose={onClose} />
    case 'assign': return <AssignDlg c={c} onClose={onClose} />
    case 'position': return <PositionDlg p={p} onClose={onClose} />
    case 'compare': return <CompareDlg p={p} onClose={onClose} />
    case 'reject': return <RejectDlg c={c} p={p} onClose={onClose} />
    case 'accept': return <AcceptDlg c={c} p={p} onClose={onClose} />
    case 'party': return <PartyDlg c={c} p={p} left={d.left} emptied={d.emptied} onClose={onClose} />
    case 'remove': return <RemoveDlg c={c} p={p} onClose={onClose} />
    case 'discard': return <DiscardDlg c={c} onClose={onClose} />
    case 'erase': return <DiscardDlg c={c} erase onClose={onClose} />
    default: return null
  }
}

const ONBOARD = 'Accepted, until they join'
const ORDER = (LP) => [`Open more than ${LP} days`, `Open ${LP} days or less`, 'Needs candidates', 'Has candidates', ONBOARD, 'On hold']
function groupBy(ps, by, m) {
  const LP = m.rules.positionDays, order = ORDER(LP), map = new Map()
  const key = {
    project: (p) => p.project, type: (p) => (p.replacement ? 'Replacements' : 'New vacancies'),
    wait: (p) => (p.onHold ? 'On hold' : m.accepted(p) ? ONBOARD : p.daysOpen > LP ? order[0] : order[1]),
    need: (p) => (m.needs(p) ? 'Needs candidates' : m.accepted(p) ? ONBOARD : p.onHold ? 'On hold' : 'Has candidates'),
  }[by] || ((p) => p.project)
  for (const p of ps) map.set(key(p), [...(map.get(key(p)) || []), p])
  if (by === 'wait') map.forEach((l) => l.sort((a, b) => b.daysOpen - a.daysOpen))
  return [...map].sort((a, b) => (by === 'project' || by === 'type' ? 0 : order.indexOf(a[0]) - order.indexOf(b[0])) || a[0].localeCompare(b[0]))
}

function Legend({ days: n, budgets, accepted, onHide }) {
  return (
    <div className="t-legend"><b>Key</b>{accepted && <><span><i className="t-dot t-dgold" />Gold: accepted, closed to others</span><span><i className="t-dot t-dvio" />Violet: accepted, open to more</span></>}{budgets && <span><OverCoin text="Above the budget" />Expects more than the budget</span>}
      <span><svg viewBox="0 0 24 24" stroke="var(--ok)"><path d="M10 21a9.5 9.5 0 0 1 0-18" /></svg>Left arc: technical interview</span>
      <span><svg viewBox="0 0 24 24" stroke="var(--ok)"><path d="M14 3a9.5 9.5 0 0 1 0 18" /></svg>Right arc: HR assessment</span>
      <span><svg viewBox="0 0 24 24" stroke="var(--bad)"><path d="M10 21a9.5 9.5 0 0 1 0-18" /></svg>Red: not passed</span>
      <span><svg viewBox="0 0 24 24" stroke="#8fa3b5" strokeDasharray="1 5"><circle cx="12" cy="12" r="9.5" /></svg>Dotted: not added yet</span>
      <span><span className="t-cnt" style={{ position: 'static' }}>3</span>On 3 positions</span>
      <span><span className="t-wt" style={{ position: 'static' }}>{n + 2}d</span>Waiting more than {days(n)}</span>
      <button type="button" className="t-lk t-sm" style={{ marginLeft: 'auto' }} onClick={onHide}>Hide</button></div>
  )
}

function ListTable({ ps }) {
  const m = usePool()
  return (
    <div className="t-lw"><table><thead><tr><th>Position</th><th>Candidates</th><th>Status</th><th><span className="sr-only">Add</span></th></tr></thead><tbody>{ps.map((p) => {
      const people = m.m.people.filter((c) => { const st = m.m.st(c, p); return st && (st !== 'rej' || m.showRej) })
      return (
        <tr key={p.id}><td><b>{posId(p.id)}</b>{p.team && <span className="t-team">{p.team}</span>}<br />{p.title}<br /><span className="t-mut t-sm">{p.project}</span></td>
          <td>{people.length ? people.map((c) => <button key={c.id} type="button" className={`t-chip t-${m.m.st(c, p) === 'in' ? 'on' : m.m.st(c, p)}`} style={{ '--c': c.color }} data-c={c.id} data-k={`${p.id}-${c.id}`} onClick={(e) => m.openCard(c.id, p.id, e.currentTarget)}><i />{c.fullName}{m.m.over(c, p) > 0 && <OverCoin text={overText(c, p, m.m)} />}{m.m.lateC(c, p) && <span className="t-tag t-w">{c.apps[p.id].days}d</span>}</button>) : <span className="t-mut">Nobody yet</span>}</td>
          <td><Tags p={p} style={{ justifyContent: 'start', margin: 0 }} /></td>
          <td>{m.canEdit && !p.onHold && !m.m.closed(p) && <button type="button" className="t-btn t-s" onClick={() => m.add([p.id])}>Add</button>}</td></tr>
      )
    })}</tbody></table></div>
  )
}

function Pipeline({ q }) {
  const { m, canEdit, canDecide, openCard, open, act } = usePool()
  const free = m.free.filter((c) => !q || [c.fullName, c.role || '', c.pipe].some((x) => x.toLowerCase().includes(q))), gone = m.people.filter((c) => c.disc)
  const tubes = [...free.reduce((map, c) => map.set(c.pipe, [...(map.get(c.pipe) || []), c]), new Map())].sort((a, b) => a[0].localeCompare(b[0]))
  let i = 0
  return (
    <>
      {!free.length && <p className="t-legend" style={{ marginBottom: 24 }}>{q ? 'Nobody in the pipeline matches.' : 'Nobody is waiting here. Add someone for later, no open position needed, or keep someone here when you reject them.'}</p>}
      {canEdit && <button type="button" className="t-btn t-p" style={{ marginBottom: 14 }} onClick={() => open('add', { later: true })}><Plus className="t-i" />Add to the pipeline</button>}
      {tubes.map(([n, cs], k) => {
        const fits = new Set(cs.flatMap((c) => m.matches(c))).size
        return (
          <section key={n} className="t-pipe" style={{ '--h': pipeHue(k) }}>
            <div className="t-pl"><h3>{n}</h3><p className="t-mut t-sm">{cs.length} waiting{fits ? `, ${fits} open position${fits > 1 ? 's match' : ' matches'}` : ', no open position now'}</p></div>
            <ul className="t-tube">{cs.map((c) => (
              <li key={c.id} style={{ '--w': `-${(i++ * 0.9) % 4}s` }}><Mini c={c} d={62} as="button" onClick={(e) => openCard(c.id, null, e.currentTarget)} /><b>{c.fullName}</b><br />
                <span className="t-mut">{c.availableFrom ? `From ${fmtDate(c.availableFrom)}` : c.seniority ? c.seniority : /senior/i.test(c.role) ? 'Senior' : /junior/i.test(c.role) ? 'Junior' : c.experienceYears != null ? `${c.experienceYears} years` : ''}</span></li>
            ))}</ul>
          </section>
        )
      })}
      {gone.length > 0 && <details className="t-dis"><summary>Discarded ({gone.length})</summary><p className="t-mut t-sm" style={{ margin: '6px 0' }}>Hidden everywhere else. Their CV and details are deleted for good after {m.rules.discardedKeptDays} days.</p>
        <ul>{gone.map((c) => <li key={c.id}><span><b>{c.fullName}</b> <span className="t-mut">{c.role}{c.role && ', '}{c.discardedDaysLeft ? `${days(c.discardedDaysLeft)} left` : 'deleted tonight'}</span></span>
          {canEdit && <button type="button" className="t-btn t-s" onClick={() => act.restore(c)}>Restore</button>}{canDecide && <button type="button" className="t-btn t-s t-no" onClick={() => open('erase', { id: c.id })}>Delete now</button>}</li>)}</ul></details>}
    </>
  )
}

/** What a bubble says when pointed at (or clicked, then it stays open). */
function Card({ card, onClose, stay, later, onPicture }) {
  const { m, canEdit, canDecide, open, hireLink, act } = usePool()
  const ref = useRef(null)
  const c = m.byId.get(card.cid), p = card.pid ? m.byPos.get(card.pid) : null
  const st = p ? m.st(c, p) || 'in' : 'in', hired = m.hiredFor(c), apps = Object.entries(c.apps).filter(([k]) => m.byPos.has(Number(k)))
  useLayoutEffect(() => {
    const d = ref.current, r = card.el.getBoundingClientRect(), W = d.offsetWidth, H = d.offsetHeight
    let x = r.right + 14
    if (x + W > window.innerWidth - 10) x = r.left - W - 14
    d.style.left = `${Math.max(10, Math.min(x, window.innerWidth - W - 10))}px`
    d.style.top = `${Math.max(10, Math.min(r.top + r.height / 2 - H / 2, window.innerHeight - H - 10))}px`
  }, [card])
  useEffect(() => { if (card.pin) ref.current?.querySelector('button')?.focus({ preventScroll: true }) }, [card.pin])
  const go = (type, props) => { onClose(); open(type, { id: c.id, ...props }) }
  const fact = (title, a, purpose) => {
    const n = c.files.filter((f) => f.purpose === purpose).length
    return <div><b>{title}</b>{a ? <><Stars n={a.score} />{a.score && <br />}{resultText(a)}</> : <span className="t-mut">Not added yet</span>}{n > 0 && <><br /><span className="t-mut">{n} attachment{n > 1 ? 's' : ''}</span></>}</div>
  }
  return (
    <>
      <Links cid={c.id} el={card.el} />
      <div ref={ref} className="t-hc" role="dialog" aria-label={c.fullName} onPointerEnter={stay} onPointerLeave={later}>
        <div className="t-who"><Mini c={c} st={st} d={56} /><div style={{ minWidth: 0 }}><h3>{c.fullName}</h3><p className="t-mut">{[c.role, levelInTitle(c.role) !== m.level(c, p) && m.level(c, p), c.experienceYears != null && `${c.experienceYears} year${c.experienceYears === 1 ? '' : 's'}`].filter(Boolean).join(', ')}</p>
          {c.linkedin && (canEdit && !c.pic ? <button type="button" className="t-lk t-sm" onClick={() => { onClose(); onPicture(c) }}>LinkedIn: take their picture</button> : <a className="t-lk t-sm" href={c.linkedin} target="_blank" rel="noopener noreferrer">LinkedIn profile</a>)}</div></div>
        {c.skills.length > 0 && <div className="t-sk">{c.skills.slice(0, 12).map((s) => <span key={s} className="t-tag">{s}</span>)}{c.skills.length > 12 && <span className="t-tag">{c.skills.length - 12} more</span>}</div>}
        <div className="t-as">{fact('Technical interview', c.tech, 'TECH')}{fact('HR assessment', c.hr, 'HR')}</div>
        {st !== 'rej' && m.offLevel(c, p) && <p className="t-sm" style={{ color: 'var(--warn)', marginBottom: 6 }}>{m.offLevel(c, p)}</p>}
        {c.expectedSalary != null && <p className={p && m.over(c, p) ? 't-overline' : 't-sm'} style={{ marginBottom: 6 }}>{p && m.over(c, p) > 0 ? <><OverCoin text={overText(c, p, m)} />{overText(c, p, m)}</> : <>Expects <b>{plainAmount(c.expectedSalary)} {m.currency}</b> a month{p?.budget != null && <span className="t-mut">, within the budget</span>}</>}</p>}
        <ul className="t-apps">
          {apps.map(([k, a]) => { const o = m.byPos.get(Number(k)); return <li key={k}><span><b>{posId(o.id)}</b> {o.title}{a.client && <><br /><span className="t-tag">{a.client}</span></>}{a.st === 'rej' && a.reason && <><br /><span className="t-mut">{a.reason}</span></>}</span><span className={`t-tag ${a.st === 'rej' ? 't-x' : m.lateC(c, o) ? 't-w' : 't-k'}`}>{a.st === 'rej' ? 'Rejected' : a.st === 'acc' ? (c.hired ? 'Waiting to join' : 'Waiting for onboarding') : a.days ? `Waiting ${days(a.days)}` : 'Added today'}</span></li> })}
          {!apps.length && <li className="t-mut">Not on any position now</li>}
          {!p && !hired && <li><span>Pipeline: <b>{c.pipe}</b>{c.availableFrom && `, from ${fmtDate(c.availableFrom)}`}</span></li>}
        </ul>
        <div className="t-act"><button type="button" className="t-btn t-s" onClick={() => go('profile')}><FileText className="t-i" />CV and profile</button>
          {canEdit && !hired && <button type="button" className="t-btn t-s" onClick={() => go('assign')}><Repeat className="t-i" />{st === 'rej' || !apps.length ? 'Try another position' : 'Add to another'}</button>}</div>
        {canDecide && p && st === 'in' && !m.accepted(p) && <div className="t-act"><button type="button" className="t-btn t-s t-ok" disabled={p.onHold} onClick={() => go('accept', { pid: p.id })}><Check className="t-i" />Accept for {posId(p.id)}</button><button type="button" className="t-btn t-s t-no" onClick={() => go('reject', { pid: p.id })}><X className="t-i" />Reject</button></div>}
        {canEdit && p && st === 'in' && <div className="t-act"><button type="button" className="t-lk t-sm" onClick={() => go('remove', { pid: p.id })}>Added by mistake? Remove</button></div>}
        {canEdit && !canDecide && !p && !hired && m.mayRemove(c, canDecide) && <div className="t-act"><button type="button" className="t-lk t-sm" onClick={() => go('remove')}>Added by mistake? Remove</button></div>}
        {canDecide && p?.onHold && st === 'in' && <p className="t-mut t-sm" style={{ marginTop: 6 }}>On hold: nobody can be accepted until it is resumed.</p>}
        {p && c.hired && <div className="t-act">{c.employeeId && <Link className="t-btn t-s" to={`/employees/${c.employeeId}`}>Employee profile</Link>}<button type="button" className="t-btn t-s" onClick={() => go('position', { pid: p.id })}>Joining date</button></div>}
        {p && !c.hired && st === 'acc' && <div className="t-act">{hireLink(c, p)}{canDecide && <button type="button" className="t-btn t-s t-no" onClick={() => { onClose(); act.unaccept(c, p) }}>Undo accept</button>}</div>}
        {canDecide && !p && !hired && <div className="t-act"><button type="button" className="t-btn t-s t-no" onClick={() => go('discard')}><X className="t-i" />Discard</button></div>}
      </div>
    </>
  )
}

/** Dotted lines to the same person's other bubbles; the bubbles move, so the lines follow. */
function Links({ cid, el }) {
  const svg = useRef(null)
  useEffect(() => {
    let raf = 0
    const mid = (e) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] }
    const draw = () => {
      const a = mid(el), paths = [...document.querySelectorAll(`.t-main .t-b[data-k][data-c="${cid}"]`)].filter((x) => x !== el && !x.classList.contains('t-rej'))
        .map((t) => { const b = mid(t); return `M${a}Q${(a[0] + b[0]) / 2},${Math.min(a[1], b[1]) - 60} ${b}` })
      svg.current?.firstChild.setAttribute('d', paths.join(''))
      raf = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [cid, el])
  return <svg ref={svg} className="t-links" aria-hidden="true"><path d="" /></svg>
}
