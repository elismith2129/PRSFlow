// ─────────────────────────────────────────────────────────────────────────────
// LEAD PULL — CRM booking notes follow a session started on the calendar.
// (Eli, 2026-12-21. Mock + rulings: docs/design-refs/calendar-lead-notes-options.html)
//
// "sometimes people are not converting leads, they are just moving to the
// calendar and starting an event ... i just want to make sure those [notes]
// make it so we dont have redundant entry."
//
// Start Booking from the CRM already carried the notes. A session started on
// the calendar never looked for an open lead: it wrote a second, blank
// "from calendar" CRM line and left the original lead open with the notes on
// it. These helpers are the lookup and the rules; WorkOrderPopup does the
// pull, ClientPanel lists the leads that have no client account yet, and
// LeadPickModal is the list for a client with more than one.
//
// RULES (all Eli's unless marked):
//   · Copy once. No live link between the lead's notes and the session's.
//   · Never overwrite what someone already typed — the lead's notes go
//     underneath.
//   · More than one open lead → the list. It never guesses.
//   · Claude's call: ONE open lead is pulled silently only when it is clearly
//     this booking (see isClearMatch). A lone stale lead from months ago, or a
//     label lead for a different artist, shows the list instead, so an old
//     Cold lead is never flipped to Booked behind anyone's back.
// ─────────────────────────────────────────────────────────────────────────────
import { supabase } from '@/lib/supabase'

/** "Open" = still in the pipeline. Booked and Dead (DNB) are left alone. */
export const OPEN_LEAD_STATUSES = ['uncontacted', 'hot', 'warm', 'cold'] as const

export type OpenLead = {
  id: number
  fname: string | null
  lname: string | null
  company: string | null
  label: string | null
  email: string | null
  phone: string | null
  status: string
  billing: string | null
  booking: string | null
  notes: string | null
  quote: string | null
  rate_daily: string | null
  location: string | null
  session_date: string | null
  session_end_date: string | null
  duration: string | null
  last_contact: string | null
  client_id: string | null
  artist_name: string | null
  anr_contact_id: string | null
  created_by_name: string | null
  created_at: string
}

export const OPEN_LEAD_COLUMNS =
  'id,fname,lname,company,label,email,phone,status,billing,booking,notes,quote,rate_daily,location,session_date,session_end_date,duration,last_contact,client_id,artist_name,anr_contact_id,created_by_name,created_at'

/** A lone lead this recent is treated as "the call we just took". Matches the
 *  CRM's own line between the active pipeline and the follow-up list (30 days). */
export const FRESH_LEAD_DAYS = 30

/** Open leads for one client account that are not already tied to a session. */
export async function fetchOpenLeadsForClient(clientId: string): Promise<OpenLead[]> {
  const { data, error } = await supabase.from('leads')
    .select(OPEN_LEAD_COLUMNS)
    .eq('client_id', clientId)
    .in('status', OPEN_LEAD_STATUSES as unknown as string[])
    .is('work_order_id', null)
    .order('created_at', { ascending: false })
    .limit(12)
  if (error) return []
  return (data ?? []) as unknown as OpenLead[]
}

/** Does this lead ask for one of the days being booked? */
export function leadMatchesDates(lead: OpenLead, sessionDates: string[]): boolean {
  if (!lead.session_date) return false
  const from = lead.session_date
  const to = lead.session_end_date && lead.session_end_date >= from ? lead.session_end_date : from
  return sessionDates.some(d => !!d && d >= from && d <= to)
}

function daysSince(iso: string | null | undefined): number {
  if (!iso) return Infinity
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return Infinity
  return (Date.now() - t) / 86400000
}

/** Safe to pull without asking? Only ever called with the client's ONE open lead. */
export function isClearMatch(lead: OpenLead, sessionDates: string[], sessionArtist: string): boolean {
  const a = (lead.artist_name || '').trim().toLowerCase()
  const b = (sessionArtist || '').trim().toLowerCase()
  if (a && b && a !== b) return false
  if (leadMatchesDates(lead, sessionDates)) return true
  return Math.min(daysSince(lead.created_at), daysSince(lead.last_contact)) <= FRESH_LEAD_DAYS
}

/** The lead asking for the day being booked first, then newest. */
export function sortLeadsForPick(leads: OpenLead[], sessionDates: string[]): OpenLead[] {
  return [...leads].sort((x, y) => {
    const m = Number(leadMatchesDates(y, sessionDates)) - Number(leadMatchesDates(x, sessionDates))
    if (m !== 0) return m
    return (y.created_at || '').localeCompare(x.created_at || '')
  })
}

/** Copy the lead's notes in. Never overwrites: anything already typed stays on
 *  top and the lead's notes go underneath. Pulling the same notes twice is a no-op. */
export function mergeLeadNotes(existing: string, leadNotes: string | null | undefined): string {
  const cur = existing ?? ''
  const add = (leadNotes ?? '').trim()
  if (!add) return cur
  if (!cur.trim()) return add
  if (cur.includes(add)) return cur
  return `${cur.replace(/\s+$/, '')}\n\n${add}`
}

export function leadDisplayName(l: OpenLead): string {
  const person = `${l.fname || ''} ${l.lname || ''}`.trim()
  const co = (l.label || l.company || '').trim()
  if (l.billing === 'Billing' && co) return person ? `${co} · ${person}` : co
  return person || co || 'Unnamed lead'
}

/** "Dec 18" — year only when it is not this year. Accepts a date or a timestamp. */
export function leadShortDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso.length <= 10 ? `${iso}T12:00:00` : iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
}

/** The date the lead asked for, as the list's headline. */
export function leadSessionLabel(l: OpenLead): string {
  if (!l.session_date) return 'No date set'
  const first = new Date(`${l.session_date}T12:00:00`)
  if (Number.isNaN(first.getTime())) return 'No date set'
  if (l.session_end_date && l.session_end_date > l.session_date) return `${leadShortDate(l.session_date)} – ${leadShortDate(l.session_end_date)}`
  return `${first.toLocaleDateString('en-US', { weekday: 'short' })} ${leadShortDate(l.session_date)}`
}
