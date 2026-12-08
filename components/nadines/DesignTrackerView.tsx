'use client'
// ─────────────────────────────────────────────────────────────────────────────
// Nadine's design tracker — THE ONE SCREEN both sides see (Eli, 2026-12-07).
//
// Eli: "would be great to have an interactive shareable section of the app for
// her and I to inventory, and keep track of everything."
//
// This component draws the tracker and owns no data. Two wrappers feed it:
//   · components/nadines/DesignSection.tsx   office  (Supabase + RLS + realtime)
//   · app/design/[token]/page.tsx            designer (her link, /api/design)
// One view, two doors, so the two of them are always looking at the same
// numbers. `mode` only decides which controls are drawn; what each side is
// ALLOWED to do is enforced behind the door (RLS for the office, the route for
// the link), never here.
//
// It is the standard set of records for a design consultant who specifies while
// the client buys: an item schedule with a status per item, budget against
// committed spend, a time log against approved hours, and a change log.
//
// WHAT IS ON THE PAGE, AND WHY ONLY THIS (Eli, 2026-12-07, after three mocks):
// "main section here is the items that we can sign off on and then track, see
//  the budget. there can be a small section for her to log her hours not on the
//  main page. don't think we need a ton else. keep it simple. and the list
//  should have big tabs at the top for each room."
//   · three boxes: budget, hours, fee
//   · BIG ROOM TABS (All, then his eight rooms), each with what it adds up to
//   · the item table for that room. STATUS IS A DROPDOWN ON THE ROW (Eli,
//     same day: "status should be dropdown"): signing off is choosing
//     Approved, tracking is moving it along. Her side shows the word only.
//   · each item's LINKS open from the row ("need place for links for each
//     item"); up to six, one per line in the form
//   · Hours is its own small page, off the main one
//   · Activity, Agreement and Setup are three quiet words under the list
// HISTORY, so nobody rebuilds a rejected version: v1 had the boxes and table
// he liked, plus view tabs (Items / Hours / Log / Agreement / Setup) and a row
// of status filter pills, which he had removed. v2 grouped the list by stage
// ("dont like the different bins for each step"). v3 made every room a section
// with options and selections ("na dont like this. we were closer before").
// An item is six fields: item, room, qty, price each, link, note; the office
// also sets status and what was paid. Vendor, type, ETA and order number are
// still columns and are passed through a save untouched.
//
// The one list scrolls inside its own fixed-height box (house rule, 2026-10-05).
// Carved tokens only (--c-*), so it reads the same in both themes.
// ─────────────────────────────────────────────────────────────────────────────
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { useIsMobile } from '@/hooks/useIsMobile'
import { formatCurrency } from '@/lib/format'
import { getLocalToday } from '@/lib/time'
import { toast } from '@/components/ui/Toaster'
import {
  STATUS_LABEL, COMMITTED, CLOSED, DESIGN_AREAS, linksOf, linkName,
  itemCost, summarize, checkItemDraft, checkHoursDraft,
  type DesignData, type DesignItem, type DesignHour, type DesignStatus, type ItemDraft, type HoursDraft,
} from '@/lib/designTracker'

export type OfficeFields = { status: DesignStatus; actual_total: number | null; eta: string | null; order_ref: string | null }
export type TrackerActions = {
  /** id null = a new item. `office` is sent by the office side only. */
  saveItem: (id: string | null, draft: ItemDraft, office?: OfficeFields) => Promise<boolean>
  /** Office: take it off the list. Designer: withdraw a Proposed item. */
  removeItem: (item: DesignItem) => Promise<boolean>
  addHours: (draft: HoursDraft) => Promise<boolean>
  removeHours: (hour: DesignHour) => Promise<boolean>
  quickStatus?: (item: DesignItem, status: DesignStatus) => Promise<boolean>
  approveBlock?: (hours: number, note: string | null) => Promise<boolean>
}

