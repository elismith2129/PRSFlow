// CONTACTS — one row per email, worked out from what the app already knows
// (Eli, 2026-12-28: "for large email blasts, just having the email is the most
// important thing" / "having my staff 'fix' accounts is proving to never
// happen"). Mock: docs/design-refs/campaigns-options.html, option B.
//
// NOTHING HERE IS STORED. A contact is derived on read from four tables:
// clients, client_contacts (a label's A&Rs and admins), leads and bookings.
// There is no contacts table and no tagging step; a person's lists follow from
// what they did. Counted live on 2026-12-28: 4,651 lead rows collapse to 2,076
// emails, clients and label contacts add 49 more, 2,125 in all.
//
// This file is pure (no Supabase, no React) on purpose: the page builds the
// lists with it today, and the send route must build the SAME lists on the
// server when sending lands, instead of trusting a recipient list posted by
// the browser (which is what /api/send-campaign does as of v1.62).
//
// THE WORDS:
//  - A CLIENT is an email that sits on a client account or one of its contacts,
//    or on a lead linked to an account, or on a lead whose status is booked.
//  - DNB means DID NOT BOOK (leads.status 'dead'). Those people are IN every
//    list they qualify for. The app has no "do not book" flag. (Ruling
//    2026-12-28; the old CampaignsPanel left them off by default, which was a
//    misreading of the label.)
//  - A SESSION is a booking card whose status is confirmed, lockout or tenant.
//    Tours, tech, open hours, tentative holds and cancelled days are not.
//  - UNSUBSCRIBED is email_opt_out on any lead or client carrying the email, or
//    a row in email_suppressions (v1.65.0: the unsubscribe link, a bounce, a
//    spam complaint). Such a person stays visible and is never counted as
//    sendable. `blocked` says which it was.

export interface CtClient {
  id: string
  type: string | null
  name: string | null
  fname: string | null
  lname: string | null
  email: string | null
  phone: string | null
  tags: string[] | null
  email_opt_out: boolean | null
  all_star?: boolean | null
  created_at: string | null
}
export interface CtPerson {
  id: string
  client_id: string
  fname: string | null
  lname: string | null
  email: string | null
}
export interface CtBooking {
  client_id: string | null
  work_order_id: string | null
  start_date: string | null
  status: string | null
  session_type: string | null
  email: string | null
}
export interface CtLead {
  id: number
  fname: string | null
  lname: string | null
  email: string | null
  status: string | null
  billing: string | null
  booking: string | null
  client_id: string | null
  tags: string[] | null
  email_opt_out: boolean | null
  all_star?: boolean | null
  created_at: string | null
  session_date: string | null
}

/** A row of contact_list_adds: an address put on a list by hand (v1.67.0). */
export interface CtAdd {
  email: string
  name: string | null
  /** One of the nine list keys, or 'contact' (a new address, on no list by hand). */
  list_key: string
}

export interface Contact {
  email: string
  name: string
  /** The label, for a label's A&R or admin. */
  company: string | null
  isClient: boolean
  billing: 'Label' | 'COD' | null
  /** Latest session on or before today, YYYY-MM-DD. */
  lastSession: string | null
  sessions: number
  /** A session in the last ACTIVE_DAYS days, or one coming up. */
  active: boolean
  filmingOrEvent: boolean
  /** Not sendable, for any of the reasons in `blocked`. */
  unsubscribed: boolean
  /** Why: they unsubscribed, the address bounced, or they marked it as spam. */
  blocked: 'unsubscribed' | 'bounced' | 'complained' | null
  allStar: boolean
  /** On the monthly nudge list: reached out last calendar month and is a
   *  first-timer or did not book. */
  nudge: boolean
  /** Lists this person was put on by hand, for good (contact_list_adds). */
  addedTo: ContactListKey[]
  /** Known only because someone typed the address in: no account, no inquiry. */
  handOnly: boolean
}

export interface MissingClient {
  id: string
  name: string
  phone: string | null
  lastSession: string | null
  /** A session in the last ACTIVE_DAYS days, or one coming up. */
  recent: boolean
  /** An email found on this client's own booking or inquiry, offered for one
   *  click. Never written without the click. */
  suggestion: string | null
  suggestionFrom: 'booking' | 'inquiry' | null
}

