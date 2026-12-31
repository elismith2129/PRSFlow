'use client'
// ─────────────────────────────────────────────────────────────────────────────
// Hiring › Staff — who has a login, and the switch for each one (v1.68.0,
// 2026-12-30). Owner only; /api/staff checks that again on the server.
//
// Eli: "need to remove Elise from the app shes left the company. id like to be
// able to do this in the app. a list of active employees and the ability to
// remove access, terminate access etc. maybe there are some analytics we could
// have here?" then "build everything we need to add and remove, change pins,
// freeze etc. and would be good to see those analytics on this same page."
//
// A tab on Hiring, not a page: "im trying not to make more pages" (Oct 5).
// Built without a mock on his "go ahead and build"; the look follows the
// campaign people window (rows, tags, window) so there is nothing new to learn.
//
// THE NUMBERS are only what the app really records per person:
//   Last opened   user_profiles.last_seen_at (stamped on every app load)
//   WOs · 30 days nights of work orders the person submitted themselves
//                 (studio_time_rows.submitted_by_name = their display name;
//                 "submitted for the runner" by the office is not counted)
//   Memos unread  memos sent to their role since they were added, not signed
// NOT here, because nothing records it per person: sign-in counts, failed PIN
// tries (kept by device, not by name) and missed duties (those are per studio
// — openers, closers and floats share them).
//
// Fixed sizes (Oct 5 rule): four tiles one size, the list one height with its
// rows scrolling inside, every row one height.
// ─────────────────────────────────────────────────────────────────────────────
import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '@/lib/supabase'
import { useIsMobile } from '@/hooks/useIsMobile'
import { Hint } from '@/components/ui/Hint'

type Role = 'owner' | 'manager' | 'billing' | 'asst_manager' | 'tech' | 'runner'
type Person = {
  id: string
  name: string
  initials: string
  email: string
  role: Role
  position: string | null
  added_at: string | null
  removed_at: string | null
  frozen_at: string | null
  has_pin: boolean
  pin_set_at: string | null
  last_opened_at: string | null
  last_sign_in_at: string | null
  wo_30: number
  memos_unread: number
  is_me: boolean
}

const ROLES: Role[] = ['runner', 'tech', 'asst_manager', 'billing', 'manager', 'owner']
const ROLE_LABEL: Record<Role, string> = {
  owner: 'Owner', manager: 'Manager', billing: 'Billing', asst_manager: 'Asst. Manager', tech: 'Tech', runner: 'Runner',
}
const ROLE_ORDER: Record<Role, number> = { owner: 0, manager: 1, billing: 2, asst_manager: 3, tech: 4, runner: 5 }
const IDLE_DAYS = 7

type Filter = 'all' | 'frozen' | 'idle' | 'unread'
type Ask = 'remove' | 'freeze' | 'unfreeze' | 'new_pin' | 'restore'

async function api(json: Record<string, unknown>): Promise<{ ok: boolean; json: Record<string, unknown> }> {
  const { data } = await supabase.auth.getSession()
  try {
    const res = await fetch('/api/staff', {
      method: 'POST',
      headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(json),
    })
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>
    return { ok: res.ok, json: body }
  } catch {
    return { ok: false, json: { error: 'Could not reach the server. Check the connection and try again.' } }
  }
}

const LA = 'America/Los_Angeles'
const laDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: LA })
function daysSince(iso: string | null): number | null {
  if (!iso) return null
  const a = new Date(`${laDay(new Date(iso))}T12:00:00Z`).getTime()
  const b = new Date(`${laDay(new Date())}T12:00:00Z`).getTime()
  return Math.max(0, Math.round((b - a) / 86400000))
}
function ago(iso: string | null): string {
  const d = daysSince(iso)
  if (d === null) return 'Never'
  if (d === 0) return 'Today'
  if (d === 1) return 'Yesterday'
  if (d < 31) return `${d} days ago`
  return new Date(iso!).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: LA })
}
const fullDate = (iso: string | null): string =>
  iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: LA }) : '—'