type View = 'items' | 'hours' | 'log' | 'agreement' | 'setup'

/** What the office can set an item to from its form. */
const OFFERED: DesignStatus[] = ['proposed', 'approved', 'ordered', 'delivered', 'installed', 'declined', 'returned']
const ALL = 'All'

const money = (n: number) => formatCurrency(String(n))
const lbl: CSSProperties = { fontSize: 9.5, fontWeight: 800, letterSpacing: '.11em', textTransform: 'uppercase', opacity: 0.45 }
const clip: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }
const quiet: CSSProperties = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 600, color: 'var(--c-fg)', opacity: 0.6, textDecoration: 'underline', textUnderlineOffset: 3 }
const SUMMARY_H = 118
const shortDate = (d: string | null) => d
  ? new Date(d.slice(0, 10) + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  : ''
/** A timestamp's day in the reader's own time zone. shortDate() is for plain
 *  dates (work_date, eta); slicing a UTC timestamp shows tomorrow after 4pm Pacific. */
const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
const stamp = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

function StatusPill({ s }: { s: DesignStatus }) {
  // Colour is spent once: Installed is the only "done". Everything else is a
  // word on a quiet fill, so a list of fifty items is not a paint chart.
  const done = s === 'installed'
  return (
    <span className="c-pill" style={{
      background: done ? 'var(--c-st-booked)' : 'var(--c-wash2)',
      color: done ? undefined : 'var(--c-fg)',
      boxShadow: done ? undefined : 'none',
      opacity: CLOSED.includes(s) ? 0.5 : 1,
    }}>{STATUS_LABEL[s]}</span>
  )
}

export function DesignTrackerView({ mode, data, actions, setup, agreement }: {
  mode: 'office' | 'designer'
  data: DesignData
  actions: TrackerActions
  /** Office only: the Setup view (her name, the deal's numbers, the link). */
  setup?: ReactNode
  /** The signed agreement, to read and download (components/nadines/DesignAgreement). */
  agreement?: ReactNode
}) {
  const isMobile = useIsMobile()
  const office = mode === 'office'
  const [view, setView] = useState<View>('items')
  const [room, setRoom] = useState(ALL)
  const [editing, setEditing] = useState<DesignItem | 'new' | null>(null)

  const s = useMemo(() => summarize(data), [data])
  const { terms } = data
  const rooms = useMemo(
    () => Array.from(new Set([...DESIGN_AREAS, ...data.items.map(i => i.area)])),
    [data.items],
  )
  /** What a room adds up to: approved and beyond. Proposed is not money yet. */
  const roomTotal = (name: string) => data.items
    .filter(i => (name === ALL || i.area === name) && COMMITTED.includes(i.status))
    .reduce((t, i) => t + itemCost(i), 0)
  const waiting = (name: string) => data.items.filter(i => (name === ALL || i.area === name) && i.status === 'proposed').length
  // Live items first, in the order they were added; declined and returned sink
  // to the bottom, dimmed, so the room's history stays in the room.
  const shown = data.items.filter(i => room === ALL || i.area === room)
    .sort((x, y) => Number(CLOSED.includes(x.status)) - Number(CLOSED.includes(y.status)) || x.item_no - y.item_no)

  const over = s.committed > terms.budget_high
  const pct = (n: number) => `${Math.min(100, Math.max(0, (n / (terms.budget_high || 1)) * 100))}%`
  const hoursPct = `${Math.min(100, (s.hoursUsed / (s.hoursAllowed || 1)) * 100)}%`
  const box: CSSProperties = { height: SUMMARY_H, boxSizing: 'border-box', padding: '12px 14px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minWidth: 0 }
  const big: CSSProperties = { fontSize: 20, fontWeight: 800, letterSpacing: '-.01em', lineHeight: 1.1 }
  const track: CSSProperties = { position: 'relative', height: 6, borderRadius: 99, background: 'var(--c-wash2)', overflow: 'hidden' }
  const listH = isMobile ? '58dvh' : 'clamp(280px, calc(100dvh - 400px), 640px)'
  const showRoom = room === ALL
  const cols = [
    '40px', 'minmax(0, 2.2fr)', ...(showRoom ? ['minmax(0, .8fr)'] : []), 'minmax(0, 1fr)', '44px', '100px', '100px', office ? '132px' : '108px',
  ].join(' ')

  const more: { key: View; label: string }[] = [
    { key: 'log', label: 'Activity' },
    ...(agreement ? [{ key: 'agreement' as View, label: 'Agreement' }] : []),
    ...(office && setup ? [{ key: 'setup' as View, label: 'Setup' }] : []),
  ]

  return (
    <div style={{ maxWidth: 1120 }}>
      {/* On a phone the three boxes sit in one row you swipe, so the list is
          still on the first screen. Same boxes, same height, either way. */}
      <div style={isMobile
        ? { display: 'grid', gridAutoFlow: 'column', gridAutoColumns: '82%', gap: 10, overflowX: 'auto', marginBottom: 14, paddingBottom: 4 }
        : { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12, marginBottom: 14 }}>
        <div className="c-panel" style={box}>
          <div style={lbl}>Furnishings budget</div>
          <div style={{ ...big, color: over ? 'var(--c-st-hot)' : undefined, ...clip }}>
            {money(s.committed)} <span style={{ fontSize: 12, fontWeight: 600, opacity: 0.55 }}>approved</span>
          </div>
          <div style={track}>
            <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: pct(s.committed + s.proposed), background: 'var(--c-fg-3)' }} />
            <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: pct(s.committed), background: over ? 'var(--c-st-hot)' : 'var(--c-fg)' }} />
          </div>
          <div style={{ fontSize: 11.5, opacity: 0.6, ...clip }}>
            of {money(terms.budget_low)} to {money(terms.budget_high)} · {money(s.proposed)} more proposed
          </div>
        </div>
        <div className="c-panel" style={box}>
          <div style={lbl}>Design hours</div>
          <div style={{ ...big, color: s.overApproved ? 'var(--c-st-hot)' : undefined, ...clip }}>
            {s.hoursUsed} <span style={{ fontSize: 12, fontWeight: 600, opacity: 0.55 }}>of {s.hoursAllowed} approved</span>
          </div>
          <div style={track}>
            <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: hoursPct, background: s.overApproved ? 'var(--c-st-hot)' : 'var(--c-fg)' }} />
          </div>
          <div style={{ fontSize: 11.5, opacity: 0.6, ...clip }}>
            {terms.included_hours} in the flat fee
            {s.hoursAllowed > terms.included_hours ? ` + ${s.hoursAllowed - terms.included_hours} approved at ${money(terms.hourly_rate)}/h` : ''}
            {' · '}{Math.max(0, s.hoursLeft)} left
          </div>
        </div>
        <div className="c-panel" style={box}>
          <div style={lbl}>Design fee to date</div>
          <div style={{ ...big, ...clip }}>{money(s.feeToDate)}</div>
          <div style={{ fontSize: 11.5, opacity: 0.6, ...clip }}>
            {money(terms.flat_fee)} flat{s.extraHours ? ` + ${s.extraHours} h × ${money(terms.hourly_rate)} = ${money(s.extraFee)}` : ', no extra hours yet'}
          </div>
          <div style={{ fontSize: 11.5, opacity: 0.6, ...clip }}>
            {s.counts.proposed} waiting on a decision · {s.counts.ordered} on order · {s.counts.installed} installed
          </div>
        </div>
      </div>

      {view === 'items' ? (
        <>
          {/* THE ROOMS. Big words; the underlined one is the room you are in.
              Under each: what that room adds up to so far. */}
          <div style={{ display: 'flex', gap: isMobile ? 20 : 22, overflowX: 'auto', marginBottom: 12, paddingBottom: 2 }}>
            {[ALL, ...rooms].map(r => {
              const on = room === r
              const n = waiting(r)
              return (
                <button key={r} onClick={() => setRoom(r)} style={{
                  background: 'none', border: 'none', padding: '2px 0 6px', cursor: 'pointer', fontFamily: 'inherit', color: 'var(--c-fg)',
                  textAlign: 'left', flexShrink: 0, opacity: on ? 1 : 0.5, borderBottom: on ? '3px solid var(--c-fg)' : '3px solid transparent',
                }}>
                  <span style={{ display: 'block', fontSize: 17, fontWeight: 800, letterSpacing: '-.01em', lineHeight: 1.2, whiteSpace: 'nowrap' }}>
                    {r}{office && n > 0 ? <span className="c-count" style={{ verticalAlign: 3 }}>{n}</span> : null}
                  </span>
                  <span className="c-mono" style={{ display: 'block', fontSize: 11.5, opacity: 0.7 }}>{money(roomTotal(r))}</span>
                </button>
              )
            })}
          </div>

          <div className="c-panel" style={{ height: listH, boxSizing: 'border-box', padding: 8, display: 'flex', flexDirection: 'column' }}>
            {!isMobile && (
              <div style={{ display: 'grid', gridTemplateColumns: cols, gap: 10, padding: '4px 10px 8px', ...lbl }}>
                <span>#</span><span>Item</span>{showRoom && <span>Room</span>}<span>Links</span><span style={{ textAlign: 'right' }}>Qty</span>
                <span style={{ textAlign: 'right' }}>Estimate</span><span style={{ textAlign: 'right' }}>Paid</span><span>Status</span>
              </div>
            )}
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
              {shown.length === 0 && (
                <div style={{ padding: 28, textAlign: 'center', opacity: 0.45, fontSize: 13 }}>
                  Nothing {showRoom ? 'on the list' : `for ${room}`} yet.
                </div>
              )}
              {shown.map((i, n) => {
                const est = i.unit_cost === null ? '' : money(i.qty * i.unit_cost)
                const paid = i.actual_total === null ? '' : money(i.actual_total)
                const quick = office && actions.quickStatus
                const rowBase: CSSProperties = { cursor: 'pointer', borderRadius: 8, background: n % 2 ? 'var(--c-wash)' : 'transparent', opacity: CLOSED.includes(i.status) ? 0.5 : 1 }
                const sign = quick ? (
                  // Proposed items stand out (a filled box) because they are the ones waiting on him.
                  <select className={`c-input${i.status === 'proposed' ? ' c-on' : ' c-inset2'}`} value={i.status} aria-label={`Status of ${i.name}`}
                    onClick={e => e.stopPropagation()} onChange={e => actions.quickStatus!(i, e.target.value as DesignStatus)}
                    style={{ width: 124, height: 28, lineHeight: '26px', fontSize: 12, fontWeight: 700, background: i.status === 'proposed' ? 'var(--c-wash2)' : undefined }}>
                    {OFFERED.map(st => <option key={st} value={st}>{STATUS_LABEL[st]}</option>)}
                  </select>
                ) : <StatusPill s={i.status} />
                const links = linksOf(i.link)
                const linkEls = links.map((u, k) => (
                  <a key={k} href={u} target="_blank" rel="noopener noreferrer" title={u} onClick={e => e.stopPropagation()}
                    style={{ color: 'var(--c-fg)', textDecoration: 'underline', textUnderlineOffset: 3, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>
                    {links.length === 1 ? linkName(u) : k + 1}
                  </a>
                ))
                if (isMobile) return (
                  <div key={i.id} onClick={() => setEditing(i)} style={{ ...rowBase, padding: '9px 10px' }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                      <span style={{ flex: 1, fontWeight: 700, fontSize: 13.5, ...clip }}>{i.name}</span>
                      <span className="c-mono" style={{ flexShrink: 0 }}>{paid || est || 'no price'}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                      <span style={{ flex: 1, fontSize: 11.5, opacity: 0.7, display: 'flex', gap: 8, alignItems: 'baseline', minWidth: 0 }}>
                        <span style={clip}>{showRoom ? `${i.area} · ` : ''}qty {i.qty}{paid ? ' · paid' : ''}</span>{linkEls}
                      </span>
                      {sign}
                    </div>
                  </div>
                )
                return (
                  <div key={i.id} onClick={() => setEditing(i)} style={{ ...rowBase, display: 'grid', gridTemplateColumns: cols, gap: 10, alignItems: 'center', padding: '0 10px', height: 44, boxSizing: 'border-box' }}>
                    <span className="c-mono" style={{ opacity: 0.45 }}>{i.item_no}</span>
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: 'block', fontWeight: 700, fontSize: 13, lineHeight: 1.25, ...clip }}>{i.name}</span>
                      {i.note && <span style={{ display: 'block', fontSize: 11, opacity: 0.55, lineHeight: 1.25, ...clip }}>{i.note}</span>}
                    </span>
                    {showRoom && <span style={{ fontSize: 12, opacity: 0.75, ...clip }}>{i.area}</span>}
                    <span style={{ display: 'flex', gap: 8, minWidth: 0, overflow: 'hidden' }}>{linkEls.length ? linkEls : <span style={{ opacity: 0.3 }}>—</span>}</span>
                    <span className="c-mono" style={{ textAlign: 'right' }}>{i.qty}</span>
                    <span className="c-mono" style={{ textAlign: 'right', opacity: paid ? 0.45 : 1 }}>{est || '—'}</span>
                    <span className="c-mono" style={{ textAlign: 'right' }}>{paid || '—'}</span>
                    <span style={{ display: 'flex', minWidth: 0 }}>{sign}</span>
                  </div>
                )
              })}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12, flexWrap: 'wrap' }}>
            <button className="c-btn c-control c-raised-primary" onClick={() => setEditing('new')}>Add item{showRoom ? '' : ` to ${room}`}</button>
            <button className="c-soft c-control c-raised" onClick={() => setView('hours')}>Hours</button>
            <span style={{ flex: 1 }} />
            {more.map(m => <button key={m.key} style={{ ...quiet, marginLeft: 10 }} onClick={() => setView(m.key)}>{m.label}</button>)}
          </div>
        </>
      ) : (
        <>
          <div style={{ marginBottom: 10 }}><button style={quiet} onClick={() => setView('items')}>← Back to the items</button></div>
          {view === 'hours' && <HoursView mode={mode} data={data} actions={actions} listH={listH} isMobile={isMobile} />}
          {view === 'log' && (
            <div className="c-panel" style={{ height: listH, boxSizing: 'border-box', padding: 8, overflowY: 'auto' }}>
              {data.log.length === 0 && <div style={{ padding: 24, textAlign: 'center', opacity: 0.45, fontSize: 13 }}>Nothing has happened yet.</div>}
              {data.log.map((l, n) => (
                <div key={l.id} style={{ display: 'flex', gap: 12, padding: '7px 10px', borderRadius: 8, background: n % 2 ? 'var(--c-wash)' : 'transparent', alignItems: 'baseline' }}>
                  <span className="c-mono" style={{ opacity: 0.5, flexShrink: 0, width: isMobile ? 96 : 130 }}>{stamp(l.created_at)}</span>
                  <span style={{ fontSize: 13, flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{l.action}</span>
                  <span style={{ fontSize: 12, opacity: 0.55, flexShrink: 0 }}>{l.by_name}</span>
                </div>
              ))}
            </div>
          )}
          {view === 'agreement' && agreement}
          {view === 'setup' && setup}
        </>
      )}

      {editing && (
        <ItemEditor mode={mode} item={editing === 'new' ? null : editing} room={editing !== 'new' ? editing.area : room === ALL ? rooms[0] : room} areas={rooms} actions={actions} onClose={() => setEditing(null)} />
      )}
    </div>
  )
}

