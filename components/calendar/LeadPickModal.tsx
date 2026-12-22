'use client'
// ─────────────────────────────────────────────────────────────────────────────
// LeadPickModal — "3 open leads for Marcus Hale. Which one?"
// (Eli, 2026-12-21; mock docs/design-refs/calendar-lead-notes-options.html)
//
// Shown by WorkOrderPopup when the client just picked on a calendar-started
// session has more than one open CRM lead (or one that is not clearly this
// booking — see lib/leadPull.ts isClearMatch). One tap. Eli: "we should have
// dates or a little more info in the picker since we get a lot of repeat
// clients. this should be a very small step."
//
// Each row: the date they asked for · room · length · rate, then type ·
// inquiry date · who took it · last contact, then one line of the notes. The
// lead asking for the day being booked is first and marked. The rows are ONE
// fixed height and the list scrolls inside the panel (boxes never resize).
// Rows are divs, not buttons: `.c-panel button` restyles every button inside
// a panel.
// ─────────────────────────────────────────────────────────────────────────────
import { type OpenLead, leadMatchesDates, leadSessionLabel, leadShortDate, sortLeadsForPick } from '@/lib/leadPull'
import { oneLine } from '@/lib/format'

const STATUS_INK: Record<string, string> = {
  hot: 'var(--c-st-hot)', warm: 'var(--c-st-warm)', cold: 'var(--c-st-cold)', uncontacted: 'var(--c-fg-2)',
}
const STATUS_WORD: Record<string, string> = { hot: 'Hot', warm: 'Warm', cold: 'Cold', uncontacted: 'New' }

function money(v: string | null | undefined): string {
  const s = (v || '').trim()
  if (!s) return ''
  const n = Number(s.replace(/[$,]/g, ''))
  if (Number.isFinite(n) && /^[$\d.,\s]+$/.test(s)) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
  return /^\$/.test(s) ? s : `$${s}`
}

function Chip({ status }: { status: string | null }) {
  const ink = status ? STATUS_INK[status] : undefined
  const filled = status === 'hot' || status === 'warm'
  return (
    <span style={{
      fontSize: 8.5, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase',
      borderRadius: 5, padding: '2px 6px', whiteSpace: 'nowrap', justifySelf: 'start', marginTop: 2,
      background: filled ? ink : 'transparent',
      color: filled ? 'var(--c-chip-ink)' : (ink || 'var(--c-fg-3)'),
      boxShadow: filled ? 'none' : 'inset 0 0 0 1px var(--c-wash2)',
    }}>{status ? (STATUS_WORD[status] || status) : 'None'}</span>
  )
}

const ROW_H = 76

export function LeadPickModal({ clientName, leads, sessionDates, sessionLabel, onPick, onNone }: {
  clientName: string
  leads: OpenLead[]
  /** The days on this session — a lead asking for one of them goes first. */
  sessionDates: string[]
  /** "Tue Dec 23 · Studio C" — what is being booked, top right. */
  sessionLabel: string
  onPick: (lead: OpenLead) => void
  /** "None of these": a new booking. Nothing is pulled; the save writes its own CRM line. */
  onNone: () => void
}) {
  const sorted = sortLeadsForPick(leads, sessionDates)
  const ell: React.CSSProperties = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }
  const row: React.CSSProperties = {
    display: 'grid', gridTemplateColumns: '50px 1fr', gap: 10, alignItems: 'start',
    padding: '9px 14px', borderTop: '1px solid var(--c-wash)', height: ROW_H, overflow: 'hidden', cursor: 'pointer',
  }
  const hover = {
    onMouseEnter: (e: React.MouseEvent<HTMLDivElement>) => { e.currentTarget.style.background = 'var(--c-wash)' },
    onMouseLeave: (e: React.MouseEvent<HTMLDivElement>) => { e.currentTarget.style.background = 'transparent' },
  }
  const key = (fn: () => void) => (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn() } }
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 10012, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      {/* No click-away: a stray tap on the backdrop must not answer "None of
          these" for them (that writes a second CRM line). They pick a row. */}
      <div className="c-panel" style={{ maxWidth: 560, width: '100%', padding: 0, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, padding: '13px 14px 10px', flexWrap: 'wrap' }}>
          <div style={{ fontSize: 13, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-fg)' }}>
            {leads.length === 1 ? 'An open lead' : `${leads.length} open leads`} for {clientName || 'this client'}. {leads.length === 1 ? 'Is this the session?' : 'Which one?'}
          </div>
          {sessionLabel && <div style={{ fontSize: 10.5, fontFamily: "'DM Mono', monospace", color: 'var(--c-fg-3)', whiteSpace: 'nowrap' }}>Booking {sessionLabel}</div>}
        </div>
        {/* Four rows show; more scroll inside. The panel never grows. */}
        <div style={{ maxHeight: ROW_H * 4, overflowY: 'auto' }}>
          {sorted.map(l => {
            const match = leadMatchesDates(l, sessionDates)
            const rate = l.rate_daily ? `${money(l.rate_daily)}/day` : l.quote ? `${money(l.quote)}/hr` : ''
            const line1 = [l.location, l.duration, rate].map(x => (x || '').trim()).filter(Boolean).join(' · ')
            const line2 = [
              l.booking || null,
              `inquiry ${leadShortDate(l.created_at)}`,
              l.created_by_name ? `taken by ${l.created_by_name}` : null,
              l.last_contact ? `last contact ${leadShortDate(l.last_contact)}` : 'no contact yet',
              l.artist_name ? `artist ${l.artist_name}` : null,
            ].filter(Boolean).join(' · ')
            const notes = oneLine(l.notes)
            return (
              <div key={l.id} role="button" tabIndex={0} style={row} {...hover} onClick={() => onPick(l)} onKeyDown={key(() => onPick(l))}>
                <Chip status={l.status} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontFamily: 'Inter', color: 'var(--c-fg)', ...ell }}>
                    <b style={{ fontWeight: 700 }}>{leadSessionLabel(l)}</b>{line1 ? ` · ${line1}` : ''}
                    {match && <span style={{ fontSize: 8.5, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--c-st-booked)', marginLeft: 8 }}>Matches this date</span>}
                  </div>
                  <div style={{ fontSize: 10, fontFamily: "'DM Mono', monospace", color: 'var(--c-fg-3)', marginTop: 1, ...ell }}>{line2}</div>
                  <div style={{ fontSize: 11.5, fontFamily: 'Inter', color: notes ? 'var(--c-fg-2)' : 'var(--c-fg-3)', fontStyle: notes ? 'normal' : 'italic', marginTop: 2, ...ell }}>{notes || 'No notes on this lead'}</div>
                </div>
              </div>
            )
          })}
        </div>
        <div role="button" tabIndex={0} style={{ ...row, height: 56 }} {...hover} onClick={onNone} onKeyDown={key(onNone)}>
          <Chip status={null} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-fg)' }}>None of these</div>
            <div style={{ fontSize: 10, fontFamily: "'DM Mono', monospace", color: 'var(--c-fg-3)', marginTop: 1, ...ell }}>New booking. Notes stay as they are and it gets its own CRM line.</div>
          </div>
        </div>
      </div>
    </div>
  )
}
