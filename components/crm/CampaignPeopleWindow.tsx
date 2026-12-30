'use client'
// THE PEOPLE ON A CAMPAIGN — the window behind "See and edit the N people" on
// New campaign (v1.67.0, Eli 2026-12-30; mock
// docs/design-refs/campaign-people-options.html, option A, "A please").
//
// "id like to have a window pop up to scroll through and check emails as well
// as add them, with option to add to segment or just this one time."
//
// ONE SEARCH BOX. Empty, the window lists everyone this send goes to. Typed in,
// it lists matches on the send, then people in Contacts who are not on it, then
// (when what was typed is a whole address nobody has) the offer to add it new.
//
// TWO KINDS OF ADD, asked every time:
//   · THIS SEND ONLY changes nothing but this campaign (its added / taken-off
//     lists, held by CampaignsView).
//   · FOR GOOD writes a row to contact_list_adds, and lib/contacts.ts then
//     counts the person on that list from now on, the monthly nudge included
//     (Eli: "itll just stay on any segment, dec is no diff"). With two or more
//     lists picked it asks which one. With none picked there is no list to add
//     to, so only this send is offered.
// A NEW ADDRESS is always saved (list_key 'contact' when it is for this send
// only): the app has to know an address before it can be mailed, and the
// server builds the same list from the same table.
//
// TAKE OFF is for this send only, except for someone who is on the list ONLY
// because they were added for good: then it also offers to undo that.
//
// An unsubscribed, bounced or spam-marked address shows greyed and cannot be
// added. Nothing here can override that.
//
// Fixed size; the list scrolls inside. No explaining sentences (house rule).
import React, { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '@/lib/supabase'
import { dbResult } from '@/lib/db'
import { CONTACT_LISTS, Contact, ContactListKey, isEmail } from '@/lib/contacts'

const SHOWN = 400

const tagBase: React.CSSProperties = {
  fontFamily: 'Inter', fontSize: 9.5, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase',
  borderRadius: 5, padding: '3px 7px', whiteSpace: 'nowrap', background: 'var(--c-wash2)', color: 'var(--c-fg-2)',
}
const secHead: React.CSSProperties = {
  fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, fontSize: 10.5, letterSpacing: '0.12em', textTransform: 'uppercase',
  color: 'var(--c-fg-3)', padding: '10px 18px 6px', position: 'sticky', top: 0, background: 'var(--c-bg)', zIndex: 1,
}
const small: React.CSSProperties = { padding: '7px 13px', fontSize: 10.5 }

type Ask =
  | { kind: 'add'; email: string; name: string; isNew: boolean }
  | { kind: 'off'; email: string; name: string; keys: ContactListKey[] }

export function CampaignPeopleWindow({ title, contacts, sending, lists, added, removed, setAdded, setRemoved, addedBy, onSaved, onClose }: {
  title: string
  contacts: Contact[]
  /** Who the send goes to right now (audienceOf's people). */
  sending: Contact[]
  lists: ContactListKey[]
  added: string[]
  removed: string[]
  setAdded: (fn: (a: string[]) => string[]) => void
  setRemoved: (fn: (r: string[]) => string[]) => void
  addedBy: string
  /** A row was written or deleted: re-read contact_list_adds now, not on the next realtime tick. */
  onSaved: () => void
  onClose: () => void
}) {
  const [q, setQ] = useState('')
  const [ask, setAsk] = useState<Ask | null>(null)
  const [newName, setNewName] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const chosen = useMemo(() => CONTACT_LISTS.filter(l => lists.includes(l.key)), [lists])
  const onSend = useMemo(() => new Set(sending.map(c => c.email)), [sending])
  const term = q.trim().toLowerCase()
  const hit = (c: Contact) => `${c.name} ${c.company || ''} ${c.email}`.toLowerCase().includes(term)

  const onRows = useMemo(() => {
    const rows = term ? sending.filter(hit) : sending
    return [...rows].sort((a, b) => a.name.localeCompare(b.name))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sending, term])
  const offRows = useMemo(() => {
    if (term.length < 2) return []
    return contacts.filter(c => !onSend.has(c.email) && hit(c)).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 40)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contacts, onSend, term])
  // A whole address nobody in Contacts has: offer it as new.
  const newAddress = isEmail(term) && !contacts.some(c => c.email === term) ? term : null

  /** Why this person is on the send, in a word or two. */
  const reason = (c: Contact): { text: string; byHand: boolean; forGoodOnly: ContactListKey[] } => {
    const by = chosen.filter(l => l.is(c))
    if (by.length === 0) return { text: 'Added · this send', byHand: true, forGoodOnly: [] }
    const ruled = by.find(l => l.rule(c))
    if (ruled) return { text: ruled.label, byHand: false, forGoodOnly: [] }
    return { text: 'Added for good', byHand: true, forGoodOnly: by.map(l => l.key) }
  }

  const addThisSend = (email: string) => {
    if (removed.includes(email)) setRemoved(r => r.filter(e => e !== email))
    else if (!added.includes(email)) setAdded(a => [...a, email])
  }
  const offThisSend = (email: string) => {
    if (added.includes(email)) setAdded(a => a.filter(e => e !== email))
    else if (!removed.includes(email)) setRemoved(r => [...r, email])
  }

  /** Save a hand-added row. ON CONFLICT DO NOTHING: adding twice is not an error. */
  async function saveRow(email: string, name: string, key: ContactListKey | 'contact'): Promise<boolean> {
    const { error } = await supabase.from('contact_list_adds').upsert(
      { email, name: name.trim() || null, list_key: key, added_by: addedBy },
      { onConflict: 'email,list_key', ignoreDuplicates: true },
    )
    return dbResult('Adding the person', error)
  }

  async function confirmAdd(a: Extract<Ask, { kind: 'add' }>, key: ContactListKey | null) {
    if (busy) return
    setBusy(true)
    const name = a.isNew ? newName : a.name
    if (key) {
      // For good. The row alone puts them on the list; clear a take-off so it shows.
      if (await saveRow(a.email, name, key)) { setRemoved(r => r.filter(e => e !== a.email)); onSaved(); done() }
    } else if (a.isNew) {
      // This send only, but the app must know the address first.
      if (await saveRow(a.email, name, 'contact')) { addThisSend(a.email); onSaved(); done() }
    } else {
      addThisSend(a.email); done()
    }
    setBusy(false)
  }

  async function offForGood(a: Extract<Ask, { kind: 'off' }>) {
    if (busy) return
    setBusy(true)
    const c = contacts.find(x => x.email === a.email)
    // Someone known only by hand keeps a plain contact row, or deleting their
    // last list row would drop the address from Contacts altogether.
    const kept = c?.handOnly ? await saveRow(a.email, a.name === a.email ? '' : a.name, 'contact') : true
    if (kept) {
      const { error } = await supabase.from('contact_list_adds').delete().eq('email', a.email).in('list_key', a.keys)
      if (dbResult('Taking the person off the list', error)) { onSaved(); done() }
    }
    setBusy(false)
  }

  const done = () => { setAsk(null); setNewName('') }

  const row = (c: Contact, i: number, on: boolean) => {
    const why = on ? reason(c) : null
    return (
      <div key={c.email} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.1fr) minmax(0,1.5fr) auto auto', gap: 12, alignItems: 'center', height: 48, padding: '0 18px', background: i % 2 === 1 ? 'var(--c-wash)' : 'transparent' }}>
        <span style={{ fontFamily: 'Inter', fontSize: 14, fontWeight: 600, color: c.unsubscribed ? 'var(--c-fg-3)' : 'var(--c-fg)', textDecoration: c.unsubscribed ? 'line-through' : undefined, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={c.name}>{c.name}</span>
        <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 12.5, color: c.unsubscribed ? 'var(--c-fg-3)' : 'var(--c-fg-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={c.email}>{c.email}</span>
        {on && why
          ? <span style={{ ...tagBase, ...(why.byHand ? { background: 'var(--c-st-cold)', color: 'var(--c-chip-ink)' } : {}) }}>{why.text}</span>
          : <span style={{ ...tagBase, background: 'none', boxShadow: 'inset 0 0 0 1px var(--c-wash2)', color: 'var(--c-fg-3)' }}>
              {c.blocked === 'bounced' ? 'Bounced' : c.blocked === 'complained' ? 'Marked spam' : c.unsubscribed ? 'Unsubscribed' : removed.includes(c.email) ? 'Taken off' : c.isClient ? 'Client' : 'Never booked'}
            </span>}
        {on && why ? (
          <button type="button" className="c-soft" style={{ ...small, background: 'var(--c-wash2)' }} disabled={busy}
            onClick={() => (why.forGoodOnly.length > 0 ? setAsk({ kind: 'off', email: c.email, name: c.name, keys: why.forGoodOnly }) : offThisSend(c.email))}>Take off</button>
        ) : c.unsubscribed ? <span style={{ width: 62 }} /> : (
          <button type="button" className="c-btn" style={small} disabled={busy}
            onClick={() => (removed.includes(c.email) || chosen.length === 0 ? addThisSend(c.email) : setAsk({ kind: 'add', email: c.email, name: c.name, isNew: false }))}>Add</button>
        )}
      </div>
    )
  }

  // On <body>, like the "?" tips: a fixed layer inside a scrolling box can be clipped.
  return createPortal(
    <div className="c-modal-backdrop" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="The people on this campaign" onClick={e => e.stopPropagation()}
        style={{ background: 'var(--c-bg)', borderRadius: 16, width: '100%', maxWidth: 740, height: 'min(640px, calc(100vh - 48px))', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 18px 50px rgba(0,0,0,.6), 0 0 0 1px var(--c-wash2)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 18px 12px', flexShrink: 0 }}>
          <span style={{ fontFamily: "'Archivo Black', sans-serif", fontSize: 17, color: 'var(--c-fg)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={title}>
            {title} <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 13, color: 'var(--c-fg-2)', marginLeft: 6 }}>{sending.length.toLocaleString()} {sending.length === 1 ? 'person' : 'people'}</span>
          </span>
          <button type="button" className="c-soft" aria-label="Close" onClick={onClose} style={{ width: 32, height: 32, borderRadius: 99, padding: 0, background: 'var(--c-wash2)', fontSize: 14 }}>✕</button>
        </div>
        <div style={{ padding: '0 18px 12px', flexShrink: 0 }}>
          <input className="c-input c-inset2" autoFocus value={q} onChange={e => { setQ(e.target.value); setAsk(null) }} placeholder="Search a name or email, or type a new address"
            aria-label="Search the people, or type a new address" autoComplete="off" spellCheck={false} style={{ fontSize: 14.5, height: 44, width: '100%' }} />
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
          <div style={secHead}>On this send · {onRows.length.toLocaleString()}</div>
          {onRows.slice(0, SHOWN).map((c, i) => row(c, i, true))}
          {onRows.length > SHOWN && <div style={{ ...secHead, position: 'static' }}>First {SHOWN} of {onRows.length.toLocaleString()} · search to narrow</div>}
          {onRows.length === 0 && <div className="c-bempty">{term ? 'Nobody on this send matches.' : 'Nobody yet.'}</div>}
          {term.length >= 2 && (
            <>
              <div style={secHead}>Not on this send · {offRows.length.toLocaleString()}{offRows.length === 40 ? '+' : ''}</div>
              {offRows.map((c, i) => row(c, i, false))}
              {newAddress && (
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.1fr) minmax(0,1.5fr) auto auto', gap: 12, alignItems: 'center', height: 48, padding: '0 18px' }}>
                  <span style={{ fontFamily: 'Inter', fontSize: 14, fontWeight: 600, color: 'var(--c-fg)' }}>New address</span>
                  <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 12.5, color: 'var(--c-fg-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{newAddress}</span>
                  <span style={{ ...tagBase, background: 'var(--c-st-booked)', color: 'var(--c-chip-ink)' }}>New</span>
                  <button type="button" className="c-btn" style={small} disabled={busy} onClick={() => { setNewName(''); setAsk({ kind: 'add', email: newAddress, name: '', isNew: true }) }}>Add</button>
                </div>
              )}
            </>
          )}
        </div>

        {ask && (
          <div style={{ margin: '10px 18px 0', background: 'var(--c-wash)', borderRadius: 12, padding: '12px 14px', flexShrink: 0 }}>
            <div style={{ fontFamily: 'Inter', fontSize: 14, fontWeight: 600, color: 'var(--c-fg)', marginBottom: 9, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {ask.kind === 'add' ? 'Add' : 'Take off'} {ask.kind === 'add' && ask.isNew ? 'a new address' : ask.name}
              <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 12.5, fontWeight: 500, color: 'var(--c-fg-2)', marginLeft: 8 }}>{ask.email}</span>
            </div>
            {ask.kind === 'add' && ask.isNew && (
              <input className="c-input c-inset2" value={newName} onChange={e => setNewName(e.target.value)} placeholder="Name (optional)" aria-label="Name for the new address"
                autoComplete="off" style={{ fontSize: 14, height: 40, width: '100%', marginBottom: 9 }} />
            )}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {ask.kind === 'add' ? (
                <>
                  <button type="button" className="c-btn" style={small} disabled={busy} onClick={() => confirmAdd(ask, null)}>This send only</button>
                  {chosen.map(l => (
                    <button key={l.key} type="button" className="c-soft" style={{ ...small, background: 'var(--c-wash2)' }} disabled={busy} onClick={() => confirmAdd(ask, l.key)}>On {l.label} for good</button>
                  ))}
                </>
              ) : (
                <>
                  <button type="button" className="c-btn" style={small} disabled={busy} onClick={() => { offThisSend(ask.email); done() }}>This send only</button>
                  <button type="button" className="c-soft" style={{ ...small, background: 'var(--c-wash2)' }} disabled={busy} onClick={() => offForGood(ask)}>
                    Off {ask.keys.length === 1 ? CONTACT_LISTS.find(l => l.key === ask.keys[0])?.label : 'those lists'} for good
                  </button>
                </>
              )}
              <span style={{ flex: 1 }} />
              <button type="button" className="c-soft" style={{ ...small, background: 'none' }} disabled={busy} onClick={done}>Cancel</button>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 18px', flexShrink: 0 }}>
          <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 12, color: 'var(--c-fg-2)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {sending.length.toLocaleString()} will be sent · {added.length.toLocaleString()} added · {removed.length.toLocaleString()} taken off
          </span>
          <button type="button" className="c-btn" style={{ padding: '10px 20px', fontSize: 11.5 }} onClick={onClose}>Done</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