export const ACTIVE_DAYS = 180
const SESSION_STATUSES = new Set(['confirmed', 'lockout', 'tenant'])
const FILM_TAGS = new Set(['location scout / filming', 'event / listening'])
const DAY = /^\d{4}-\d{2}-\d{2}$/
const EMAIL = /^[^\s@,;<>()]+@[^\s@,;<>()]+\.[^\s@,;<>()]+$/

export function isEmail(v: string): boolean {
  return EMAIL.test(v.trim())
}

/** Every valid address in a field. A field can hold two ("a@x.com, b@x.com"). */
export function emailsIn(raw: string | null | undefined): string[] {
  if (!raw) return []
  const out: string[] = []
  for (const part of raw.split(/[\s,;/]+/)) {
    const e = part.trim().toLowerCase().replace(/^<|>$/g, '')
    if (e && EMAIL.test(e) && !out.includes(e)) out.push(e)
  }
  return out
}

/** The Los Angeles calendar day of a timestamp, or the day itself if it already is one. */
export function laDay(iso: string | null | undefined): string | null {
  if (!iso) return null
  if (iso.length <= 10) return DAY.test(iso) ? iso : null
  const d = new Date(iso)
  if (isNaN(d.getTime())) return null
  return d.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })
}

function shiftDay(day: string, days: number): string {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** [first day of last month, first day of this month) and the month's name. */
export function lastMonth(today: string): { start: string; end: string; label: string } {
  const y = Number(today.slice(0, 4))
  const m = Number(today.slice(5, 7))
  const end = `${today.slice(0, 7)}-01`
  const py = m === 1 ? y - 1 : y
  const pm = m === 1 ? 12 : m - 1
  const start = `${py}-${String(pm).padStart(2, '0')}-01`
  const label = new Date(start + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })
  return { start, end, label }
}

function personName(fname: string | null, lname: string | null): string {
  return [fname, lname].map(s => (s || '').trim()).filter(Boolean).join(' ')
}
export function clientName(c: CtClient): string {
  const person = personName(c.fname, c.lname)
  if (c.type === 'label') return (c.name || '').trim() || person || 'Unnamed client'
  return person || (c.name || '').trim() || 'Unnamed client'
}

interface Sess {
  last: string | null
  first: string | null
  upcoming: boolean
  ids: Set<string>
  film: boolean
  emails: string[]
}
interface Acc {
  email: string
  clientIds: Set<string>
  name: string
  nameRank: number
  nameAt: string
  company: string | null
  leads: CtLead[]
  optOut: boolean
  star: boolean
  addedTo: Set<string>
}