// ── Hours ───────────────────────────────────────────────────────────────────
function HoursView({ mode, data, actions, listH, isMobile }: {
  mode: 'office' | 'designer'; data: DesignData; actions: TrackerActions; listH: string; isMobile: boolean
}) {
  const office = mode === 'office'
  const s = summarize(data)
  const [date, setDate] = useState(getLocalToday())
  const [hours, setHours] = useState('')
  const [what, setWhat] = useState('')
  const [busy, setBusy] = useState(false)
  const [blockNote, setBlockNote] = useState('')

  const add = async () => {
    const c = checkHoursDraft({ work_date: date, hours, description: what })
    if (!c.ok) { toast(c.error, 'error'); return }
    setBusy(true)
    const ok = await actions.addHours(c.value)
    setBusy(false)
    if (ok) { setHours(''); setWhat('') }
  }
  const approve = async () => {
    if (!actions.approveBlock) return
    setBusy(true)
    const ok = await actions.approveBlock(data.terms.block_hours, blockNote.trim() || null)
    setBusy(false)
    if (ok) setBlockNote('')
  }
  const canRemove = (h: DesignHour) =>
    office || (h.from_link && Date.now() - new Date(h.created_at).getTime() < 24 * 60 * 60 * 1000)

  return (
    <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : 'minmax(0, 1.7fr) minmax(0, 1fr)', gap: 12 }}>
      <div className="c-panel" style={{ height: listH, boxSizing: 'border-box', padding: 10, display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
          <input className="c-input c-inset2" type="date" value={date} max={getLocalToday()} onChange={e => setDate(e.target.value)} style={{ width: 150 }} />
          <input className="c-input c-inset2 c-mono" inputMode="decimal" placeholder="Hours" value={hours}
            onChange={e => setHours(e.target.value.replace(/[^0-9.]/g, ''))} style={{ width: 80, textAlign: 'center' }} />
          <input className="c-input c-inset2" placeholder="What the time was spent on" value={what} maxLength={500}
            onChange={e => setWhat(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add() }} style={{ flex: 1, minWidth: 160 }} />
          <button className="c-btn c-control c-raised-primary" disabled={busy} onClick={add}>Log hours</button>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
          {data.hours.length === 0 && <div style={{ padding: 24, textAlign: 'center', opacity: 0.45, fontSize: 13 }}>No hours logged yet.</div>}
          {data.hours.map((h, n) => (
            <div key={h.id} style={{ display: 'flex', gap: 10, alignItems: 'baseline', padding: '7px 10px', borderRadius: 8, background: n % 2 ? 'var(--c-wash)' : 'transparent' }}>
              <span className="c-mono" style={{ opacity: 0.55, width: 52, flexShrink: 0 }}>{shortDate(h.work_date)}</span>
              <span className="c-mono" style={{ width: 58, flexShrink: 0, textAlign: 'right', whiteSpace: 'nowrap' }}>{h.hours} h</span>
              <span style={{ flex: 1, fontSize: 13, minWidth: 0, overflowWrap: 'anywhere' }}>{h.description}</span>
              {canRemove(h) && <button className="c-lz-action" style={{ border: 'none' }} onClick={() => actions.removeHours(h)}>Remove</button>}
            </div>
          ))}
        </div>
      </div>
      <div className="c-panel" style={{ height: listH, boxSizing: 'border-box', padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={lbl}>Approved hours</div>
        <div style={{ fontSize: 13, lineHeight: 1.5 }}>
          The flat fee covers the first <b>{data.terms.included_hours}</b> hours. After that, time is billed at{' '}
          <b>{money(data.terms.hourly_rate)}</b> an hour, in blocks of {data.terms.block_hours} that Eli approves first.
          The log will not take time past what is approved.
        </div>
        <div style={{ fontSize: 13, color: s.overApproved ? 'var(--c-st-hot)' : undefined }}>
          <b>{s.hoursUsed}</b> used · <b>{s.hoursAllowed}</b> approved · <b>{Math.max(0, s.hoursLeft)}</b> left
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
          {data.blocks.length === 0 && <div style={{ opacity: 0.45, fontSize: 12.5 }}>No extra blocks approved.</div>}
          {data.blocks.map(b => (
            <div key={b.id} style={{ fontSize: 12.5, padding: '5px 0', overflowWrap: 'anywhere' }}>
              <span className="c-mono">+{b.hours} h</span> · {dayOf(b.approved_at)} · {b.approved_by}{b.note ? ` · ${b.note}` : ''}
            </div>
          ))}
        </div>
        {office && actions.approveBlock ? (
          <>
            <input className="c-input c-inset2" placeholder="What the block is for (optional)" value={blockNote} maxLength={200} onChange={e => setBlockNote(e.target.value)} />
            <button className="c-btn c-control c-raised-primary" disabled={busy} onClick={approve}>
              Approve {data.terms.block_hours} more hours ({money(data.terms.block_hours * data.terms.hourly_rate)})
            </button>
          </>
        ) : (
          s.hoursLeft <= 5 && <div style={{ fontSize: 12.5, opacity: 0.7 }}>{Math.max(0, s.hoursLeft)} approved hours left. Ask Eli to approve the next block before going past it.</div>
        )}
      </div>
    </div>
  )
}

// ── One item: six fields ────────────────────────────────────────────────────
function ItemEditor({ mode, item, room, areas, actions, onClose }: {
  mode: 'office' | 'designer'; item: DesignItem | null; room: string; areas: string[]
  actions: TrackerActions; onClose: () => void
}) {
  const office = mode === 'office'
  // The designer's side: once Eli has approved an item, what he approved is
  // what gets bought. Only the note stays open to her.
  const locked = !office && !!item && item.status !== 'proposed'
  const [f, setF] = useState({
    name: item?.name ?? '', area: item?.area ?? room, link: item?.link ?? '', qty: String(item?.qty ?? 1),
    unit_cost: item?.unit_cost === null || item?.unit_cost === undefined ? '' : String(item.unit_cost),
    note: item?.note ?? '',
    // A new item is Proposed, whoever adds it. Approving is its own act.
    status: (item?.status ?? 'proposed') as DesignStatus,
    actual_total: item?.actual_total === null || item?.actual_total === undefined ? '' : String(item.actual_total),
  })
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(p => ({ ...p, [k]: e.target.value }))
  const numeric = (k: 'qty' | 'unit_cost' | 'actual_total') => (e: { target: { value: string } }) =>
    setF(p => ({ ...p, [k]: e.target.value.replace(/[^0-9.]/g, '') }))

  const save = async () => {
    // Vendor and type are not on this form any more; whatever the row already
    // holds is sent back unchanged so a save never blanks them.
    const c = checkItemDraft({ ...f, vendor: item?.vendor ?? null, category: item?.category ?? null })
    if (!c.ok) { toast(c.error, 'error'); return }
    const paid = f.actual_total === '' ? null : parseFloat(f.actual_total)
    if (paid !== null && !(paid >= 0)) { toast('The amount paid does not look right.', 'error'); return }
    setBusy(true)
    const ok = await actions.saveItem(item?.id ?? null, c.value, office
      ? { status: f.status, actual_total: paid, eta: item?.eta ?? null, order_ref: item?.order_ref ?? null }
      : undefined)
    setBusy(false)
    if (ok) onClose()
  }
  const remove = async () => {
    if (!item) return
    setBusy(true)
    const ok = await actions.removeItem(item)
    setBusy(false)
    if (ok) onClose()
  }

  const field = (label: string, node: ReactNode, span = 1) => (
    <label style={{ gridColumn: `span ${span}`, minWidth: 0 }}>
      <div style={{ ...lbl, marginBottom: 4 }}>{label}</div>
      {node}
    </label>
  )
  const est = f.unit_cost === '' ? null : (parseFloat(f.qty) || 0) * (parseFloat(f.unit_cost) || 0)
  const statuses = item && !OFFERED.includes(item.status) ? [...OFFERED, item.status] : OFFERED

  return (
    <div className="c-modal-backdrop" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="c-modal" style={{ maxWidth: 480, maxHeight: '90dvh', overflowY: 'auto', color: 'var(--c-fg)' }}>
        <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 14, ...clip }}>{item ? `#${item.item_no} ${item.name}` : 'Add item'}</div>
        {locked && (
          <div style={{ fontSize: 12.5, opacity: 0.7, marginBottom: 12 }}>
            This item is {STATUS_LABEL[item!.status].toLowerCase()}, so its details are locked. You can still leave a note. To change it, ask Eli to move it back to Proposed.
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10 }}>
          {field('Item', <input className="c-input c-inset2" value={f.name} onChange={set('name')} disabled={locked} maxLength={200} autoFocus={!item} />, 4)}
          {field('Room', (
            <select className="c-input c-inset2" value={f.area} onChange={set('area')} disabled={locked}>
              {areas.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          ), 2)}
          {field('Qty', <input className="c-input c-inset2 c-mono" inputMode="decimal" value={f.qty} onChange={numeric('qty')} disabled={locked} />)}
          {field('Price each', <input className="c-input c-inset2 c-mono" inputMode="decimal" placeholder="0.00" value={f.unit_cost} onChange={numeric('unit_cost')} disabled={locked} />)}
          {field('Links (one per line)', (
            <textarea className="c-input c-inset2" placeholder={'https://\nhttps://'} value={f.link} onChange={set('link')} disabled={locked} rows={2}
              style={{ height: 58, padding: '7px 10px', resize: 'none', lineHeight: 1.45, whiteSpace: 'pre', overflowX: 'auto' }} />
          ), 4)}
          {field('Note (vendor, size, finish, where it goes)', (
            <textarea className="c-input c-inset2" value={f.note} onChange={set('note')} maxLength={2000} rows={3}
              style={{ height: 76, padding: '8px 10px', resize: 'none', lineHeight: 1.45 }} />
          ), 4)}
          {office && (
            <>
              {field('Status', (
                <select className="c-input c-inset2" value={f.status} onChange={set('status')}>
                  {statuses.map(st => <option key={st} value={st}>{STATUS_LABEL[st]}</option>)}
                </select>
              ), 2)}
              {field('Paid, all in', <input className="c-input c-inset2 c-mono" inputMode="decimal" placeholder="once bought" value={f.actual_total} onChange={numeric('actual_total')} />, 2)}
            </>
          )}
        </div>
        <div style={{ fontSize: 12, opacity: 0.6, marginTop: 10, minHeight: 18 }}>
          {est !== null ? `Estimate ${money(est)}` : 'No price yet'}
          {item ? ` · ${STATUS_LABEL[item.status]}` : ''}
          {item?.status_by && COMMITTED.includes(item.status) ? ` by ${item.status_by}${item.status_at ? ` ${dayOf(item.status_at)}` : ''}` : ''}
          {linksOf(item?.link).map((u, k) => (
            <span key={k}> · <a href={u} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--c-fg)', textDecoration: 'underline' }}>{linkName(u)}</a></span>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 14, alignItems: 'center' }}>
          {item && (office || item.status === 'proposed') && (
            <button className="c-lz-action" style={{ border: 'none' }} disabled={busy} onClick={remove}>{office ? 'Remove' : 'Withdraw'}</button>
          )}
          <div style={{ flex: 1 }} />
          <button className="c-soft c-control c-raised" onClick={onClose}>Cancel</button>
          <button className="c-btn c-control c-raised-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </div>
  )
}