const isIdle = (p: Person): boolean => {
  const d = daysSince(p.last_opened_at)
  return d === null || d >= IDLE_DAYS
}

const tagBase: React.CSSProperties = {
  fontFamily: 'Inter', fontSize: 10, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase',
  borderRadius: 5, padding: '3px 8px', whiteSpace: 'nowrap', background: 'var(--c-wash2)', color: 'var(--c-fg-2)',
}
const colHead: React.CSSProperties = {
  fontFamily: 'Inter', fontSize: 10.5, fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--c-fg-3)',
}
const btn: React.CSSProperties = { padding: '10px 18px', fontSize: 12 }
const fieldLabel: React.CSSProperties = { ...colHead, display: 'block', marginBottom: 5 }
const windowBox: React.CSSProperties = {
  background: 'var(--c-bg)', borderRadius: 16, width: '100%', maxWidth: 540, maxHeight: 'calc(100vh - 48px)', overflowY: 'auto',
  boxShadow: '0 18px 50px rgba(0,0,0,.6), 0 0 0 1px var(--c-wash2)', padding: '18px 20px 20px',
}

function StatusTag({ p }: { p: Person }) {
  if (p.removed_at) return <span style={{ ...tagBase, background: 'var(--c-st-dead)', color: 'var(--c-chip-ink)' }}>Removed</span>
  if (p.frozen_at) return <span style={{ ...tagBase, background: 'var(--c-st-cold)', color: 'var(--c-chip-ink)' }}>Frozen</span>
  if (!p.has_pin) return <span style={{ ...tagBase, background: 'var(--c-st-hot)', color: 'var(--c-hot-text)' }}>No PIN</span>
  return <span style={{ ...tagBase, background: 'var(--c-st-booked)', color: 'var(--c-chip-ink)' }}>Active</span>
}

function Avatar({ p, size = 34 }: { p: Person; size?: number }) {
  return (
    <span style={{
      width: size, height: size, borderRadius: 99, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      background: 'var(--c-wash2)', color: 'var(--c-fg)', fontFamily: "'DM Mono', monospace", fontSize: size * 0.36, fontWeight: 500,
    }}>{p.initials || '·'}</span>
  )
}

