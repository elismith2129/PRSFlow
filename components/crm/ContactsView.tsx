'use client'
// CONTACTS — the nine ready-made lists, and the one fix-it list (Eli,
// 2026-12-28; mock docs/design-refs/campaigns-options.html, option B).
//
// The lists are lib/contacts.ts; this file only draws them. The page that
// mounts it (/texting) owns the reads and the realtime, and hands the built
// rows in.
//
// NO SENTENCES ON THE PAGE (Eli, same day: "i want to move away from
// everything built in the app having a little sentence that explains it. i
// like the '?' little button"). What a list means is in the "?" beside the
// page title, and on each card's hover title. Do not add a caption line here.
//
// FIXED GEOMETRY: the nine cards are one size, the number is the only thing
// that changes, and the table is the one region that scrolls.
//
// READS AT ARM'S LENGTH (Eli, 2026-12-28, on the first build: "the next page
// thing in bottom right is very small and tucked away. can we work on the text
// size of the list as well as scanning"). Rows are 44px with the name in full
// ink at 13.5px, every other row sits on a wash band so the eye can follow a
// line across, and the pager is a full-width foot: where you are on the left,
// two real buttons on the right. Do not shrink these back to the 11px the
// older CRM lists use.
//
// The ONLY write here is a client's email, saved from the missing-email list.
// A found address (on that client's own booking or inquiry) is offered in the
// box; it is never written until Save is pressed.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { dbResult } from '@/lib/db'
import { CONTACT_LISTS, Contact, ContactListKey, MissingClient, isEmail, ACTIVE_DAYS } from '@/lib/contacts'

const PAGE_SIZE = 50
const COLS = 'minmax(0,1.3fr) minmax(0,1.5fr) 74px 70px 118px 78px 112px'
const MCOLS = 'minmax(0,1.2fr) minmax(0,0.9fr) 118px minmax(0,1.7fr) 84px'