export function buildContacts(input: {
  leads: CtLead[]
  clients: CtClient[]
  people: CtPerson[]
  bookings: CtBooking[]
  /** Rows of email_suppressions. Optional so older callers still work. */
  suppressed?: { email: string; reason: string | null }[]
  /** Rows of contact_list_adds. Optional so older callers still work. */
  adds?: CtAdd[]
  today: string
}): { contacts: Contact[]; missing: MissingClient[]; monthLabel: string } {
  const { leads, clients, people, bookings, today } = input
  const blockedBy = new Map<string, 'unsubscribed' | 'bounced' | 'complained'>()
  for (const r of input.suppressed ?? []) {
    const e = (r.email || '').trim().toLowerCase()
    if (e) blockedBy.set(e, r.reason === 'bounced' ? 'bounced' : r.reason === 'complained' ? 'complained' : 'unsubscribed')
  }
  const cutoff = shiftDay(today, -ACTIVE_DAYS)
  const month = lastMonth(today)

  const clientById = new Map<string, CtClient>()
  for (const c of clients) clientById.set(c.id, c)

  // Sessions per client account, from the booking cards.
  const sessBy = new Map<string, Sess>()
  const sessOf = (id: string): Sess => {
    let s = sessBy.get(id)
    if (!s) { s = { last: null, first: null, upcoming: false, ids: new Set(), film: false, emails: [] }; sessBy.set(id, s) }
    return s
  }
  for (const b of bookings) {
    if (!b.client_id || !clientById.has(b.client_id)) continue
    const s = sessOf(b.client_id)
    for (const e of emailsIn(b.email)) if (!s.emails.includes(e)) s.emails.push(e)
    if (!SESSION_STATUSES.has(b.status || '')) continue
    const d = (b.start_date || '').slice(0, 10)
    if (!DAY.test(d)) continue
    s.ids.add(b.work_order_id || `card:${d}`)
    if (d <= today) { if (!s.last || d > s.last) s.last = d } else s.upcoming = true
    if (!s.first || d < s.first) s.first = d
    if (b.session_type === 'filming' || b.session_type === 'event_playback') s.film = true
  }

  const accs = new Map<string, Acc>()
  const acc = (email: string): Acc => {
    let a = accs.get(email)
    if (!a) {
      a = { email, clientIds: new Set(), name: '', nameRank: 0, nameAt: '', company: null, leads: [], optOut: false, star: false, addedTo: new Set() }
      accs.set(email, a)
    }
    return a
  }
  // A name from a label contact beats the account's, which beats an inquiry's;
  // among inquiries the newest wins.
  const offerName = (a: Acc, name: string, rank: number, at: string, company: string | null) => {
    if (!name) return
    if (rank > a.nameRank || (rank === a.nameRank && at > a.nameAt)) {
      a.name = name; a.nameRank = rank; a.nameAt = at; a.company = company
    }
  }

  const peopleBy = new Map<string, CtPerson[]>()
  for (const p of people) {
    const arr = peopleBy.get(p.client_id)
    if (arr) arr.push(p); else peopleBy.set(p.client_id, [p])
  }

  for (const c of clients) {
    const isLabel = c.type === 'label'
    for (const e of emailsIn(c.email)) {
      const a = acc(e)
      a.clientIds.add(c.id)
      if (c.email_opt_out) a.optOut = true
      if (c.all_star) a.star = true
      offerName(a, isLabel ? (personName(c.fname, c.lname) || clientName(c)) : clientName(c), 3, c.created_at || '', isLabel ? clientName(c) : null)
    }
  }
  for (const p of people) {
    const c = clientById.get(p.client_id)
    if (!c) continue
    for (const e of emailsIn(p.email)) {
      const a = acc(e)
      a.clientIds.add(c.id)
      if (c.email_opt_out) a.optOut = true
      if (c.all_star) a.star = true
      offerName(a, personName(p.fname, p.lname), 4, '', clientName(c))
    }
  }
  for (const l of leads) {
    for (const e of emailsIn(l.email)) {
      const a = acc(e)
      a.leads.push(l)
      if (l.client_id && clientById.has(l.client_id)) a.clientIds.add(l.client_id)
      if (l.email_opt_out) a.optOut = true
      if (l.all_star) a.star = true
      offerName(a, personName(l.fname, l.lname), 1, l.created_at || '', null)
    }
  }

  // Hand-added people. A typed name ranks below every other source: if the
  // address later turns up on an account or an inquiry, that name wins.
  for (const r of input.adds ?? []) {
    const e = emailsIn(r.email)[0]
    if (!e) continue
    const a = acc(e)
    if (r.list_key !== 'contact') a.addedTo.add(r.list_key)
    offerName(a, (r.name || '').trim(), 0.5, '', null)
  }

  const contacts: Contact[] = []
  for (const a of accs.values()) {
    let last: string | null = null
    let first: string | null = null
    let upcoming = false
    let sessions = 0
    let film = false
    let label = false
    let clientSince: string | null = null
    for (const id of a.clientIds) {
      const c = clientById.get(id)
      if (!c) continue
      if (c.type === 'label') label = true
      if ((c.tags || []).some(t => FILM_TAGS.has(t.trim().toLowerCase()))) film = true
      const made = laDay(c.created_at)
      if (made && (!clientSince || made < clientSince)) clientSince = made
      const s = sessBy.get(id)
      if (!s) continue
      if (s.last && (!last || s.last > last)) last = s.last
      if (s.first && (!first || s.first < first)) first = s.first
      if (s.upcoming) upcoming = true
      if (s.film) film = true
      sessions += s.ids.size
    }

    const booked = a.leads.filter(l => l.status === 'booked')
    // A booked lead with no account behind it still had a session; the lead's
    // own date is the only record of when.
    if (a.clientIds.size === 0 && booked.length > 0) {
      sessions = booked.length
      for (const l of booked) {
        const d = (l.session_date || '').slice(0, 10)
        if (!DAY.test(d)) continue
        if (d <= today) { if (!last || d > last) last = d } else upcoming = true
        if (!first || d < first) first = d
      }
    }
    const isClient = a.clientIds.size > 0 || booked.length > 0

    let leadBilling: 'Label' | 'COD' | null = null
    let firstSeen = clientSince
    if (first && (!firstSeen || first < firstSeen)) firstSeen = first
    let inMonth = false
    let bookedInMonth = false
    let newestLead = ''
    for (const l of a.leads) {
      const kind = (l.booking || '').toLowerCase()
      if (kind.includes('film') || kind.includes('event')) film = true
      if ((l.tags || []).some(t => FILM_TAGS.has(t.trim().toLowerCase()))) film = true
      if ((l.created_at || '') >= newestLead) {
        newestLead = l.created_at || ''
        leadBilling = l.billing === 'Billing' ? 'Label' : l.billing === 'COD' ? 'COD' : leadBilling
      }
      const made = laDay(l.created_at)
      if (!made) continue
      if (!firstSeen || made < firstSeen) firstSeen = made
      if (made >= month.start && made < month.end) {
        inMonth = true
        if (l.status === 'booked') bookedInMonth = true
      }
    }
    // The nudge leaves off exactly one group: people who were already around
    // before last month AND booked from last month's inquiry. A first-timer who
    // booked is in (ruling 2026-12-28, "yes"); so is anyone who did not book.
    const returning = !!firstSeen && firstSeen < month.start
    const nudge = inMonth && !(returning && bookedInMonth)

    contacts.push({
      email: a.email,
      name: a.name || a.email,
      company: a.company,
      isClient,
      billing: a.clientIds.size > 0 ? (label ? 'Label' : 'COD') : leadBilling,
      lastSession: last,
      sessions,
      active: isClient && (upcoming || (!!last && last >= cutoff)),
      filmingOrEvent: film,
      unsubscribed: a.optOut || blockedBy.has(a.email),
      blocked: blockedBy.get(a.email) ?? (a.optOut ? 'unsubscribed' : null),
      allStar: a.star,
      nudge,
      addedTo: LIST_KEYS.filter(k => a.addedTo.has(k)),
      handOnly: a.clientIds.size === 0 && a.leads.length === 0,
    })
  }
  contacts.sort((x, y) =>
    (y.lastSession || '').localeCompare(x.lastSession || '')
    || Number(y.isClient) - Number(x.isClient)
    || x.name.localeCompare(y.name))

  // Client accounts with no email on the account and none on any contact.
  const missing: MissingClient[] = []
  const leadEmailBy = new Map<string, { email: string; at: string }>()
  for (const l of leads) {
    if (!l.client_id) continue
    const e = emailsIn(l.email)[0]
    if (!e) continue
    const cur = leadEmailBy.get(l.client_id)
    if (!cur || (l.created_at || '') > cur.at) leadEmailBy.set(l.client_id, { email: e, at: l.created_at || '' })
  }
  for (const c of clients) {
    if (emailsIn(c.email).length > 0) continue
    if ((peopleBy.get(c.id) || []).some(p => emailsIn(p.email).length > 0)) continue
    const s = sessBy.get(c.id)
    const fromBooking = s?.emails[0] ?? null
    const fromLead = leadEmailBy.get(c.id)?.email ?? null
    missing.push({
      id: c.id,
      name: clientName(c),
      phone: (c.phone || '').trim() || null,
      lastSession: s?.last ?? null,
      recent: !!s && (s.upcoming || (!!s.last && s.last >= cutoff)),
      suggestion: fromBooking || fromLead,
      suggestionFrom: fromBooking ? 'booking' : fromLead ? 'inquiry' : null,
    })
  }
  missing.sort((x, y) =>
    Number(y.recent) - Number(x.recent)
    || (y.lastSession || '').localeCompare(x.lastSession || '')
    || x.name.localeCompare(y.name))

  return { contacts, missing, monthLabel: month.label }
}