export function StaffView() {
  const isMobile = useIsMobile()
  const [people, setPeople] = useState<Person[]>([])
  const [loading, setLoading] = useState(true)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [former, setFormer] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [pin, setPin] = useState<{ name: string; pin: string } | null>(null)

  const load = useCallback(async () => {
    const r = await api({ action: 'list' })
    if (!r.ok) { setLoadErr(String(r.json.error || 'Could not load the staff.')); setLoading(false); return }
    setLoadErr(null)
    setPeople((r.json.people as Person[]) ?? [])
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    const ch = supabase
      .channel('staff-view')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_profiles' }, () => { load() })
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [load])

  const active = useMemo(() => people.filter(p => !p.removed_at), [people])
  const gone = useMemo(() => people.filter(p => !!p.removed_at), [people])
  const counts = useMemo(() => {
    const live = active.filter(p => !p.frozen_at)
    return {
      active: live.length,
      frozen: active.length - live.length,
      idle: live.filter(isIdle).length,
      unread: live.filter(p => p.memos_unread > 0).length,
    }
  }, [active])

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase()
    let list = former ? gone : active
    if (!former) {
      if (filter === 'frozen') list = list.filter(p => !!p.frozen_at)
      if (filter === 'idle') list = list.filter(p => !p.frozen_at && isIdle(p))
      if (filter === 'unread') list = list.filter(p => !p.frozen_at && p.memos_unread > 0)
    }
    if (term) list = list.filter(p => `${p.name} ${p.email} ${ROLE_LABEL[p.role]} ${p.position ?? ''}`.toLowerCase().includes(term))
    return [...list].sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.name.localeCompare(b.name))
  }, [q, former, filter, active, gone])

  const open = openId ? people.find(p => p.id === openId) ?? null : null
  const grid = isMobile ? 'minmax(0,1fr) auto' : 'minmax(0,2.1fr) minmax(0,1fr) minmax(0,1fr) 92px 92px 92px'

  function tile(key: Filter, label: string, n: number, tip?: string) {
    const on = !former && filter === key
    return (
      <button type="button" key={key} onClick={() => { setFormer(false); setFilter(on || key === 'all' ? 'all' : key) }}
        aria-pressed={on}
        style={{
          height: 86, borderRadius: 14, padding: '12px 16px', textAlign: 'left', cursor: 'pointer', border: 'none',
          background: 'var(--c-srf)', boxShadow: on ? '0 0 0 2px var(--c-fg)' : 'var(--c-softsh)', color: 'var(--c-fg)',
          display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minWidth: 0,
        }}>
        <span style={{ ...colHead, display: 'flex', alignItems: 'center', gap: 6 }}>{label}{tip ? <Hint tip={tip} /> : null}</span>
        <span style={{ fontFamily: "'Archivo Black', sans-serif", fontSize: 28, lineHeight: 1 }}>{n}</span>
      </button>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
        {tile('all', 'Active logins', counts.active)}
        {tile('frozen', 'Frozen', counts.frozen, 'Frozen: the PIN is switched off but kept. Unfreeze gives the same PIN back.')}
        {tile('idle', `Not opened in ${IDLE_DAYS}+ days`, counts.idle, 'People with a working login who have not opened the app in a week. A login nobody uses is one to remove.')}
        {tile('unread', 'Memos unread', counts.unread, 'People with at least one memo sent to them that they have not signed off.')}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <input className="c-input c-inset2" value={q} onChange={e => setQ(e.target.value)} placeholder="Search a name, role or email"
          aria-label="Search the staff" autoComplete="off" spellCheck={false} style={{ fontSize: 14.5, height: 44, flex: '1 1 240px', minWidth: 0 }} />
        <div className="c-seg">
          <button type="button" className={!former ? 'c-on' : ''} onClick={() => setFormer(false)} style={{ fontSize: 11.5, padding: '8px 14px' }}>Staff · {active.length}</button>
          <button type="button" className={former ? 'c-on' : ''} onClick={() => { setFormer(true); setFilter('all') }} style={{ fontSize: 11.5, padding: '8px 14px' }}>Former · {gone.length}</button>
        </div>
        <button type="button" className="c-btn" style={btn} onClick={() => setAdding(true)}>+ Add person</button>
      </div>

      <div style={{ background: 'var(--c-srf)', boxShadow: 'var(--c-softsh)', borderRadius: 16, height: 'max(360px, calc(100vh - 330px))', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ display: 'grid', gridTemplateColumns: grid, gap: 12, alignItems: 'center', padding: '12px 18px 10px', flexShrink: 0 }}>
          <span style={colHead}>Name</span>
          {!isMobile && <>
            <span style={colHead}>Role</span>
            <span style={colHead}>Last opened</span>
            <span style={{ ...colHead, display: 'flex', alignItems: 'center', gap: 6 }}>WOs · 30d <Hint tip="Nights of work orders this person submitted themselves in the last 30 days. Ones the office submitted for them are not counted." /></span>
            <span style={colHead}>Memos unread</span>
          </>}
          <span style={{ ...colHead, textAlign: 'right' }}>Login</span>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
          {loading && <div className="c-bempty">Loading…</div>}
          {loadErr && <div className="c-bempty" style={{ opacity: 1, color: 'var(--c-st-hot)' }}>{loadErr}</div>}
          {!loading && !loadErr && rows.length === 0 && <div className="c-bempty">{q.trim() ? 'Nobody matches.' : former ? 'Nobody has been removed.' : 'Nobody here.'}</div>}
          {rows.map((p, i) => {
            const idle = !p.removed_at && !p.frozen_at && isIdle(p)
            return (
              <div key={p.id} role="button" tabIndex={0} onClick={() => setOpenId(p.id)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpenId(p.id) } }}
                style={{
                  display: 'grid', gridTemplateColumns: grid, gap: 12, alignItems: 'center', height: 58, padding: '0 18px', cursor: 'pointer',
                  background: i % 2 === 0 ? 'var(--c-wash)' : 'transparent',
                }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                  <Avatar p={p} />
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontFamily: 'Inter', fontSize: 14.5, fontWeight: 700, color: 'var(--c-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {p.name}{p.is_me ? ' (you)' : ''}
                    </span>
                    <span style={{ display: 'block', fontFamily: 'Inter', fontSize: 12, color: 'var(--c-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {isMobile ? `${ROLE_LABEL[p.role]} · ${p.removed_at ? `removed ${fullDate(p.removed_at)}` : ago(p.last_opened_at)}` : (p.position || p.email)}
                    </span>
                  </span>
                </span>
                {!isMobile && <>
                  <span style={{ fontFamily: 'Inter', fontSize: 13.5, color: 'var(--c-fg-2)' }}>{ROLE_LABEL[p.role]}</span>
                  <span style={{ fontFamily: 'Inter', fontSize: 13.5, fontWeight: idle ? 800 : 400, color: idle ? 'var(--c-fg)' : 'var(--c-fg-2)' }}>
                    {p.removed_at ? `Removed ${fullDate(p.removed_at)}` : ago(p.last_opened_at)}
                  </span>
                  <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 14, color: p.wo_30 ? 'var(--c-fg)' : 'var(--c-fg-3)' }}>{p.wo_30 || '—'}</span>
                  <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 14, fontWeight: p.memos_unread ? 700 : 400, color: p.memos_unread ? 'var(--c-fg)' : 'var(--c-fg-3)' }}>{p.removed_at ? '—' : p.memos_unread || '—'}</span>
                </>}
                <span style={{ textAlign: 'right' }}><StatusTag p={p} /></span>
              </div>
            )
          })}
        </div>
      </div>

      {open && <PersonWindow p={open} onClose={() => setOpenId(null)} onDone={load} onPin={(name, code) => { setOpenId(null); setPin({ name, pin: code }) }} />}
      {adding && <AddWindow onClose={() => setAdding(false)} onDone={load} onPin={(name, code) => { setAdding(false); setPin({ name, pin: code }) }} />}
      {pin && <PinWindow name={pin.name} pin={pin.pin} onClose={() => setPin(null)} />}
    </div>
  )
}