function fmtDay(day: string | null): string {
  if (!day) return '—'
  return new Date(day + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

const head: React.CSSProperties = {
  fontSize: 10, fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, letterSpacing: '0.1em',
  textTransform: 'uppercase', color: 'var(--c-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
}
const cell: React.CSSProperties = {
  fontSize: 13, fontFamily: 'Inter', color: 'var(--c-fg-2)', minWidth: 0,
  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
}
const mono: React.CSSProperties = { ...cell, fontFamily: "'DM Mono', monospace", fontSize: 12 }
const nameCell: React.CSSProperties = { ...cell, fontSize: 13.5, fontWeight: 600, color: 'var(--c-fg)' }
/** Every other row, so a line can be followed across a wide screen. */
const band = (i: number): string => (i % 2 === 1 ? 'var(--c-wash)' : 'transparent')
const chip = (bg: string): React.CSSProperties => ({
  display: 'inline-block', borderRadius: 5, padding: '3px 7px', background: bg, color: 'var(--c-chip-ink)',
  fontFamily: 'Inter', fontSize: 9.5, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase',
})
const quiet: React.CSSProperties = {
  fontFamily: 'Inter', fontSize: 9.5, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--c-fg-3)',
}

export function ContactsView({ contacts, missing, monthLabel, search, loading, onChanged, onEmail }: {
  contacts: Contact[]
  missing: MissingClient[]
  /** Last calendar month's name, for the nudge card's hover title. */
  monthLabel: string
  search: string
  loading: boolean
  /** Called after a client email is saved, so the page re-reads at once. */
  onChanged: () => void
  /** "Email this list": open the campaign builder with this list picked. */
  onEmail: (list: ContactListKey) => void
}) {
  const [list, setList] = useState<ContactListKey>('everyone')
  const [fixing, setFixing] = useState(false)
  const [page, setPage] = useState(1)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)

  // What each card's hover says. The same words are in the page's "?".
  const meaning: Record<ContactListKey, string> = {
    everyone: 'Every email the app has, one row per person',
    clients: 'Has a client account, or has booked',
    active: `A session in the last ${Math.round(ACTIVE_DAYS / 30)} months, or one coming up`,
    lapsed: `A client with no session in the last ${Math.round(ACTIVE_DAYS / 30)} months`,
    labels: 'Label accounts, with their A&Rs and admins',
    cod: 'COD client accounts',
    film: 'Asked about or booked a shoot or an event',
    never: 'Inquired, no session yet. Did Not Book is included',
    nudge: `Reached out in ${monthLabel}: first-timers, and anyone who did not book`,
  }

  // Sendable people per list. An unsubscribed person shows in the table but is
  // not in the number, because the number is who an email would reach.
  const counts = useMemo(() => {
    const out = {} as Record<ContactListKey, number>
    for (const l of CONTACT_LISTS) out[l.key] = 0
    for (const c of contacts) {
      if (c.unsubscribed) continue
      for (const l of CONTACT_LISTS) if (l.is(c)) out[l.key] += 1
    }
    return out
  }, [contacts])

  const current = CONTACT_LISTS.find(l => l.key === list) ?? CONTACT_LISTS[0]
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return contacts.filter(c => {
      if (!current.is(c)) return false
      if (!q) return true
      return `${c.name} ${c.company || ''} ${c.email}`.toLowerCase().includes(q)
    })
  }, [contacts, current, search])
  const fixRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return q ? missing.filter(m => `${m.name} ${m.phone || ''}`.toLowerCase().includes(q)) : missing
  }, [missing, search])

  const key = `${list}|${search}|${fixing}`
  const lastKey = useRef(key)
  useEffect(() => { if (lastKey.current !== key) { lastKey.current = key; setPage(1) } }, [key])
  // The fix-it list closes itself once it is empty.
  useEffect(() => { if (fixing && missing.length === 0) setFixing(false) }, [fixing, missing.length])

  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount)
  const pageRows = rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
  const unsub = rows.filter(c => c.unsubscribed).length

  async function saveEmail(m: MissingClient) {
    const v = (drafts[m.id] ?? m.suggestion ?? '').trim().toLowerCase()
    if (!isEmail(v) || busy) return
    setBusy(m.id)
    const { error } = await supabase.from('clients').update({ email: v }).eq('id', m.id)
    if (dbResult('Saving the client email', error)) {
      setDrafts(d => { const n = { ...d }; delete n[m.id]; return n })
      onChanged()
    }
    setBusy(null)
  }

  const recentCount = fixRows.filter(m => m.recent).length
  const pagerBtn = (disabled: boolean): React.CSSProperties => ({
    background: 'var(--c-wash2)', padding: '8px 18px', fontSize: 11,
    opacity: disabled ? 0.35 : 1, cursor: disabled ? 'default' : 'pointer',
  })
  const firstRow = rows.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1
  const lastRow = Math.min(safePage * PAGE_SIZE, rows.length)

  return (
    <div className="c-panel" style={{ display: 'flex', flexDirection: 'column', background: 'var(--c-bg)', borderRadius: 10, overflow: 'hidden', flex: 1, minHeight: 0 }}>
      {!fixing && (
        <div style={{ padding: '14px 16px 0', flexShrink: 0 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
            {CONTACT_LISTS.map(l => {
              const on = l.key === list
              return (
                <button
                  key={l.key} type="button" title={meaning[l.key]} onClick={() => setList(l.key)}
                  aria-pressed={on}
                  style={{
                    height: 58, borderRadius: 10, padding: '0 14px', cursor: 'pointer', textAlign: 'left',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, minWidth: 0,
                    background: on ? 'var(--c-wash2)' : 'var(--c-wash)', color: 'var(--c-fg)',
                  }}
                >
                  <span style={{ fontFamily: 'Inter', fontWeight: 700, fontSize: 12, opacity: on ? 1 : 0.72, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.label}</span>
                  <span style={{ fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, fontSize: 20, letterSpacing: '-0.02em', flexShrink: 0 }}>
                    {loading ? '·' : counts[l.key].toLocaleString()}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* One bar, one height, in both views. */}
      <div style={{ padding: '0 16px', height: 50, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 12 }}>
        {fixing ? (
          <>
            <span style={{ fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, fontSize: 20, letterSpacing: '-0.02em', color: 'var(--c-st-warm)' }}>{missing.length}</span>
            <span style={{ ...cell, flex: 1 }}>{missing.length === 1 ? 'client with no email' : 'clients with no email'}</span>
            <button type="button" className="c-soft" onClick={() => setFixing(false)} style={{ background: 'var(--c-wash2)' }}>Back to contacts</button>
          </>
        ) : (
          <>
            <span style={{ fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, fontSize: 15, color: 'var(--c-fg)' }}>{current.label}</span>
            <span style={{ ...mono, flex: 1 }}>
              {loading ? 'loading' : `${(rows.length - unsub).toLocaleString()} ${rows.length - unsub === 1 ? 'person' : 'people'}`}
              {!loading && unsub > 0 ? ` · ${unsub} left off` : ''}
            </span>
            {!loading && counts[list] > 0 && (
              <button type="button" className="c-btn" style={{ padding: '9px 16px', fontSize: 11 }} onClick={() => onEmail(list)}>Email this list</button>
            )}
            {missing.length > 0 && (
              <button type="button" className="c-soft" onClick={() => setFixing(true)} title="Client accounts with no email on file" style={{ background: 'var(--c-wash2)' }}>
                <span style={{ color: 'var(--c-st-warm)' }}>{missing.length}</span>&nbsp;{missing.length === 1 ? 'client with no email' : 'clients with no email'}
              </button>
            )}
          </>
        )}
      </div>

      {fixing ? (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: MCOLS, gap: 12, padding: '8px 16px', flexShrink: 0 }}>
            <span style={head}>Client</span><span style={head}>Phone</span><span style={head}>Last session</span><span style={head}>Email</span><span />
          </div>
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
            {fixRows.map((m, i) => {
              const v = drafts[m.id] ?? m.suggestion ?? ''
              const ok = isEmail(v)
              const first = i === 0 || fixRows[i - 1].recent !== m.recent
              return (
                <React.Fragment key={m.id}>
                  {first && (
                    <div style={{ ...quiet, color: m.recent ? 'var(--c-st-warm)' : 'var(--c-fg-3)', background: 'var(--c-wash)', padding: '0 16px', height: 26, display: 'flex', alignItems: 'center' }}>
                      {m.recent ? `Session in the last ${Math.round(ACTIVE_DAYS / 30)} months · ${recentCount}` : `Older · ${fixRows.length - recentCount}`}
                    </div>
                  )}
                  <div style={{ display: 'grid', gridTemplateColumns: MCOLS, gap: 12, padding: '0 16px', height: 48, alignItems: 'center', background: band(i) }}>
                    <span style={nameCell}>{m.name}</span>
                    <span style={mono}>{m.phone || '—'}</span>
                    <span style={mono}>{fmtDay(m.lastSession)}</span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <input
                        className="c-input c-inset2" type="email" value={v} placeholder="Email" autoComplete="off" spellCheck={false}
                        onChange={e => setDrafts(d => ({ ...d, [m.id]: e.target.value }))}
                        onKeyDown={e => { if (e.key === 'Enter') saveEmail(m) }}
                        style={{ height: 34, fontSize: 13, minWidth: 0 }}
                        aria-label={`Email for ${m.name}`}
                      />
                      {m.suggestion && drafts[m.id] === undefined && (
                        <span style={{ ...quiet, color: 'var(--c-st-booked)', flexShrink: 0 }}>from {m.suggestionFrom}</span>
                      )}
                    </span>
                    <button type="button" className={ok ? 'c-btn' : 'c-soft'} disabled={!ok || busy === m.id} onClick={() => saveEmail(m)}
                      style={{ padding: '7px 14px', fontSize: 11, opacity: ok ? 1 : 0.45, cursor: ok ? 'pointer' : 'default', ...(ok ? {} : { background: 'var(--c-wash2)' }) }}>
                      {busy === m.id ? '…' : 'Save'}
                    </button>
                  </div>
                </React.Fragment>
              )
            })}
            {fixRows.length === 0 && <div className="c-bempty">{search ? 'No client matches the search.' : 'Every client has an email.'}</div>}
          </div>
        </>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: COLS, gap: 12, padding: '8px 16px', flexShrink: 0 }}>
            <span style={head}>Name</span><span style={head}>Email</span><span style={head}>Who</span><span style={head}>Billing</span>
            <span style={head}>Last session</span><span style={head}>Sessions</span><span style={head}>Status</span>
          </div>
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
            {pageRows.map((c, i) => (
              <div key={c.email} style={{ display: 'grid', gridTemplateColumns: COLS, gap: 12, padding: '0 16px', height: 44, alignItems: 'center', opacity: c.unsubscribed ? 0.55 : 1, background: band(i) }}>
                <span style={nameCell}>
                  {c.allStar && <span style={{ color: 'var(--c-st-warm)' }}>★ </span>}
                  {c.name}
                  {c.company && <span style={{ color: 'var(--c-fg-3)', fontWeight: 500 }}> · {c.company}</span>}
                </span>
                <span style={mono}>{c.email}</span>
                <span><span style={chip(c.isClient ? 'var(--c-st-booked)' : 'var(--c-st-cold)')}>{c.isClient ? 'Client' : 'Lead'}</span></span>
                <span style={cell}>{c.billing || '—'}</span>
                <span style={mono}>{fmtDay(c.lastSession)}</span>
                <span style={mono}>{c.sessions || '—'}</span>
                <span style={{ ...quiet, color: c.blocked === 'bounced' || c.blocked === 'complained' ? 'var(--c-st-hot)' : 'var(--c-fg-3)' }}>
                  {c.blocked === 'bounced' ? 'Bounced' : c.blocked === 'complained' ? 'Marked spam' : c.unsubscribed ? 'Unsubscribed' : ''}
                </span>
              </div>
            ))}
            {!loading && rows.length === 0 && <div className="c-bempty">{search ? 'No one on this list matches the search.' : 'No one is on this list.'}</div>}
          </div>
          <div style={{ height: 56, flexShrink: 0, padding: '0 16px', display: 'flex', alignItems: 'center', gap: 10, background: 'var(--c-wash)' }}>
            <span style={{ ...cell, flex: 1, color: 'var(--c-fg)' }}>
              {rows.length === 0 ? '' : `${firstRow.toLocaleString()} to ${lastRow.toLocaleString()} of ${rows.length.toLocaleString()}`}
            </span>
            <button type="button" className="c-soft" style={pagerBtn(safePage <= 1)} disabled={safePage <= 1} onClick={() => setPage(safePage - 1)}>← Previous</button>
            <span style={{ ...mono, color: 'var(--c-fg)' }}>Page {safePage} of {pageCount}</span>
            <button type="button" className="c-soft" style={pagerBtn(safePage >= pageCount)} disabled={safePage >= pageCount} onClick={() => setPage(safePage + 1)}>Next →</button>
          </div>
        </>
      )}
    </div>
  )
}
