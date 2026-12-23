// What the Talent Pool's data means: worked out from the board the server sends, never stored.
import { createContext, useContext } from 'react'
import { posId } from '../../format'

export const Pool = createContext(null)
export const usePool = () => useContext(Pool)
export { posId }

const COLORS = ['#ff8a7a', '#ffc04d', '#63d6a8', '#5cb8ff', '#b58cff', '#ff8fc4', '#8fd64f', '#4fd3d8']
const HUES = ['#ffb35c', '#6fc9ff', '#7fe0c0', '#ff93b0', '#b9a2ff', '#c5dd62', '#8fb0ff', '#f0a6e6']
export const colorOf = (id) => COLORS[(id - 1) % 8]
export const pipeHue = (i) => COLORS[(i * 3 + 1) % 8]
export const confetti = COLORS

/** The job title without its level: what the pipeline is grouped by. */
export const family = (t) => (t || '').split('|')[0].replace(/\b(junior|senior|mid|lead)\b/gi, '').replace(/\s+/g, ' ').trim() || 'Other'
export const initials = (n) => n.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase()
export const days = (n) => (n ? `${n} day${n > 1 ? 's' : ''}` : 'today')
export const CLIENT_STATUSES = ['Sent to the client', 'Client interview', 'Client accepted', 'Client declined', 'Waiting for the client']
export const passed = (a) => a?.result === 'PASSED'
export const isEmailFile = (n) => /\.(msg|eml)$/i.test(n)
export const list = (ids) => ids.map(posId).join(', ')
const ST = { IN: 'in', REJECTED: 'rej', ACCEPTED: 'acc' }

export function makeModel(board) {
  const positions = board.positions.map((p) => ({ ...p, title: p.title || 'Position', project: p.project || 'No project' }))
  const byPos = new Map(positions.map((p) => [p.id, p]))
  const names = [...new Set(positions.map((p) => p.project))].sort((a, b) => a.localeCompare(b))
  const hue = (project) => HUES[Math.max(0, names.indexOf(project)) % HUES.length]
  const people = board.candidates.map((c) => ({
    ...c, disc: c.discardedDaysLeft != null, color: colorOf(c.id),
    apps: Object.fromEntries(c.applications.map((a) => [a.vacancyId, { st: ST[a.status], reason: a.reason, days: a.daysWaiting, client: a.clientStatus, on: a.assignedOn, until: a.until }])),
    pic: c.pictureAt ? `/api/talent/candidates/${c.id}/picture?v=${Date.parse(c.pictureAt)}` : null,
    pipe: c.pipelineTitle || family(c.role),
  }))
  const byId = new Map(people.map((c) => [c.id, c]))
  const st = (c, p) => c.apps[p.id]?.st
  const on = (p, ...s) => people.filter((c) => s.includes(st(c, p)))
  const accepted = (p) => on(p, 'acc')[0]
  const running = (c) => Object.keys(c.apps).map(Number).filter((k) => c.apps[k].st === 'in')
  const hiredFor = (c) => { const k = Object.keys(c.apps).find((x) => c.apps[x].st === 'acc'); return k ? Number(k) : null }
  const needs = (p) => !p.onHold && !accepted(p) && !on(p, 'in').length
  const free = people.filter((c) => !c.disc && !hiredFor(c) && !running(c).length)
  const { positionDays: LP, candidateDays: LC } = board.rules
  const lateP = (p) => !p.onHold && !accepted(p) && p.daysOpen > LP
  const lateC = (c, p) => st(c, p) === 'in' && !p.onHold && !accepted(p) && c.apps[p.id].days > LC
  // how much more they expect than the position's budget; 0 when it fits, or when either isn't known (or may not be seen)
  const over = (c, p) => (c.expectedSalary != null && p?.budget != null ? Math.max(0, Number(c.expectedSalary) - Number(p.budget)) : 0)
  // out of the pool as a mistake: whoever decides, or whoever added them while nobody decided anything
  const mayRemove = (c, canDecide) => canDecide || (c.addedByMe && !Object.values(c.apps).some((a) => a.st !== 'in'))
  // their level: their own, else the position's
  const level = (c, p) => c.seniority || p?.seniority || ''
  const levelOf = (ids) => [...new Set(ids.map((k) => byPos.get(Number(k))?.seniority).filter(Boolean))].join(' / ')
  const offLevel = (c, p) => (c.seniority && p?.seniority && c.seniority.toLowerCase() !== p.seniority.toLowerCase() ? `${c.seniority}, and the position is ${p.seniority}` : '')
  const canPut = (c, p) => !p.onHold && !accepted(p) && !['in', 'acc'].includes(st(c, p))
  // "Needs your attention": which positions and which candidates each one is about
  const ATT = {
    need: { p: needs }, miss: { p: (p) => !accepted(p), c: (c) => !c.tech || !c.hr },
    ready: { p: (p) => !p.onHold && !accepted(p), c: (c) => passed(c.tech) && passed(c.hr) }, late: { p: lateP, c: lateC },
    over: { p: (p) => !accepted(p), c: (c, p) => over(c, p) > 0 },
  }
  const hit = (c, p, a) => st(c, p) === 'in' && !!ATT[a].c?.(c, p) && (a === 'late' || ATT[a].p(p))
  const attP = (p, a) => (a === 'need' || (a === 'late' && lateP(p)) ? ATT[a].p(p) : people.some((c) => hit(c, p, a)))
  const inPipe = (p) => free.filter((c) => c.pipe === family(p.title) && canPut(c, p) && st(c, p) !== 'rej')
  const matches = (c) => positions.filter((p) => family(p.title) === c.pipe && canPut(c, p) && st(c, p) !== 'rej').map((p) => p.id)
  const families = [...new Set([...positions.map((p) => family(p.title)), ...people.map((c) => c.pipelineTitle).filter(Boolean)])].sort()
  return { positions, people, byPos, byId, projects: names, hue, st, on, accepted, running, hiredFor, needs, free, lateP, lateC, over, level, levelOf, offLevel, mayRemove, canPut, hit, attP, inPipe, matches, families, rules: board.rules, currency: board.currency }
}