export type ContactListKey = 'everyone' | 'clients' | 'active' | 'lapsed' | 'labels' | 'cod' | 'film' | 'never' | 'nudge'
const LIST_KEYS: ContactListKey[] = ['everyone', 'clients', 'active', 'lapsed', 'labels', 'cod', 'film', 'never', 'nudge']

/** A list is its rule, OR having been put on it by hand for good (v1.67.0,
 *  Eli 2026-12-30: "itll just stay on any segment"). `rule` alone is kept so a
 *  page can say WHY someone is on a list. */
const list = (key: ContactListKey, label: string, rule: (c: Contact) => boolean) =>
  ({ key, label, rule, is: (c: Contact) => rule(c) || c.addedTo.includes(key) })

/** The nine ready-made lists (ruling 2026-12-28: "i like B", no filter builder). */
export const CONTACT_LISTS: { key: ContactListKey; label: string; rule: (c: Contact) => boolean; is: (c: Contact) => boolean }[] = [
  list('everyone', 'Everyone', () => true),
  list('clients', 'All clients', c => c.isClient),
  list('active', 'Active clients', c => c.isClient && c.active),
  list('lapsed', 'Lapsed clients', c => c.isClient && !c.active),
  list('labels', 'Labels', c => c.isClient && c.billing === 'Label'),
  list('cod', 'COD clients', c => c.isClient && c.billing === 'COD'),
  list('film', 'Filming and events', c => c.filmingOrEvent),
  list('never', 'Never booked', c => !c.isClient),
  list('nudge', 'Reached out last month', c => c.nudge),
]