function Shell({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  if (typeof document === 'undefined') return null
  // On <body>, like the "?" tips: a fixed layer inside a scrolling box can be clipped.
  return createPortal(
    <div className="c-modal-backdrop" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={label} onClick={e => e.stopPropagation()} style={windowBox}>{children}</div>
    </div>,
    document.body,
  )
}

const closeBtn: React.CSSProperties = { width: 32, height: 32, borderRadius: 99, padding: 0, background: 'var(--c-wash2)', fontSize: 14, flexShrink: 0 }

function PersonWindow({ p, onClose, onDone, onPin }: { p: Person; onClose: () => void; onDone: () => void; onPin: (name: string, pin: string) => void }) {
  const [ask, setAsk] = useState<Ask | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function run(action: string, extra: Record<string, unknown> = {}) {
    setBusy(true); setErr(null)
    const r = await api({ action, id: p.id, ...extra })
    setBusy(false)
    if (!r.ok) { setErr(String(r.json.error || 'That did not work.')); onDone(); return }
    setAsk(null)
    onDone()
    if (typeof r.json.pin === 'string') { onPin(String(r.json.name || p.name), r.json.pin); return }
    if (action === 'remove') onClose()
  }

  const ASK_TEXT: Record<Ask, { say: string; go: string; hot?: boolean }> = {
    remove: { say: `Remove ${p.name}? The PIN is deleted and they are signed out. Their history stays.`, go: 'Remove access', hot: true },
    freeze: { say: `Freeze ${p.name}? The PIN stops working until you unfreeze.`, go: 'Freeze' },
    unfreeze: { say: `Unfreeze ${p.name}? The same PIN works again.`, go: 'Unfreeze' },
    new_pin: { say: `Give ${p.name} a new PIN? The current one stops working right away.`, go: 'New PIN' },
    restore: { say: `Restore ${p.name}? They get a login again, with a new PIN.`, go: 'Restore access' },
  }

  const facts: [string, React.ReactNode][] = [
    ['Email', p.email || '—'],
    ['Position', p.position || '—'],
    ['Added', fullDate(p.added_at)],
    [p.removed_at ? 'Removed' : 'Last opened', p.removed_at ? fullDate(p.removed_at) : ago(p.last_opened_at)],
    ['Last sign-in', ago(p.last_sign_in_at)],
    ['PIN set', p.has_pin ? fullDate(p.pin_set_at) : 'No PIN'],
    ['WOs submitted · 30 days', p.wo_30],
    ['Memos unread', p.removed_at ? '—' : p.memos_unread],
  ]

  return (
    <Shell label={p.name} onClose={onClose}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <Avatar p={p} size={44} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontFamily: "'Archivo Black', sans-serif", fontSize: 19, color: 'var(--c-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
          <span style={{ display: 'block', marginTop: 4 }}><StatusTag p={p} /></span>
        </span>
        <button type="button" className="c-soft" aria-label="Close" onClick={onClose} style={closeBtn}>✕</button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px 18px', marginBottom: 16 }}>
        <div>
          <span style={fieldLabel}>Role</span>
          <select className="c-input c-inset2" value={p.role} disabled={busy || p.is_me || !!p.removed_at}
            onChange={e => run('set_role', { role: e.target.value })} aria-label="Role"
            style={{ fontSize: 14, height: 40, width: '100%' }}>
            {ROLES.map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
        </div>
        {facts.map(([k, v]) => (
          <div key={k} style={{ minWidth: 0 }}>
            <span style={fieldLabel}>{k}</span>
            <span style={{ display: 'block', fontFamily: 'Inter', fontSize: 14, color: 'var(--c-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', lineHeight: '40px', height: 40 }} title={typeof v === 'string' ? v : undefined}>{v}</span>
          </div>
        ))}
      </div>

      {err && <div style={{ fontFamily: 'Inter', fontSize: 13.5, color: 'var(--c-st-hot)', marginBottom: 12, lineHeight: 1.45 }}>{err}</div>}

      {ask ? (
        <div style={{ background: 'var(--c-wash)', borderRadius: 12, padding: '14px 16px' }}>
          <div style={{ fontFamily: 'Inter', fontSize: 14.5, color: 'var(--c-fg)', lineHeight: 1.45, marginBottom: 12 }}>{ASK_TEXT[ask].say}</div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" className="c-btn" disabled={busy} onClick={() => run(ask)}
              style={{ ...btn, ...(ASK_TEXT[ask].hot ? { background: 'var(--c-st-hot)', color: 'var(--c-hot-text)' } : {}) }}>
              {busy ? 'Working…' : ASK_TEXT[ask].go}
            </button>
            <button type="button" className="c-soft" disabled={busy} onClick={() => { setAsk(null); setErr(null) }} style={{ ...btn, background: 'var(--c-wash2)' }}>Cancel</button>
          </div>
        </div>
      ) : p.removed_at ? (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="c-btn" style={btn} onClick={() => setAsk('restore')}>Restore access</button>
        </div>
      ) : p.is_me ? (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" className="c-btn" style={btn} onClick={() => setAsk('new_pin')}>New PIN</button>
          <span style={{ fontFamily: 'Inter', fontSize: 12.5, color: 'var(--c-fg-3)' }}>You cannot freeze or remove yourself.</span>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          {!p.frozen_at && <button type="button" className="c-btn" style={btn} onClick={() => setAsk('new_pin')}>New PIN</button>}
          <button type="button" className="c-soft" style={{ ...btn, background: 'var(--c-wash2)' }} onClick={() => setAsk(p.frozen_at ? 'unfreeze' : 'freeze')}>{p.frozen_at ? 'Unfreeze' : 'Freeze'}</button>
          <button type="button" className="c-soft" style={{ ...btn, background: 'var(--c-wash2)', color: 'var(--c-st-hot)', marginLeft: 'auto' }} onClick={() => setAsk('remove')}>Remove access</button>
        </div>
      )}
    </Shell>
  )
}

function AddWindow({ onClose, onDone, onPin }: { onClose: () => void; onDone: () => void; onPin: (name: string, pin: string) => void }) {
  const [name, setName] = useState('')
  const [initials, setInitials] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('runner')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const auto = name.trim().split(/\s+/).map(w => w[0] ?? '').join('').toUpperCase().slice(0, 3)

  async function add() {
    setBusy(true); setErr(null)
    const r = await api({ action: 'add', name, email, role, initials: initials || auto })
    setBusy(false)
    onDone()
    if (!r.ok) { setErr(String(r.json.error || 'That did not work.')); return }
    if (typeof r.json.pin === 'string') onPin(String(r.json.name || name), r.json.pin)
    else onClose()
  }

  const input: React.CSSProperties = { fontSize: 14.5, height: 44, width: '100%' }
  return (
    <Shell label="Add a person" onClose={onClose}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <span style={{ flex: 1, fontFamily: "'Archivo Black', sans-serif", fontSize: 19, color: 'var(--c-fg)' }}>Add a person</span>
        <button type="button" className="c-soft" aria-label="Close" onClick={onClose} style={closeBtn}>✕</button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 96px', gap: '12px 12px', marginBottom: 12 }}>
        <label><span style={fieldLabel}>Full name</span>
          <input className="c-input c-inset2" autoFocus value={name} onChange={e => setName(e.target.value)} autoComplete="off" style={input} /></label>
        <label><span style={fieldLabel}>Initials</span>
          <input className="c-input c-inset2" value={initials} onChange={e => setInitials(e.target.value.toUpperCase().slice(0, 3))} placeholder={auto} autoComplete="off" style={input} /></label>
      </div>
      <label style={{ display: 'block', marginBottom: 12 }}>
        <span style={{ ...fieldLabel, display: 'flex', alignItems: 'center', gap: 6 }}>Email <Hint tip="The email is only the key for the login. Runners are never emailed; nobody is sent anything when you add them." /></span>
        <input className="c-input c-inset2" type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="off" spellCheck={false} style={input} />
      </label>
      <label style={{ display: 'block', marginBottom: 16 }}>
        <span style={fieldLabel}>Role</span>
        <select className="c-input c-inset2" value={role} onChange={e => setRole(e.target.value as Role)} style={input}>
          {ROLES.map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </select>
      </label>
      {err && <div style={{ fontFamily: 'Inter', fontSize: 13.5, color: 'var(--c-st-hot)', marginBottom: 12, lineHeight: 1.45 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 10 }}>
        <button type="button" className="c-btn" style={btn} disabled={busy || name.trim().length < 2 || !email.trim()} onClick={add}>{busy ? 'Working…' : 'Add and get a PIN'}</button>
        <button type="button" className="c-soft" style={{ ...btn, background: 'var(--c-wash2)' }} disabled={busy} onClick={onClose}>Cancel</button>
      </div>
    </Shell>
  )
}

function PinWindow({ name, pin, onClose }: { name: string; pin: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try { await navigator.clipboard.writeText(pin); setCopied(true) } catch { setCopied(false) }
  }
  return (
    <Shell label={`PIN for ${name}`} onClose={onClose}>
      <div style={{ ...colHead, marginBottom: 8 }}>PIN for {name}</div>
      <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 46, letterSpacing: '0.18em', color: 'var(--c-fg)', padding: '14px 0 12px', textAlign: 'center', background: 'var(--c-wash)', borderRadius: 12 }}>{pin}</div>
      <div style={{ fontFamily: 'Inter', fontSize: 14, color: 'var(--c-fg-2)', lineHeight: 1.45, margin: '12px 0 16px' }}>
        Shown once. Write it down or hand it over now; it cannot be looked up later, only replaced.
      </div>
      <div style={{ display: 'flex', gap: 10 }}>
        <button type="button" className="c-btn" style={btn} onClick={onClose}>Done</button>
        <button type="button" className="c-soft" style={{ ...btn, background: 'var(--c-wash2)' }} onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
      </div>
    </Shell>
  )
}