// ── WHO A CAMPAIGN GOES TO (v1.65.0, Eli 2026-12-29: "should be able to build
// custom list or select multiple from the ones we have") ────────────────────
// An audience is any number of the nine lists (their union), plus people added
// by hand, minus people taken off by hand. No lists and some added people is a
// hand-picked list. The page and the send route both call audienceOf(), so the
// number on the button and the number the server arrives at come from one rule.

export type Audience = { lists: ContactListKey[]; add: string[]; remove: string[] }

/** Make whatever the browser posted safe to use: known list keys only,
 *  lower-case addresses, nothing absurdly long. */
export function cleanAudience(raw: unknown): Audience {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { lists?: unknown; add?: unknown; remove?: unknown }
  const keys = new Set<string>(CONTACT_LISTS.map(l => l.key))
  const strings = (v: unknown): string[] => (Array.isArray(v) ? v : [])
    .filter((x): x is string => typeof x === 'string').map(x => x.trim().toLowerCase()).filter(Boolean).slice(0, 5000)
  return {
    lists: Array.from(new Set(strings(r.lists).filter(k => keys.has(k)))) as ContactListKey[],
    add: Array.from(new Set(strings(r.add))),
    remove: Array.from(new Set(strings(r.remove))),
  }
}

export function audienceOf(contacts: Contact[], a: Audience): {
  /** Who will be emailed. */
  people: Contact[]
  /** Everyone the lists and hand-picks reach, before anyone is left off. */
  matched: number
  /** Reached, but unsubscribed / bounced / marked spam, so left off. */
  blocked: number
  label: string
} {
  const chosen = CONTACT_LISTS.filter(l => a.lists.includes(l.key))
  const add = new Set(a.add)
  const remove = new Set(a.remove)
  const people: Contact[] = []
  let matched = 0
  let blocked = 0
  let addedN = 0
  let removedN = 0
  for (const c of contacts) {
    const byList = chosen.some(l => l.is(c))
    const byHand = add.has(c.email)
    if (!byList && !byHand) continue
    if (remove.has(c.email)) { removedN += 1; continue }
    matched += 1
    if (c.unsubscribed) { blocked += 1; continue }
    if (!byList) addedN += 1
    people.push(c)
  }
  const names = chosen.map(l => l.label)
  const base = names.length === 0 ? 'Hand-picked' : names.length <= 2 ? names.join(' + ') : `${names.length} lists`
  const label = names.length === 0 ? base : `${base}${addedN ? ` + ${addedN}` : ''}${removedN ? ` − ${removedN}` : ''}`
  return { people, matched, blocked, label }
}
