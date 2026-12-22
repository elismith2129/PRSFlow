'use client'
import { useState, useEffect, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import type { Client, ClientContact } from '@/lib/supabase'
import { dbResult } from '@/lib/db'
import { addArtistToLabel } from '@/lib/roster'
import { ClientProfile } from '@/components/clients/ClientProfile'
import { PAYMENT_METHODS } from '@/lib/payments'
import { propagateClientRename } from '@/lib/propagateClientRename'
import { OPEN_LEAD_STATUSES, OPEN_LEAD_COLUMNS, leadDisplayName, leadShortDate, type OpenLead } from '@/lib/leadPull'

// ─────────────────────────────────────────────────────────────────────────────
// ClientPanel — the unified client identity + contact block.
//
// The rich client UI (SRS toggle · COD/Label-Billing toggle · client search +
// autofill · client card with artist / A&R / admin contacts · view-full-profile)
// lifted out of BookingForm into a self-contained, reusable component so it can
// live at the top of the Work Order (the single source of truth). See
// docs/WO-SPEC.md §3a. Manages all its own search / roster / contact state and
// emits only the client-subset of session fields via `onChange`.
// ─────────────────────────────────────────────────────────────────────────────

export type ClientPanelValue = {
  payment_type: string // 'COD' | 'billing'
  cod_method: string
  client_name: string
  artist: string
  label: string
  ordered_by: string
  phone: string
  email: string
  client_db_id: string | null
  is_srs: boolean
  anr_contact_id: string | null
  anr_admin_contact_id: string | null
}

export function emptyClientValue(overrides: Partial<ClientPanelValue> = {}): ClientPanelValue {
  return {
    payment_type: 'COD', cod_method: '',
    client_name: '', artist: '', label: '', ordered_by: '',
    phone: '', email: '', client_db_id: null, is_srs: false,
    anr_contact_id: null, anr_admin_contact_id: null,
    ...overrides,
  }
}

// Every payment method, same list the WO's payment rows use (Eli,
// 2026-09-08: "need all payment types for all clients").
const COD_METHODS = PAYMENT_METHODS

const fL: React.CSSProperties = {
  fontSize: 9, color: 'var(--c-fg-3)', letterSpacing: '0.08em',
  textTransform: 'uppercase', marginBottom: 3, display: 'block',
}

// ─── Client profile popup (view full profile) ─────────────────────────────────

function ClientProfilePopup({ clientId, onClose }: { clientId: string; onClose: () => void }) {
  const [client, setClient] = useState<Client | null>(null)
  const [contacts, setContacts] = useState<ClientContact[]>([])
  const [bookingCount, setBookingCount] = useState(0)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    const [{ data: c }, { data: ct }, { count }] = await Promise.all([
      supabase.from('clients').select('*').eq('id', clientId).single(),
      supabase.from('client_contacts').select('*').eq('client_id', clientId),
      supabase.from('leads').select('id', { count: 'exact', head: true }).eq('client_id', clientId).eq('status', 'booked'),
    ])
    setClient(c as Client | null)
    setContacts((ct as ClientContact[]) || [])
    setBookingCount(count ?? 0)
    setLoading(false)
  }, [clientId])

  useEffect(() => { load() }, [load])

  return (
    <div
      style={{ position: 'fixed', top: 52, left: 0, right: 0, bottom: 0, zIndex: 2000, background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}
      onClick={onClose}
    >
      <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 480, maxHeight: '85vh', display: 'flex', flexDirection: 'column', borderRadius: 10, overflow: 'hidden' }}>
        <ClientProfile client={client} contacts={contacts} bookingCount={bookingCount} loading={loading} onRefresh={load} onBack={onClose} />
      </div>
    </div>
  )
}

// ─── Client card field (COD email/phone) ──────────────────────────────────────

function ClientCardField({ label, value, fieldKey, onEdit }: {
  label: string; value: string; fieldKey: string; onEdit: (fieldKey: string, value: string) => void
}) {
  const [local, setLocal] = useState(value)
  useEffect(() => { setLocal(value) }, [value])
  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ fontSize: 9, fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--c-fg-3)', marginBottom: 2 }}>{label}</div>
      <div className="c-well">
        <input
          type="text" value={local}
          onChange={e => setLocal(e.target.value)}
          onBlur={() => { if (local !== value) onEdit(fieldKey, local) }}
        />
      </div>
    </div>
  )
}

// ─── ClientPanel ──────────────────────────────────────────────────────────────

export function ClientPanel({
  value, onChange, readOnly = false, layout = 'stack', leadSearch = false, onLeadPick,
}: {
  value: ClientPanelValue
  onChange: (patch: Partial<ClientPanelValue>) => void
  readOnly?: boolean
  /**
   * LEAD PULL (Eli, 2026-12-21; lib/leadPull.ts). On for a calendar-started
   * session with no CRM lead behind it yet. The search then also (a) tags a
   * client row that has an open lead and (b) lists open leads that have NO
   * client account yet. Picking one of those opens the new-client card
   * pre-filled from the lead and tells the host through `onLeadPick` so it can
   * pull the lead's notes; `onLeadPick(null)` = they backed out of the card.
   */
  leadSearch?: boolean
  onLeadPick?: (lead: OpenLead | null) => void
  /**
   * 'stack' — the original: person-name hero, A&R above Admin, full-word
   * Email/Call/Text links. Every existing surface gets this and is unchanged.
   *
   * 'wide' — ★ THE LOCKED CONTACT CARD of the admin-desktop work order
   * (mock docs/design-refs/wo-compact-options.html, ruling 2026-08-18):
   *   · the LABEL is the hero for label clients (the person for COD) — the WO
   *     is billed to the label, so the label is the fact the card is about;
   *   · the artist well is sized to its content, because an input's width is a
   *     claim about how long its value is, and a runway pill lies;
   *   · A&R and Admin sit SIDE BY SIDE with their full emails and phones, and
   *     the card MUST NOT WRAP: emails ellipsize on their own line and the
   *     Email/Call/Text actions collapse to icons beside the name.
   * Layout only — same state, same searches, same writes.
   */
  layout?: 'stack' | 'wide'
}) {
  const wide = layout === 'wide'
  const set = <K extends keyof ClientPanelValue>(k: K, v: ClientPanelValue[K]) => onChange({ [k]: v })

  const [searchQuery, setSearchQuery] = useState('')
  const [clientSuggestions, setClientSuggestions] = useState<Array<{ id: string; label: string; sub: string; isLabel: boolean; record: any; exact?: boolean }>>([])
  /** Per client id: how many sessions, and the last one — the recognition cue
   *  on every result row (2026-09-18: "more indication that we are matching"). */
  const [clientHistory, setClientHistory] = useState<Record<string, { n: number; last: string | null }>>({})
  /** Sessions on file for the LINKED client — the card's "On file" line. */
  const [linkedHistory, setLinkedHistory] = useState<{ n: number; last: string | null; since: string | null } | null>(null)
  const [showClientDD, setShowClientDD] = useState(false)
  const [clientHighlight, setClientHighlight] = useState(-1)
  /** Open leads with no client account that match the search (leadSearch only). */
  const [leadSuggestions, setLeadSuggestions] = useState<OpenLead[]>([])
  /** Per matched client id: open leads not yet tied to a session, and the date the newest asks for. */
  const [clientOpenLeads, setClientOpenLeads] = useState<Record<string, { n: number; date: string | null }>>({})
  /** The no-account lead the new-client card is being filled from. */
  const [pendingLead, setPendingLead] = useState<OpenLead | null>(null)

  const [clientArtists, setClientArtists] = useState<string[]>([])
  const [showArtistDD, setShowArtistDD] = useState(false)
  const [labelContacts, setLabelContacts] = useState<ClientContact[]>([])
  const [labelAdminContacts, setLabelAdminContacts] = useState<ClientContact[]>([])

  const [anrQuery, setAnrQuery] = useState(value.ordered_by || '')
  const [anrContact, setAnrContact] = useState<ClientContact | null>(null)
  // THE ARTIST FIELD NARROWS TO THE A&R (Eli, 2026-10-01): once an A&R is on
  // the record, the roster offered is THEIR artists; the label's whole roster
  // is the fallback when the A&R has none filed (or no A&R is chosen).
  const artistPool = (anrContact?.artists && anrContact.artists.length > 0) ? anrContact.artists : clientArtists
  const [anrEmail, setAnrEmail] = useState('')
  const [anrPhone, setAnrPhone] = useState('')
  const [showAnrDD, setShowAnrDD] = useState(false)

  const [adminQuery, setAdminQuery] = useState('')
  const [adminContact, setAdminContact] = useState<ClientContact | null>(null)
  const [adminEmail, setAdminEmail] = useState('')
  const [adminPhone, setAdminPhone] = useState('')
  const [showAdminDD, setShowAdminDD] = useState(false)

  const [showSrsModal, setShowSrsModal] = useState(false)
  const [showProfile, setShowProfile] = useState(false)
  const [contactUpdatePrompt, setContactUpdatePrompt] = useState<{
    contactId: string; column: 'email' | 'phone'; value: string; onUpdate: () => void
  } | null>(null)

  const isBilling = value.payment_type === 'billing'
  const hasClient = isBilling ? !!(value.label || value.client_name) : !!value.client_name

  // Load label roster + contacts (A&Rs + Admins) for billing clients.
  // COD clients skip the contacts but still get their artist roster —
  // clients.artists exists on every client type, and the CRM/profile surfaces
  // already edit it for COD; the WO just never showed it (fixed 2026-08-24).
  useEffect(() => {
    const id = value.client_db_id
    if (!id) {
      setLabelContacts([]); setLabelAdminContacts([]); setClientArtists([]); return
    }
    if (value.payment_type !== 'billing') {
      setLabelContacts([]); setLabelAdminContacts([])
      supabase.from('clients').select('artists').eq('id', id).limit(1)
        .then(({ data }) => setClientArtists(((data ?? [])[0]?.artists as string[]) || []))
      return
    }
    Promise.all([
      supabase.from('client_contacts').select('*').eq('client_id', id),
      supabase.from('clients').select('artists').eq('id', id).single(),
    ]).then(([{ data: contacts }, { data: client }]) => {
      const all = (contacts as ClientContact[]) || []
      const anrs = all.filter(c => c.contact_type !== 'admin')
      const admins = all.filter(c => c.contact_type === 'admin')
      setLabelContacts(anrs)
      setLabelAdminContacts(admins)
      setClientArtists((client?.artists as string[]) || [])
      if (value.anr_contact_id) {
        const found = all.find(c => c.id === value.anr_contact_id)
        if (found) { setAnrContact(found); setAnrEmail(found.email || ''); setAnrPhone(found.phone || '') }
      } else {
        // NO A&R CHOSEN YET — pick the obvious one (2026-09-14, BMG / Julia).
        // Choosing the label filled the A&R's NAME (the client row's primary
        // fname/lname) but never linked the A&R CARD, so her email and phone
        // stayed blank. The card whose name matches the name already on the
        // record wins; failing that, a label with exactly one A&R has no
        // choice to make. Contact details fill only where they are EMPTY, so
        // an old work order that recorded a different number keeps it.
        const norm = (x: string) => x.trim().toLowerCase().replace(/\s+/g, ' ')
        const want = norm(value.client_name || value.ordered_by || '')
        const byName = want ? anrs.find(c => norm(`${c.fname || ''} ${c.lname || ''}`) === want) : null
        const pick = byName || (anrs.length === 1 && !want ? anrs[0] : null)
        if (pick) {
          const nm = `${pick.fname || ''} ${pick.lname || ''}`.trim()
          setAnrContact(pick); setAnrQuery(nm); setAnrEmail(pick.email || ''); setAnrPhone(pick.phone || '')
          onChange({
            anr_contact_id: pick.id,
            ...(want ? {} : { client_name: nm, ordered_by: nm }),
            ...(!value.email && pick.email ? { email: pick.email } : {}),
            ...(!value.phone && pick.phone ? { phone: pick.phone } : {}),
          })
        }
      }
      if (value.anr_admin_contact_id) {
        const found = admins.find(c => c.id === value.anr_admin_contact_id)
        if (found) { setAdminContact(found); setAdminQuery(`${found.fname || ''} ${found.lname || ''}`.trim()); setAdminEmail(found.email || ''); setAdminPhone(found.phone || ''); return }
      }
      // No admin chosen yet — auto-pick from most recent booking, else the single admin.
      if (!value.anr_admin_contact_id) {
        supabase.from('bookings')
          .select('anr_admin_contact_id')
          .eq('client_id', id)
          .not('anr_admin_contact_id', 'is', null)
          .order('created_at', { ascending: false })
          .limit(1)
          .then(({ data: recent }) => {
            const recentId = (recent as any)?.[0]?.anr_admin_contact_id
            const fromHistory = recentId ? admins.find(c => c.id === recentId) : null
            const autoAdmin = fromHistory || (admins.length === 1 ? admins[0] : null)
            if (autoAdmin) {
              setAdminContact(autoAdmin)
              setAdminQuery(`${autoAdmin.fname || ''} ${autoAdmin.lname || ''}`.trim())
              setAdminEmail(autoAdmin.email || '')
              setAdminPhone(autoAdmin.phone || '')
              set('anr_admin_contact_id', autoAdmin.id)
            }
          })
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value.client_db_id, value.payment_type])

  // The linked client's history — "On file · since Mar 2025 · 6 sessions".
  useEffect(() => {
    const id = value.client_db_id
    if (!id) { setLinkedHistory(null); return }
    let live = true
    Promise.all([
      supabase.from('bookings').select('start_date').eq('client_id', id).in('status', ['confirmed', 'lockout', 'completed']).order('start_date', { ascending: false }).limit(200),
      supabase.from('clients').select('created_at').eq('id', id).limit(1),
    ]).then(([{ data: bk }, { data: cl }]) => {
      if (!live) return
      setLinkedHistory({ n: bk?.length ?? 0, last: bk?.[0]?.start_date ?? null, since: cl?.[0]?.created_at ?? null })
    })
    return () => { live = false }
  }, [value.client_db_id])

  // Client search — clients by name, A&R contacts by name, artist-name matches.
  useEffect(() => {
    const q = searchQuery.trim()
    if (q.length < 2) { setClientSuggestions([]); setLeadSuggestions([]); setShowClientDD(false); return }
    const t = setTimeout(async () => {
      const [{ data: cd }, { data: ctd }, { data: ald }, { data: rd }] = await Promise.all([
        supabase.from('clients')
          .select('id,type,name,fname,lname,email,phone,artists,srs_client')
          .or(`name.ilike.%${q}%,fname.ilike.%${q}%,lname.ilike.%${q}%`)
          .limit(30),
        supabase.from('client_contacts')
          .select('id,client_id,fname,lname,email,phone,artists,contact_type,clients(id,name,type,srs_client)')
          .or(`fname.ilike.%${q}%,lname.ilike.%${q}%`)
          .limit(20),
        supabase.from('client_contacts')
          .select('id,client_id,fname,lname,email,phone,artists,contact_type,clients(id,name,type,srs_client)')
          .neq('artists', '{}')
          .limit(100),
        // THE LABEL'S OWN ROSTER (2026-09-14, BMG → Julia → Lainey Wilson).
        // Artist matches only looked at each A&R card's artists[]; an artist
        // added on the label's profile roster (clients.artists) was invisible
        // to search. Matched client-side like the contacts, same shape.
        supabase.from('clients')
          .select('id,type,name,fname,lname,email,phone,artists,srs_client')
          .neq('artists', '{}')
          .limit(200),
      ])

      const seen = new Set<string>()
      const results: typeof clientSuggestions = []

      for (const ct of (ctd || []) as any[]) {
        const parentClient = ct.clients as any
        if (!parentClient) continue
        const personName = `${ct.fname || ''} ${ct.lname || ''}`.trim()
        if (!personName) continue
        const key = `contact-${ct.id}`
        if (seen.has(key)) continue
        seen.add(key)
        results.push({
          id: ct.client_id, label: personName,
          sub: parentClient.type === 'label' ? parentClient.name : '',
          isLabel: parentClient.type === 'label',
          record: { ...parentClient, _anrId: ct.id, _anrFname: ct.fname, _anrLname: ct.lname, _anrEmail: ct.email, _anrPhone: ct.phone, _anrArtists: Array.isArray(ct.artists) ? ct.artists : [], _anrIsAdmin: ct.contact_type === 'admin' },
        })
      }

      for (const c of (cd || []) as any[]) {
        const personName = `${c.fname || ''} ${c.lname || ''}`.trim()
        const key = `client-${c.id}`
        if (seen.has(key)) continue
        seen.add(key)
        // A LABEL IS SHOWN AS THE LABEL (2026-09-14, BMG) — and ONLY the label
        // (Eli, 2026-10-01): a label has A&Rs, admins and a roster, not a
        // "rep". The old subline showed the label row's fname/lname as its
        // A&R; that column is a leftover from the individuals schema and
        // picking the label must not pre-fill anyone. Type the A&R next.
        const isLabel = c.type === 'label'
        results.push({
          id: c.id,
          label: isLabel ? (c.name || personName) : (personName || c.name || ''),
          sub: isLabel ? 'Label' : '',
          isLabel, record: c,
        })
      }

      for (const ct of (ald || []) as any[]) {
        const parentClient = ct.clients as any
        if (!parentClient) continue
        if (ct.contact_type === 'admin') continue
        if (!Array.isArray(ct.artists)) continue
        for (const artistName of ct.artists as string[]) {
          if (typeof artistName !== 'string') continue
          if (!artistName.toLowerCase().includes(q.toLowerCase())) continue
          const key = `artist-${ct.id}-${artistName}`
          if (seen.has(key)) continue
          seen.add(key)
          results.push({
            id: parentClient.id, label: artistName, sub: parentClient.name,
            isLabel: parentClient.type === 'label',
            record: { ...parentClient, _artistMatch: artistName },
          })
        }
      }

      for (const c of (rd || []) as any[]) {
        if (!Array.isArray(c.artists)) continue
        for (const artistName of c.artists as string[]) {
          if (typeof artistName !== 'string') continue
          if (!artistName.toLowerCase().includes(q.toLowerCase())) continue
          const key = `roster-${c.id}-${artistName.toLowerCase()}`
          // An A&R card already claimed this artist for this client — one row.
          if (seen.has(key) || results.some(r => r.id === c.id && r.label.toLowerCase() === artistName.toLowerCase())) continue
          seen.add(key)
          results.push({
            id: c.id, label: artistName, sub: c.name,
            isLabel: c.type === 'label',
            record: { ...c, _artistMatch: artistName },
          })
        }
      }

      // EXACT NAME FIRST (2026-09-18): "Mike Dean" typed in full puts Mike
      // Dean at the top with a "✓ on file" tag, and Enter picks it.
      const ql = q.toLowerCase()
      for (const r of results) r.exact = r.label.trim().toLowerCase() === ql
      results.sort((a, b) => Number(!!b.exact) - Number(!!a.exact))
      setClientSuggestions(results)
      if (results.some(r => r.exact)) setClientHighlight(0)
      // Open even with zero matches: the dropdown's last row is "+ New client",
      // so an unknown name is one tap from a profile instead of a dead end
      // (Eli 2026-08-24 — a walk-in's WO was stuck blank with no way around).
      setShowClientDD(results.length > 0 || q.length >= 2)
      // Session history per matched client — one query for the whole list.
      const ids = Array.from(new Set(results.map(r => r.id)))
      if (ids.length > 0) {
        const { data: bk } = await supabase.from('bookings').select('client_id, start_date')
          .in('client_id', ids).in('status', ['confirmed', 'lockout', 'completed']).order('start_date', { ascending: false }).limit(400)
        const h: Record<string, { n: number; last: string | null }> = {}
        for (const b of bk ?? []) {
          const cur = h[b.client_id] ?? (h[b.client_id] = { n: 0, last: null })
          cur.n++
          if (!cur.last || b.start_date > cur.last) cur.last = b.start_date
        }
        setClientHistory(prev => ({ ...prev, ...h }))
      }
      // LEAD PULL (2026-12-21): which of these clients has an open lead, and
      // which open leads have no client account at all. Leads have no single
      // full-name column, so the query goes by the first word typed and every
      // word is then checked here against the lead's names.
      if (leadSearch) {
        const words = q.replace(/[,()%*\\]/g, ' ').toLowerCase().split(/\s+/).filter(Boolean)
        const first = words[0] || ''
        const [openRes, looseRes] = await Promise.all([
          ids.length > 0
            ? supabase.from('leads').select('client_id, session_date, created_at')
                .in('client_id', ids).in('status', [...OPEN_LEAD_STATUSES]).is('work_order_id', null)
                .order('created_at', { ascending: false }).limit(200)
            : Promise.resolve({ data: [] as any[] }),
          first.length >= 2
            ? supabase.from('leads').select(OPEN_LEAD_COLUMNS)
                .is('client_id', null).is('work_order_id', null).in('status', [...OPEN_LEAD_STATUSES])
                .or(`fname.ilike.%${first}%,lname.ilike.%${first}%,company.ilike.%${first}%,label.ilike.%${first}%,artist_name.ilike.%${first}%`)
                .order('created_at', { ascending: false }).limit(40)
            : Promise.resolve({ data: [] as any[] }),
        ])
        const open: Record<string, { n: number; date: string | null }> = {}
        for (const l of (openRes.data ?? []) as any[]) {
          if (!l.client_id) continue
          const cur = open[l.client_id] ?? (open[l.client_id] = { n: 0, date: l.session_date || null })
          cur.n++
        }
        setClientOpenLeads(open)
        const loose = ((looseRes.data ?? []) as unknown as OpenLead[]).filter(l => {
          const hay = `${l.fname || ''} ${l.lname || ''} ${l.company || ''} ${l.label || ''} ${l.artist_name || ''}`.toLowerCase()
          return words.every(w => hay.includes(w))
        })
        setLeadSuggestions(loose.slice(0, 6))
      }
    }, 200)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery])

  async function applyClientAutofill(s: typeof clientSuggestions[0]) {
    const r = s.record
    const isAnrContact = !!r._anrFname
    // THE CHAIN FILLS DOWNWARD ONLY (Eli, 2026-10-01): pick the ARTIST and
    // you get artist + A&R + label (+ the admin, below); pick the A&R and you
    // get A&R + label, plus the artist if that A&R has exactly one; pick the
    // LABEL and you get the label alone — the A&R is a decision about THIS
    // session, never read off the label row. For an individual (COD) the
    // row's own fname/lname IS the person.
    const anrName = isAnrContact
      ? `${r._anrFname || ''} ${r._anrLname || ''}`.trim()
      : (r.type === 'label' ? '' : `${r.fname || ''} ${r.lname || ''}`.trim())
    const labelName = r.type === 'label' ? r.name : ''
    const clientName = anrName || (r.type !== 'label' ? r.name : '') || ''
    const anrSoleArtist = isAnrContact && !r._anrIsAdmin && Array.isArray(r._anrArtists) && r._anrArtists.length === 1 ? String(r._anrArtists[0]) : ''
    const email = isAnrContact ? (r._anrEmail || '') : (r.email || '')
    const phone = isAnrContact ? (r._anrPhone || '') : (r.phone || '')
    onChange({
      client_db_id: r.id,
      client_name: clientName,
      label: labelName || value.label,
      ordered_by: labelName ? clientName : value.ordered_by,
      phone: phone || value.phone,
      email: email || value.email,
      payment_type: labelName ? 'billing' : value.payment_type,
      artist: r._artistMatch ? r._artistMatch : anrSoleArtist || (labelName ? '' : ((r.artists && r.artists.length > 0 ? r.artists[0] : value.artist) || value.artist)),
      is_srs: r.srs_client === true ? true : value.is_srs,
      ...(isAnrContact && !r._anrIsAdmin && r._anrId ? { anr_contact_id: r._anrId } : {}),
    })
    setAnrQuery(labelName ? clientName : '')
    setSearchQuery('')
    setShowClientDD(false)
    setClientHighlight(-1)

    if (r._artistMatch) {
      const { data: contacts } = await supabase.from('client_contacts').select('*').eq('client_id', r.id).or('contact_type.eq.anr,contact_type.is.null')
      const artistLower = (r._artistMatch as string).toLowerCase()
      const matched = ((contacts as ClientContact[]) || []).find(c => Array.isArray(c.artists) && c.artists.some(a => a.toLowerCase() === artistLower))
      if (matched) {
        const nm = `${matched.fname || ''} ${matched.lname || ''}`.trim()
        setAnrQuery(nm); setAnrContact(matched); setAnrEmail(matched.email || ''); setAnrPhone(matched.phone || '')
        onChange({ client_name: nm, ordered_by: nm, anr_contact_id: matched.id, email: matched.email || value.email, phone: matched.phone || value.phone })
      }
    }
  }

  // ── NEW CLIENT IS A CARD, NOT A TAP (Eli, 2026-09-18) ────────────────────
  // The dropdown's "+ New client: 'mike'" used to create a profile from the
  // raw string in one tap — no last name, no phone, "mike/sarah" as a first
  // name. Now it opens a short card: first + last name as two fields, phone
  // OR email required, and a live "Looks like…" duplicate check. "Mike"
  // alone cannot be saved. Mock: docs/design-refs/wo-client-capture-options.
  const [newCard, setNewCard] = useState(false)
  const [nc, setNc] = useState({ fname: '', lname: '', phone: '', email: '', artist: '', company: '' })
  const [ncBusy, setNcBusy] = useState(false)
  const [dupe, setDupe] = useState<{ id: string; name: string; sub: string; hard: boolean } | null>(null)
  const [dupeDismissed, setDupeDismissed] = useState<string | null>(null)

  function openNewCard(seed: string) {
    // Split "mike dean" → first/last; "mike/sarah" and "mike & sarah" stay
    // in first name so the last-name field is visibly empty and required.
    const cleaned = seed.trim().replace(/\s+/g, ' ')
    const parts = /[\/&,]/.test(cleaned) ? [cleaned] : cleaned.split(' ')
    setNc({ fname: isBilling ? '' : (parts[0] || ''), lname: isBilling ? '' : parts.slice(1).join(' '), phone: value.phone || '', email: value.email || '', artist: value.artist || '', company: isBilling ? cleaned : '' })
    setDupe(null); setDupeDismissed(null)
    setPendingLead(null)
    setNewCard(true); setShowClientDD(false)
  }

  // ── A LEAD WITH NO ACCOUNT YET (Eli, 2026-12-21) ─────────────────────────
  // "it just pulls the notes if its not a client account yet." Picking the
  // lead opens the SAME new-client card, already filled from the lead, so the
  // account is a check-and-save and not typing. The card's own "Looks like…"
  // duplicate catch still runs, so a lead whose phone is already on file ends
  // up on that existing client. The host pulls the notes (onLeadPick).
  function pickLead(l: OpenLead) {
    const billing = l.billing === 'Billing'
    if (billing !== isBilling) onChange({ payment_type: billing ? 'billing' : 'COD' })
    setNc({
      fname: l.fname || '', lname: l.lname || '',
      phone: l.phone || value.phone || '', email: l.email || value.email || '',
      artist: l.artist_name || value.artist || '',
      company: billing ? (l.label || l.company || '') : '',
    })
    setDupe(null); setDupeDismissed(null)
    setPendingLead(l)
    setNewCard(true); setShowClientDD(false)
    onLeadPick?.(l)
  }

  /** The lead now has an account — write it on the lead so the CRM shows it. */
  async function tieLeadToClient(clientId: string) {
    if (!pendingLead) return
    const { error } = await supabase.from('leads').update({ client_id: clientId }).eq('id', pendingLead.id).is('client_id', null)
    dbResult('Linking the lead to the client', error)
    setPendingLead(null)
  }

  const digits = (x: string) => x.replace(/\D/g, '')
  const ncNameOk = isBilling ? !!nc.company.trim() : (!!nc.fname.trim() && !!nc.lname.trim() && !/[\/&,]/.test(nc.fname + nc.lname))
  const ncContactOk = digits(nc.phone).length >= 7 || /\S+@\S+\.\S+/.test(nc.email.trim())
  const ncValid = ncNameOk && ncContactOk && (!dupe || dupeDismissed === dupe.id)

  // LOOKS LIKE… — the duplicate catch. Same phone or email anywhere on file
  // is a hard match; same first name with a last name within one letter is
  // a soft one. Either must be answered (Use / No, different person).
  useEffect(() => {
    if (!newCard) return
    const ph = digits(nc.phone); const em = nc.email.trim().toLowerCase()
    const fn = nc.fname.trim().toLowerCase(); const ln = nc.lname.trim().toLowerCase()
    if (ph.length < 7 && !em && (!fn || !ln)) { setDupe(null); return }
    const t = setTimeout(async () => {
      const ors: string[] = []
      if (em) ors.push(`email.ilike.${em}`)
      if (fn) ors.push(`fname.ilike.${fn}`)
      if (isBilling && nc.company.trim()) ors.push(`name.ilike.%${nc.company.trim()}%`)
      const { data } = ors.length ? await supabase.from('clients').select('id, type, name, fname, lname, email, phone').or(ors.join(',')).limit(50) : { data: [] as any[] }
      const rows = (data ?? []) as any[]
      const lev1 = (a: string, b: string) => {
        if (a === b) return true
        if (Math.abs(a.length - b.length) > 1) return false
        let i = 0, j = 0, edits = 0
        while (i < a.length && j < b.length) {
          if (a[i] === b[j]) { i++; j++; continue }
          if (++edits > 1) return false
          if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++ }
        }
        return edits + (a.length - i) + (b.length - j) <= 1
      }
      let hit: typeof dupe = null
      for (const r of rows) {
        const rph = digits(r.phone || ''); const rem = (r.email || '').toLowerCase()
        const rfn = (r.fname || '').toLowerCase(); const rln = (r.lname || '').toLowerCase()
        const name = r.type === 'label' ? r.name : `${r.fname || ''} ${r.lname || ''}`.trim() || r.name
        const sub = `${r.type === 'label' ? 'Label' : 'COD'}${r.phone ? ` · ${r.phone}` : ''}${r.email ? ` · ${r.email}` : ''}`
        if ((ph.length >= 7 && rph && rph.slice(-7) === ph.slice(-7)) || (em && rem === em)) { hit = { id: r.id, name, sub, hard: true }; break }
        if (fn && ln && rfn === fn && lev1(rln, ln)) hit = hit ?? { id: r.id, name, sub, hard: false }
        if (isBilling && nc.company.trim() && r.type === 'label' && lev1((r.name || '').toLowerCase(), nc.company.trim().toLowerCase())) hit = hit ?? { id: r.id, name, sub, hard: false }
      }
      setDupe(hit)
    }, 250)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newCard, nc.fname, nc.lname, nc.phone, nc.email, nc.company])

  async function useDupe() {
    if (!dupe) return
    const { data } = await supabase.from('clients').select('id,type,name,fname,lname,email,phone,artists,srs_client').eq('id', dupe.id).limit(1)
    const r = data?.[0]
    if (!r) return
    setNewCard(false)
    await tieLeadToClient(r.id)
    await applyClientAutofill({ id: r.id, label: dupe.name, sub: '', isLabel: r.type === 'label', record: r })
  }

  async function createClientFromCard() {
    if (!ncValid || ncBusy) return
    setNcBusy(true)
    const fname = nc.fname.trim(); const lname = nc.lname.trim()
    const name = isBilling ? nc.company.trim() : `${fname} ${lname}`.trim()
    const { data, error } = await supabase.from('clients').insert({
      id: crypto.randomUUID(),
      type: isBilling ? 'label' : 'individual',
      name,
      fname: fname || null,
      lname: lname || null,
      email: nc.email.trim() || null,
      phone: nc.phone.trim() || null,
      artists: nc.artist.trim() ? [nc.artist.trim()] : [],
      created_at: new Date().toISOString(),
      ...(pendingLead ? { source_lead_id: pendingLead.id } : {}),
    }).select().single()
    setNcBusy(false)
    if (!dbResult('Creating client', error) || !data) return
    await tieLeadToClient(data.id)
    onChange(isBilling
      ? { client_db_id: data.id, label: name, client_name: `${fname} ${lname}`.trim(), ordered_by: `${fname} ${lname}`.trim(), phone: nc.phone.trim() || value.phone, email: nc.email.trim() || value.email, artist: nc.artist.trim() || value.artist }
      : { client_db_id: data.id, client_name: name, phone: nc.phone.trim() || value.phone, email: nc.email.trim() || value.email, artist: nc.artist.trim() || value.artist })
    setNewCard(false)
    setSearchQuery('')
    setShowClientDD(false)
    setClientHighlight(-1)
  }

  /** "Put on file" for a record that has a name but no profile (old sessions, quick holds). */
  function putOnFile() {
    openNewCard(isBilling ? (value.label || value.client_name) : value.client_name)
  }

  function clearClient() {
    onChange({ client_name: '', artist: '', label: '', ordered_by: '', phone: '', email: '', client_db_id: null, anr_contact_id: null, anr_admin_contact_id: null })
    setClientArtists([]); setLabelContacts([]); setLabelAdminContacts([])
    setAnrQuery(''); setAnrContact(null); setAnrEmail(''); setAnrPhone('')
    setAdminQuery(''); setAdminContact(null); setAdminEmail(''); setAdminPhone('')
    setSearchQuery('')
  }

  function handleClientFieldEdit(fieldKey: string, val: string) {
    if (fieldKey === 'email') set('email', val)
    else if (fieldKey === 'phone') set('phone', val)
  }

  const nameColor = 'var(--c-fg)'
  const badgeLabel = isBilling ? 'LABEL/BILLING' : 'COD'

  // ── FIX THE NAME IN PLACE (Eli, 2026-09-14, WO-1184: "Julia Calvo-Junkin"
  // typed as a label while the database is still being filled — "I need to
  // fix it without deleting the booking"). The ✕ was the only edit, and it
  // meant clear-and-search, which for a misspelled NEW client offered to
  // create a second profile with the right spelling next to the wrong one.
  //
  // The pencil edits the hero name where it sits. Linked to a profile → the
  // PROFILE is renamed and propagateClientRename carries it to every booking,
  // lead and work order that points at it (the same path as the CRM). Not
  // linked → the name is saved as a new profile and this record is linked to
  // it, so the next booking autofills. Either way the value on THIS surface
  // changes too, and the WO's own save/projection writes it onto its cards.
  const [editingName, setEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState('')
  const [nameBusy, setNameBusy] = useState(false)
  const heroField: 'label' | 'client_name' = isBilling ? 'label' : 'client_name'
  function startEditName() {
    setNameDraft((isBilling ? value.label : value.client_name) || '')
    setEditingName(true)
  }
  async function saveName() {
    const q = nameDraft.trim()
    if (!q || nameBusy) { setEditingName(false); return }
    setNameBusy(true)
    try {
      if (value.client_db_id) {
        const { data: curRows, error: readErr } = await supabase.from('clients').select('*').eq('id', value.client_db_id).limit(1)
        const cur = curRows?.[0]
        if (!dbResult('Loading client', readErr) || !cur) return
        const parts = q.split(/\s+/).filter(Boolean)
        const fields: Partial<Client> = cur.type === 'label'
          ? { name: q }
          : { name: q, fname: parts[0] || null, lname: parts.slice(1).join(' ') || null }
        const { error } = await supabase.from('clients').update(fields).eq('id', cur.id)
        if (!dbResult('Renaming client', error)) return
        await propagateClientRename({ ...(cur as Client), ...fields } as Client, fields)
      } else {
        // NOT LINKED: the name goes onto this record, and the profile is
        // made through the card (2026-09-18) — never a bare-name insert,
        // which is exactly the "mike" profile this work stamps out.
        onChange({ [heroField]: q } as Partial<ClientPanelValue>)
        setEditingName(false)
        openNewCard(q)
        return
      }
      onChange({ [heroField]: q } as Partial<ClientPanelValue>)
      setEditingName(false)
    } finally {
      setNameBusy(false)
    }
  }
  // LABEL IS HERO in the wide card. In the stack card the hero has always been
  // the person (A&R) with the label as a sub-line; on the work order the payer
  // is the label, so the two swap. COD is unaffected — there is no label, the
  // person IS the client either way.
  const displayName = wide
    ? (isBilling ? (value.label || value.client_name) : value.client_name)
    : (isBilling ? (value.client_name || value.label) : value.client_name)
  const subName = wide ? '' : value.label
  // Icon actions for the wide card. Same hrefs, same guards — a third of the
  // width. Kept as <a> so long-press / right-click still offer the address.
  const iconAct = (color: string, active: boolean): React.CSSProperties => ({
    padding: '1px 4px', borderRadius: 3, background: 'transparent', color,
    fontSize: 11, lineHeight: 1.2, textDecoration: 'none',
    opacity: active ? 1 : 0.25, cursor: active ? 'pointer' : 'default',
  })

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
      <div style={{ fontSize: 9, color: 'var(--c-fg-3)', letterSpacing: '0.08em', textTransform: 'uppercase', fontFamily: "'Archivo Black', sans-serif", fontWeight: 700 }}>Client</div>

      {/* SRS + COD / Label-Billing toggle row */}
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8 }}>
        {/* SRS is a FLAG, not one of the payment options — it stays its own
            control rather than joining the housing beside it, because a housing
            means "pick one of these" and SRS is orthogonal to COD/Billing.
            Two controls side by side is fine; §8 bars raised INSIDE raised. */}
        {/* Tiny on the wide (admin WO) layout — Eli, 2026-08-18: "i put those
            back just dont like how it is so big." Stack layout keeps the
            full-size segs. */}
        <div className={wide ? 'c-seg c-seg-tiny' : 'c-seg'}>
          <button
            type="button"
            disabled={readOnly}
            className={value.is_srs ? 'c-on c-fill-hot' : ''}
            onClick={() => { if (readOnly) return; if (!value.is_srs) setShowSrsModal(true); else set('is_srs', false) }}
            style={{ padding: wide ? '4px 14px' : '6px 18px', cursor: readOnly ? 'default' : 'pointer' }}
          >SRS</button>
        </div>

        {/* ONE housing (§8) — was a flat box holding two flat buttons, which read
            as neither a control nor a container. Selected segment presses in. */}
        <div className={wide ? 'c-seg c-seg-tiny' : 'c-seg'}>
          {(['COD', 'billing'] as const).map(m => (
            <button
              key={m}
              type="button"
              disabled={readOnly}
              className={value.payment_type === m ? 'c-on' : ''}
              onClick={() => { if (readOnly) return; if (m !== value.payment_type) clearClient(); set('payment_type', m) }}
              style={{ padding: wide ? '4px 16px' : '6px 22px', cursor: readOnly ? 'default' : 'pointer' }}
            >{m === 'COD' ? 'COD' : 'Label/Billing'}</button>
          ))}
        </div>
      </div>

      {/* SRS referral modal. Was a translucent var(--c-wash) card with no
          frame, so the WO bled through it (Eli, 2026-10-01). Now the standard
          c-modal, closes on backdrop, and only offers "Apply to profile" when
          a client is on file — before, that button silently did nothing. */}
      {showSrsModal && (
        <div className="c-modal-backdrop" style={{ zIndex: 200 }} onClick={() => setShowSrsModal(false)}>
          <div className="c-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 400 }}>
            <div className="c-arch" style={{ fontSize: 15, marginBottom: 6 }}>SRS referral</div>
            <div style={{ fontSize: 12.5, opacity: 0.7, lineHeight: 1.55, marginBottom: 18 }}>
              {value.client_db_id
                ? 'Flag just this session, or the client’s profile too so every future booking is SRS automatically?'
                : 'Flag this session as SRS. (Put the client on file to flag all their future bookings.)'}
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button type="button" className="c-bact" onClick={() => setShowSrsModal(false)} style={{ marginRight: 'auto' }}>Cancel</button>
              <button type="button" className="c-bact" onClick={() => { set('is_srs', true); setShowSrsModal(false) }}>Just this session</button>
              {value.client_db_id && (
                <button type="button" className="c-bact"
                  style={{ background: 'var(--c-st-hot)', color: '#fff', border: 'none' }}
                  onClick={async () => {
                    set('is_srs', true)
                    const { error } = await supabase.from('clients').update({ srs_client: true }).eq('id', value.client_db_id!)
                    dbResult('Flagging the client as SRS', error)
                    setShowSrsModal(false)
                  }}>Every session for this client</button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Search input — shown when no client attached */}
      {!hasClient && !readOnly && !newCard && (
        <div style={{ position: 'relative' }}>
          <input
            placeholder={isBilling ? 'Search client, A&R, or artist…' : 'Search client name…'}
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            onFocus={() => searchQuery.trim().length >= 2 && setShowClientDD(true)}
            onBlur={() => setTimeout(() => setShowClientDD(false), 150)}
            onKeyDown={e => {
              if (!showClientDD) return
              if (e.key === 'ArrowDown') { e.preventDefault(); setClientHighlight(h => Math.min(h + 1, clientSuggestions.length - 1)) }
              if (e.key === 'ArrowUp') { e.preventDefault(); setClientHighlight(h => Math.max(h - 1, 0)) }
              if (e.key === 'Enter') { e.preventDefault(); const pick = clientHighlight >= 0 ? clientSuggestions[clientHighlight] : clientSuggestions.find(x => x.exact); if (pick) applyClientAutofill(pick) }
              if (e.key === 'Escape') setShowClientDD(false)
            }}
            className="c-input c-inset2"
            autoComplete="off"
          />
          {showClientDD && (clientSuggestions.length > 0 || searchQuery.trim().length >= 2) && (
            <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 50, background: 'var(--c-bg)', borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,0.45)', overflow: 'hidden', marginTop: 2 }}>
              {/* RESULTS YOU CAN RECOGNISE (2026-09-18): type, a phone or
                  email tail, sessions on file and the last one — enough to
                  know it's THAT Mike. The header says these are on file. */}
              {clientSuggestions.length > 0 && (
                <div style={{ fontSize: 8, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--c-fg-3)', padding: '8px 12px 3px', fontFamily: 'Inter' }}>
                  On file · {clientSuggestions.length} {clientSuggestions.length === 1 ? 'match' : 'matches'}
                </div>
              )}
              {clientSuggestions.map((s, i) => {
                const r = s.record
                const h = clientHistory[s.id]
                const tail = r._anrPhone || r._anrEmail || r.phone || r.email || ''
                const tailShort = tail.includes('@') ? tail.replace(/^(.{3}).*(@.*)$/, '$1···$2') : tail.replace(/\D/g, '').replace(/^(\d{3})\d*(\d{4})$/, '($1) ··· $2')
                const last = h?.last ? new Date(h.last + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: h.last.slice(0, 4) === String(new Date().getFullYear()) ? undefined : 'numeric' }) : null
                const meta = [
                  r._artistMatch ? 'Artist' : (s.isLabel ? 'Label' : 'COD'),
                  s.sub && s.sub !== s.label ? s.sub : null,
                  tailShort || null,
                  h ? (h.n === 0 ? 'no sessions yet' : `${h.n} ${h.n === 1 ? 'session' : 'sessions'}${last ? ` · last ${last}` : ''}`) : null,
                ].filter(Boolean).join(' · ')
                return (
                  <div key={i} onMouseDown={() => applyClientAutofill(s)} style={{ padding: '7px 12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10, background: i === clientHighlight ? 'var(--c-wash)' : 'transparent' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 12, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-fg)', display: 'flex', alignItems: 'center', gap: 6 }}>
                        {s.label}
                        {s.exact && <span style={{ fontSize: 8, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--c-st-booked)' }}>✓ on file</span>}
                      </div>
                      <div style={{ fontSize: 9.5, fontFamily: 'Inter', color: 'var(--c-fg-3)', marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{meta}</div>
                    </div>
                    {leadSearch && clientOpenLeads[s.id] && (
                      <span style={{ fontSize: 8, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', padding: '3px 7px', borderRadius: 99, background: 'var(--c-st-warm)', color: 'var(--c-chip-ink)', flexShrink: 0, fontFamily: 'Inter', whiteSpace: 'nowrap' }}>
                        {clientOpenLeads[s.id].n > 1 ? `${clientOpenLeads[s.id].n} open leads` : `Open lead${clientOpenLeads[s.id].date ? ` · for ${leadShortDate(clientOpenLeads[s.id].date)}` : ''}`}
                      </span>
                    )}
                    <span style={{ fontSize: 8, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', padding: '3px 7px', borderRadius: 99, background: s.isLabel ? 'var(--c-st-cold)' : 'var(--c-wash2)', color: s.isLabel ? 'var(--c-chip-ink)' : 'var(--c-fg-2)', flexShrink: 0, fontFamily: 'Inter' }}>{s.isLabel ? 'Label' : 'COD'}</span>
                  </div>
                )
              })}
              {/* LEADS, NO ACCOUNT YET (Eli, 2026-12-21). Open CRM leads that
                  were never turned into a client. Picking one opens the
                  new-client card filled from the lead and pulls its notes. */}
              {leadSearch && leadSuggestions.length > 0 && (
                <div style={{ fontSize: 8, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--c-fg-3)', padding: '8px 12px 3px', fontFamily: 'Inter', borderTop: clientSuggestions.length ? '1px solid var(--c-wash2)' : 'none' }}>
                  Leads · no account yet
                </div>
              )}
              {leadSearch && leadSuggestions.map(l => {
                const ph = (l.phone || '').replace(/\D/g, '').replace(/^(\d{3})\d*(\d{4})$/, '($1) ··· $2')
                const meta = [
                  ph || null,
                  `inquiry ${leadShortDate(l.created_at)}`,
                  l.session_date ? `for ${leadShortDate(l.session_date)}` : null,
                  l.artist_name || null,
                ].filter(Boolean).join(' · ')
                const ink = l.status === 'hot' ? 'var(--c-st-hot)' : l.status === 'warm' ? 'var(--c-st-warm)' : null
                return (
                  <div key={`lead-${l.id}`} onMouseDown={e => { e.preventDefault(); pickLead(l) }} style={{ padding: '7px 12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10 }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'var(--c-wash)')} onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 12, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-fg)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{leadDisplayName(l)}</div>
                      <div style={{ fontSize: 9.5, fontFamily: 'Inter', color: 'var(--c-fg-3)', marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{meta}</div>
                    </div>
                    <span style={{ fontSize: 8, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', padding: '3px 7px', borderRadius: 99, background: ink || 'transparent', color: ink ? 'var(--c-chip-ink)' : 'var(--c-fg-3)', boxShadow: ink ? 'none' : 'inset 0 0 0 1px var(--c-wash2)', flexShrink: 0, fontFamily: 'Inter' }}>{l.status === 'uncontacted' ? 'New' : l.status}</span>
                  </div>
                )
              })}
              {/* The way out of the dead end — now a CARD, never a one-tap
                  create (2026-09-18). Skipped only when a suggestion already
                  matches the typed name exactly. */}
              {searchQuery.trim().length >= 2
                && !clientSuggestions.some(s => s.exact)
                && (
                <div
                  onMouseDown={e => { e.preventDefault(); openNewCard(searchQuery) }}
                  style={{ padding: '9px 12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10, borderTop: clientSuggestions.length ? '1px solid var(--c-wash2)' : 'none', background: 'color-mix(in srgb, var(--c-st-booked) 8%, transparent)' }}
                >
                  <span style={{ width: 24, height: 24, borderRadius: 99, background: 'var(--c-st-booked)', color: 'var(--c-chip-ink)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, fontWeight: 800, flexShrink: 0 }}>+</span>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 11.5, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-st-booked)' }}>
                      {clientSuggestions.length ? 'Not one of these? ' : ''}Add a new {isBilling ? 'label' : 'client'}: &ldquo;{searchQuery.trim()}&rdquo;
                    </span>
                    <span style={{ display: 'block', fontSize: 9.5, fontFamily: 'Inter', color: 'var(--c-fg-3)' }}>Opens a short card — name, phone or email. Takes 20 seconds.</span>
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* THE NEW-CLIENT CARD (2026-09-18) */}
      {newCard && !readOnly && (() => {
        const fl: React.CSSProperties = { fontSize: 8, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--c-fg-3)', marginBottom: 3, display: 'block' }
        const req = <span style={{ fontWeight: 600, letterSpacing: '0.02em', textTransform: 'none', color: 'var(--c-st-warm)' }}> · required</span>
        const fi = (ok: boolean | null): React.CSSProperties => ({
          width: '100%', background: 'var(--c-wash2)', borderRadius: 99, padding: '8px 12px', fontSize: 12, fontFamily: 'Inter', color: 'var(--c-fg)', border: 'none', outline: 'none', minHeight: 32,
          boxShadow: ok === false ? 'inset 0 0 0 1.5px var(--c-st-hot)' : ok ? 'inset 0 0 0 1.5px color-mix(in srgb, var(--c-st-booked) 60%, transparent)' : 'none',
        })
        const two: React.CSSProperties = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }
        const hint = !ncNameOk
          ? (isBilling ? 'Needs the label or company name' : /[\/&,]/.test(nc.fname + nc.lname) ? 'One person per client — add the other separately' : 'Needs a first and last name')
          : !ncContactOk ? 'Needs a phone or an email'
          : dupe && dupeDismissed !== dupe.id ? 'Answer the question above first'
          : 'Creates the profile and links this session'
        return (
          <div style={{ background: 'var(--c-wash)', borderRadius: 12, padding: '12px 14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <span style={{ fontFamily: "'Archivo Black', sans-serif", fontSize: 13 }}>New {isBilling ? 'label' : 'client'}{pendingLead ? ' · check and save' : ''}</span>
              {pendingLead && <span style={{ fontSize: 10, fontFamily: "'DM Mono', monospace", fontWeight: 600, color: 'var(--c-st-booked)', whiteSpace: 'nowrap' }}>From CRM lead · {leadShortDate(pendingLead.created_at)}</span>}
              <button type="button" onClick={() => { setNewCard(false); if (pendingLead) { setPendingLead(null); onLeadPick?.(null) } }} style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-3)', textDecoration: 'underline' }}>← back to search</button>
            </div>
            {isBilling && (
              <div style={{ marginBottom: 8 }}>
                <label style={fl}>Label / company{req}</label>
                <input autoFocus value={nc.company} onChange={e => setNc(v => ({ ...v, company: e.target.value }))} placeholder="Company name" style={fi(nc.company.trim() ? true : null)} />
              </div>
            )}
            <div style={two}>
              <div>
                <label style={fl}>{isBilling ? 'A&R first name' : 'First name'}{!isBilling && req}</label>
                <input autoFocus={!isBilling} value={nc.fname} onChange={e => setNc(v => ({ ...v, fname: e.target.value }))} placeholder="First" style={fi(nc.fname.trim() ? (/[\/&,]/.test(nc.fname) ? false : true) : (isBilling ? null : false))} />
              </div>
              <div>
                <label style={fl}>{isBilling ? 'A&R last name' : 'Last name'}{!isBilling && req}</label>
                <input value={nc.lname} onChange={e => setNc(v => ({ ...v, lname: e.target.value }))} placeholder="Last" style={fi(nc.lname.trim() ? true : (isBilling ? null : false))} />
              </div>
            </div>
            {dupe && dupeDismissed !== dupe.id && (
              <div style={{ display: 'flex', gap: 9, alignItems: 'flex-start', background: 'color-mix(in srgb, var(--c-st-warm) 14%, transparent)', border: '1px solid color-mix(in srgb, var(--c-st-warm) 45%, transparent)', borderRadius: 10, padding: '9px 11px', margin: '2px 0 10px', fontSize: 11, fontFamily: 'Inter', lineHeight: 1.45 }}>
                <span style={{ width: 18, height: 18, borderRadius: 99, background: 'var(--c-st-warm)', color: 'var(--c-chip-ink)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 11, flexShrink: 0 }}>!</span>
                <div>
                  <b style={{ display: 'block' }}>Looks like {dupe.name} is already on file</b>
                  <span style={{ color: 'var(--c-fg-2)' }}>{dupe.sub}{dupe.hard ? ' — same phone or email.' : '.'} Same {isBilling ? 'label' : 'person'}?</span>
                  <div style={{ marginTop: 6, display: 'flex', gap: 10, alignItems: 'center' }}>
                    <button type="button" onClick={useDupe} style={{ fontSize: 9, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', background: 'var(--c-fg)', color: 'var(--c-bg)', border: 'none', borderRadius: 99, padding: '5px 11px', cursor: 'pointer', fontFamily: 'Inter' }}>Use {dupe.name}</button>
                    <button type="button" onClick={() => setDupeDismissed(dupe.id)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 9.5, fontWeight: 700, color: 'var(--c-fg-3)', textDecoration: 'underline', fontFamily: 'Inter' }}>No, different {isBilling ? 'label' : 'person'}</button>
                  </div>
                </div>
              </div>
            )}
            <div style={two}>
              <div>
                <label style={fl}>Phone</label>
                <input value={nc.phone} onChange={e => setNc(v => ({ ...v, phone: e.target.value }))} placeholder="(310) 555-0100" inputMode="tel" style={fi(digits(nc.phone).length >= 7 ? true : null)} />
              </div>
              <div>
                <label style={fl}>Email</label>
                <input value={nc.email} onChange={e => setNc(v => ({ ...v, email: e.target.value }))} placeholder="name@email.com" inputMode="email" style={fi(/\S+@\S+\.\S+/.test(nc.email.trim()) ? true : null)} />
              </div>
            </div>
            <div style={{ ...two, marginBottom: 2 }}>
              <div>
                <label style={fl}>Artist / project</label>
                <input value={nc.artist} onChange={e => setNc(v => ({ ...v, artist: e.target.value }))} placeholder="—" style={fi(null)} />
              </div>
              <div>
                <label style={fl}>Type</label>
                <div style={{ ...fi(null), color: 'var(--c-fg-2)' }}>{isBilling ? 'Label / Billing' : 'COD'}</div>
              </div>
            </div>
            {!ncContactOk && <div style={{ fontSize: 9.5, fontFamily: 'Inter', color: 'var(--c-st-warm)', marginTop: 2 }}>Phone or email — one of the two is required.</div>}
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 10, flexWrap: 'wrap' }}>
              <button
                type="button" onClick={createClientFromCard} disabled={!ncValid || ncBusy}
                style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: '0.04em', textTransform: 'uppercase', padding: '9px 16px', borderRadius: 99, background: 'var(--c-fg)', color: 'var(--c-bg)', border: 'none', cursor: ncValid ? 'pointer' : 'default', opacity: ncValid ? 1 : 0.35, fontFamily: 'Inter' }}
              >{ncBusy ? 'Adding…' : ncValid ? `Add ${isBilling ? 'label' : 'client'} & use` : `Add ${isBilling ? 'label' : 'client'}`}</button>
              <span style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-3)' }}>{hint}</span>
            </div>
          </div>
        )
      })()}

      {/* Client card — shown when a client is attached */}
      {hasClient && !newCard && (
        <div style={{ background: 'var(--c-wash)', borderRadius: 8, overflow: 'hidden' }}>
          {/* Card header */}
          <div style={{ padding: '12px 14px 10px' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                {editingName ? (
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    <input
                      autoFocus
                      value={nameDraft}
                      onChange={e => setNameDraft(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') saveName(); if (e.key === 'Escape') setEditingName(false) }}
                      className="c-input c-inset2"
                      style={{ fontFamily: "'Archivo Black', sans-serif", fontSize: 14, flex: 1, minWidth: 160 }}
                    />
                    <button type="button" onClick={saveName} disabled={nameBusy} className="c-control c-pill c-fill-booked c-raised-chip" style={{ fontSize: 10 }}>{nameBusy ? 'Saving…' : 'Save'}</button>
                    <button type="button" onClick={() => setEditingName(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-3)', textDecoration: 'underline' }}>Cancel</button>
                    <span style={{ width: '100%', fontSize: 9.5, fontFamily: 'Inter', color: 'var(--c-fg-3)' }}>
                      {value.client_db_id ? 'Renames the client profile — every session, lead and work order linked to it updates.' : 'Fixes the name here, then opens the card to put it on file.'}
                    </span>
                  </div>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                    <div style={{ fontFamily: "'Archivo Black', sans-serif", fontSize: wide ? 15 : 17, lineHeight: 1.2, color: nameColor, wordBreak: 'break-word' }}>{displayName}</div>
                    {!readOnly && (
                      <button type="button" onClick={startEditName} title="Fix this name — on the profile and everywhere it's used" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 11, color: 'var(--c-fg-3)', padding: '0 2px' }}>✎</button>
                    )}
                  </div>
                )}
                {subName && subName !== displayName && (
                  <div style={{ fontSize: 12, fontFamily: 'Inter', color: nameColor, marginTop: 3, opacity: 0.75 }}>{subName}</div>
                )}
                {/* ON FILE, OR JUST A NAME (2026-09-18) — the line that says
                    whether this record is tied to a profile. A bare name
                    (old sessions, quick holds) wears the warm chip and a
                    one-tap "Put on file" that opens the card pre-filled. */}
                {value.client_db_id ? (
                  <div style={{ fontSize: 10, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-st-booked)', marginTop: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ width: 12, height: 12, borderRadius: 99, background: 'var(--c-st-booked)', color: 'var(--c-chip-ink)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 8, fontWeight: 900 }}>✓</span>
                    On file{linkedHistory?.since ? ` · since ${new Date(linkedHistory.since).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}` : ''}{linkedHistory ? ` · ${linkedHistory.n} ${linkedHistory.n === 1 ? 'session' : 'sessions'}` : ''}
                  </div>
                ) : (
                  <div style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 10, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-st-warm)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 12, height: 12, borderRadius: 99, background: 'var(--c-st-warm)', color: 'var(--c-chip-ink)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 8, fontWeight: 900 }}>!</span>
                      Not on file — just a name
                    </span>
                    {!readOnly && (
                      <button type="button" onClick={putOnFile} style={{ fontSize: 9, fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase', background: 'var(--c-st-warm)', color: 'var(--c-chip-ink)', border: 'none', borderRadius: 99, padding: '4px 9px', cursor: 'pointer', fontFamily: 'Inter' }}>Put on file →</button>
                    )}
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <span style={{ fontSize: 8, fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, letterSpacing: '0.12em', padding: '3px 7px', borderRadius: 3, marginTop: 2, background: 'rgba(139,144,168,0.12)', color: 'var(--c-fg-2)' }}>{badgeLabel}</span>
                {!readOnly && (
                  <button type="button" onClick={clearClient} title="Change client" style={{ background: 'transparent', color: 'var(--c-fg-3)', borderRadius: 3, cursor: 'pointer', fontSize: 11, lineHeight: 1, padding: '3px 6px', marginTop: 2 }}>✕</button>
                )}
              </div>
            </div>
          </div>

          {/* Card fields */}
          <div style={{ padding: '10px 14px 12px' }}>
            {(() => {
              /* Artist — rendered for BOTH branches (COD gained it 2026-08-24:
                 "theres no place for the artist name on the WO for COD" — the
                 field, roster dropdown and add-to-roster all already worked,
                 only the COD card never showed them).
                 AN INPUT'S WIDTH IS A CLAIM ABOUT ITS CONTENT (mock ruling).
                 Full-width here made a six-letter artist name sit at the left
                 end of a runway. In the wide card the label goes inline and
                 the well is sized from the value, with a floor so an empty
                 one is still an obvious target. */
              const artistField = (
                <div style={wide
                  ? { marginBottom: 9, position: 'relative', display: 'flex', alignItems: 'center', gap: 8 }
                  : { marginBottom: 8, position: 'relative' }}>
                  <div style={{ fontSize: 9, fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--c-fg-3)', marginBottom: wide ? 0 : 2, flexShrink: 0 }}>Artist</div>
                  <input
                    value={value.artist} disabled={readOnly}
                    onChange={e => { set('artist', e.target.value); setShowArtistDD(true) }}
                    onFocus={() => setShowArtistDD(true)}
                    onBlur={() => setTimeout(() => setShowArtistDD(false), 150)}
                    placeholder="—"
                    className="c-tin" style={wide
                      ? { width: `${Math.min(26, Math.max(7, (value.artist || '').length + 2))}ch`, maxWidth: '100%', background: 'var(--c-wash2)', borderRadius: 8, outline: 'none', color: 'var(--c-fg)', fontFamily: 'Inter', fontSize: 12, padding: '4px 9px', lineHeight: 1.4 }
                      : { width: '100%', background: 'transparent', outline: 'none', color: 'var(--c-fg)', fontFamily: 'Inter', fontSize: 13.5, padding: '2px 0', lineHeight: 1.5 }}
                  />
                  {showArtistDD && !readOnly && (artistPool.filter(a => !value.artist || a.toLowerCase().includes(value.artist.toLowerCase())).length > 0 || value.artist.trim().length >= 2) && (
                    <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 200, background: 'var(--c-bg)', borderRadius: 6, boxShadow: '0 8px 24px rgba(0,0,0,0.4)', overflow: 'hidden', marginTop: 2 }}>
                      {artistPool.filter(a => !value.artist || a.toLowerCase().includes(value.artist.toLowerCase())).map((a, i) => (
                        <div key={i} onMouseDown={e => { e.preventDefault(); set('artist', a); setShowArtistDD(false) }} style={{ padding: '7px 10px', cursor: 'pointer', fontSize: 11, fontFamily: 'Inter', color: 'var(--c-fg)' }}
                          onMouseEnter={e => (e.currentTarget.style.background = 'var(--c-wash)')} onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>{a}</div>
                      ))}
                      {value.artist.trim().length >= 2 && !artistPool.some(a => a.toLowerCase() === value.artist.trim().toLowerCase()) && value.client_db_id && (() => {
                        const clientId = value.client_db_id
                        return (
                          <div onMouseDown={async e => { e.preventDefault(); const updated = await addArtistToLabel(clientId, value.artist.trim(), clientArtists); setClientArtists(updated); setShowArtistDD(false) }} style={{ padding: '7px 10px', cursor: 'pointer', color: 'var(--c-fg)', fontSize: 11, fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, letterSpacing: '0.05em', display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span style={{ fontSize: 14, lineHeight: 1 }}>+</span> Don&apos;t see this artist? Add &ldquo;{value.artist.trim()}&rdquo;
                          </div>
                        )
                      })()}
                    </div>
                  )}
                </div>
              )
              return isBilling ? (
              <>
                {artistField}

                {/* A&R + ADMIN, SIDE BY SIDE in the wide card (mock ruling) —
                    the two people on a label job are one comparison, not two
                    stacked sections, and stacking them is what pushed the card
                    past the height the words column can spend on it. */}
                <div style={wide ? { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, alignItems: 'start' } : undefined}>
                {/* A&R */}
                {(() => {
                  const cInpStyle: React.CSSProperties = wide
                    ? { flex: 1, minWidth: 0, background: 'transparent', outline: 'none', color: 'var(--c-fg-2)', fontFamily: 'Inter', fontSize: 10, padding: '1px 0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }
                    : { flex: 1, background: 'transparent', outline: 'none', color: 'var(--c-fg)', fontFamily: 'Inter', fontSize: 12, padding: '2px 0' }
                  const aBtnStyle = (color: string, active: boolean): React.CSSProperties => ({ padding: '2px 7px', borderRadius: 3, background: 'transparent', color, fontFamily: 'Inter', fontSize: 10, textDecoration: 'none', opacity: active ? 1 : 0.3, cursor: active ? 'pointer' : 'default', whiteSpace: 'nowrap' })
                  const anrPh = anrPhone.replace(/\D/g, '')
                  return (
                    <div style={wide ? { minWidth: 0 } : { marginBottom: 10 }}>
                      <div style={{ fontSize: 9, fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--c-fg-3)', marginBottom: 2 }}>A&amp;R</div>
                      <div style={wide ? { position: 'relative', display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 } : { position: 'relative' }}>
                        <input value={anrQuery} disabled={readOnly}
                          onChange={e => { setAnrQuery(e.target.value); set('ordered_by', e.target.value); set('anr_contact_id', null); setAnrContact(null); setShowAnrDD(true) }}
                          onFocus={() => setShowAnrDD(true)}
                          onBlur={() => { setTimeout(() => setShowAnrDD(false), 150); set('ordered_by', anrQuery) }}
                          placeholder="—"
                          className="c-tin" style={wide
                            ? { minWidth: 0, flex: 1, background: 'transparent', outline: 'none', color: 'var(--c-fg)', fontFamily: 'Inter', fontSize: 12, fontWeight: 600, padding: '2px 0', lineHeight: 1.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }
                            : { width: '100%', background: 'transparent', outline: 'none', color: 'var(--c-fg)', fontFamily: 'Inter', fontSize: 13.5, padding: '2px 0', lineHeight: 1.5 }}
                        />
                        {/* Icon actions beside the NAME (mock ruling) — the
                            full words "Email · Call · Text" cannot ride beside a
                            field in a half-width column without wrapping the
                            card, and the card must never wrap. Same three links,
                            same guards, same hrefs. */}
                        {wide && (
                          <span style={{ marginLeft: 'auto', flexShrink: 0, display: 'flex', alignItems: 'center', gap: 1, whiteSpace: 'nowrap' }}>
                            <a href={anrEmail ? `mailto:${anrEmail}` : undefined} onClick={!anrEmail ? e => e.preventDefault() : undefined} title={anrEmail || 'No email'} aria-label="Email" style={iconAct('var(--c-st-booked)', !!anrEmail)}>✉</a>
                            <a href={anrPh ? `tel:${anrPh}` : undefined} onClick={!anrPh ? e => e.preventDefault() : undefined} title={anrPhone || 'No phone'} aria-label="Call" style={iconAct('var(--c-st-booked)', !!anrPh)}>☎</a>
                            <a href={anrPh ? `sms:${anrPh}` : undefined} onClick={!anrPh ? e => e.preventDefault() : undefined} title={anrPhone || 'No phone'} aria-label="Text" style={iconAct('var(--c-st-warm)', !!anrPh)}>💬</a>
                          </span>
                        )}
                        {showAnrDD && !readOnly && (labelContacts.filter(c => !anrQuery || `${c.fname || ''} ${c.lname || ''}`.toLowerCase().includes(anrQuery.toLowerCase())).length > 0 || anrQuery.trim().length >= 2) && (
                          <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 200, background: 'var(--c-bg)', borderRadius: 6, boxShadow: '0 8px 24px rgba(0,0,0,0.4)', overflow: 'hidden', marginTop: 2 }}>
                            {labelContacts.filter(c => !anrQuery || `${c.fname || ''} ${c.lname || ''}`.toLowerCase().includes(anrQuery.toLowerCase())).map((c, i) => {
                              const name = `${c.fname || ''} ${c.lname || ''}`.trim()
                              return (
                                <div key={c.id} onMouseDown={e => { e.preventDefault(); setAnrQuery(name); set('ordered_by', name); set('client_name', name); set('anr_contact_id', c.id); setAnrContact(c); setAnrEmail(c.email || ''); setAnrPhone(c.phone || ''); set('email', c.email || ''); set('phone', c.phone || ''); setShowAnrDD(false) }} style={{ padding: '7px 10px', cursor: 'pointer', fontSize: 11, fontFamily: 'Inter', color: 'var(--c-fg)' }}
                                  onMouseEnter={e => (e.currentTarget.style.background = 'var(--c-wash)')} onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                                  <div>{name}</div>
                                  {c.email && <div style={{ fontSize: 9, color: 'var(--c-fg-3)', marginTop: 1 }}>{c.email}</div>}
                                </div>
                              )
                            })}
                            {anrQuery.trim().length >= 2 && !labelContacts.some(c => `${c.fname || ''} ${c.lname || ''}`.trim().toLowerCase() === anrQuery.trim().toLowerCase()) && (() => {
                              const clientId = value.client_db_id
                              return (
                                <div onMouseDown={async e => { e.preventDefault(); if (!clientId) return; const parts = anrQuery.trim().split(/\s+/); const fname = parts[0] || '', lname = parts.slice(1).join(' '); const { data } = await supabase.from('client_contacts').insert({ client_id: clientId, fname, lname: lname || null, contact_type: 'anr', artists: [] }).select().single(); if (data) { const contact = data as ClientContact; setLabelContacts(prev => [...prev, contact]); const nm = `${fname} ${lname}`.trim(); setAnrQuery(nm); set('ordered_by', nm); set('client_name', nm); set('anr_contact_id', contact.id); setAnrContact(contact); setAnrEmail(''); setAnrPhone('') } setShowAnrDD(false) }} style={{ padding: '7px 10px', cursor: 'pointer', color: 'var(--c-fg)', fontSize: 11, fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, letterSpacing: '0.05em', display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <span style={{ fontSize: 14, lineHeight: 1 }}>+</span> Don&apos;t see this A&R? Add &ldquo;{anrQuery.trim()}&rdquo;
                                </div>
                              )
                            })()}
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 5 }}>
                        <input value={anrEmail} disabled={readOnly} onChange={e => setAnrEmail(e.target.value)} onBlur={() => { set('email', anrEmail); if (anrContact?.id && anrEmail !== (anrContact.email || '')) { const cid = anrContact.id; setContactUpdatePrompt({ contactId: cid, column: 'email', value: anrEmail, onUpdate: () => { setAnrContact(p => p ? { ...p, email: anrEmail } : p); setLabelContacts(p => p.map(c => c.id === cid ? { ...c, email: anrEmail } : c)) } }) } }} placeholder="Email" className="c-tin" style={cInpStyle} />
                        {!wide && <a href={anrEmail ? `mailto:${anrEmail}` : undefined} onClick={!anrEmail ? e => e.preventDefault() : undefined} style={aBtnStyle('var(--c-st-booked)', !!anrEmail)}>Email</a>}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 3 }}>
                        <input value={anrPhone} disabled={readOnly} onChange={e => setAnrPhone(e.target.value)} onBlur={() => { set('phone', anrPhone); if (anrContact?.id && anrPhone !== (anrContact.phone || '')) { const cid = anrContact.id; setContactUpdatePrompt({ contactId: cid, column: 'phone', value: anrPhone, onUpdate: () => { setAnrContact(p => p ? { ...p, phone: anrPhone } : p); setLabelContacts(p => p.map(c => c.id === cid ? { ...c, phone: anrPhone } : c)) } }) } }} placeholder="Phone" className="c-tin" style={cInpStyle} />
                        {!wide && <a href={anrPh ? `tel:${anrPh}` : undefined} onClick={!anrPh ? e => e.preventDefault() : undefined} style={aBtnStyle('var(--c-st-booked)', !!anrPh)}>Call</a>}
                        {!wide && <a href={anrPh ? `sms:${anrPh}` : undefined} onClick={!anrPh ? e => e.preventDefault() : undefined} style={aBtnStyle('var(--c-st-warm)', !!anrPh)}>Text</a>}
                      </div>
                    </div>
                  )
                })()}

                {/* Admin */}
                {(() => {
                  const cInpStyle: React.CSSProperties = wide
                    ? { flex: 1, minWidth: 0, background: 'transparent', outline: 'none', color: 'var(--c-fg-2)', fontFamily: 'Inter', fontSize: 10, padding: '1px 0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }
                    : { flex: 1, background: 'transparent', outline: 'none', color: 'var(--c-fg)', fontFamily: 'Inter', fontSize: 12, padding: '2px 0' }
                  const aBtnStyle = (color: string, active: boolean): React.CSSProperties => ({ padding: '2px 7px', borderRadius: 3, background: 'transparent', color, fontFamily: 'Inter', fontSize: 10, textDecoration: 'none', opacity: active ? 1 : 0.3, cursor: active ? 'pointer' : 'default', whiteSpace: 'nowrap' })
                  const adminPh = adminPhone.replace(/\D/g, '')
                  return (
                    <div style={wide ? { minWidth: 0 } : { marginBottom: 8 }}>
                      <div style={{ fontSize: 9, fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--c-fg-3)', marginBottom: 2 }}>Admin</div>
                      <div style={wide ? { position: 'relative', display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 } : { position: 'relative' }}>
                        <input value={adminQuery} disabled={readOnly}
                          onChange={e => { setAdminQuery(e.target.value); set('anr_admin_contact_id', null); setAdminContact(null); setShowAdminDD(true) }}
                          onFocus={() => setShowAdminDD(true)}
                          onBlur={() => setTimeout(() => setShowAdminDD(false), 150)}
                          placeholder="—"
                          className="c-tin" style={wide
                            ? { minWidth: 0, flex: 1, background: 'transparent', outline: 'none', color: 'var(--c-fg)', fontFamily: 'Inter', fontSize: 12, fontWeight: 600, padding: '2px 0', lineHeight: 1.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }
                            : { width: '100%', background: 'transparent', outline: 'none', color: 'var(--c-fg)', fontFamily: 'Inter', fontSize: 13.5, padding: '2px 0', lineHeight: 1.5 }}
                        />
                        {wide && (
                          <span style={{ marginLeft: 'auto', flexShrink: 0, display: 'flex', alignItems: 'center', gap: 1, whiteSpace: 'nowrap' }}>
                            <a href={adminEmail ? `mailto:${adminEmail}` : undefined} onClick={!adminEmail ? e => e.preventDefault() : undefined} title={adminEmail || 'No email'} aria-label="Email" style={iconAct('var(--c-st-booked)', !!adminEmail)}>✉</a>
                            <a href={adminPh ? `tel:${adminPh}` : undefined} onClick={!adminPh ? e => e.preventDefault() : undefined} title={adminPhone || 'No phone'} aria-label="Call" style={iconAct('var(--c-st-booked)', !!adminPh)}>☎</a>
                            <a href={adminPh ? `sms:${adminPh}` : undefined} onClick={!adminPh ? e => e.preventDefault() : undefined} title={adminPhone || 'No phone'} aria-label="Text" style={iconAct('var(--c-st-warm)', !!adminPh)}>💬</a>
                          </span>
                        )}
                        {showAdminDD && !readOnly && (labelAdminContacts.filter(c => !adminQuery || `${c.fname || ''} ${c.lname || ''}`.toLowerCase().includes(adminQuery.toLowerCase())).length > 0 || adminQuery.trim().length >= 2) && (
                          <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 200, background: 'var(--c-bg)', borderRadius: 6, boxShadow: '0 8px 24px rgba(0,0,0,0.4)', overflow: 'hidden', marginTop: 2 }}>
                            {labelAdminContacts.filter(c => !adminQuery || `${c.fname || ''} ${c.lname || ''}`.toLowerCase().includes(adminQuery.toLowerCase())).map((c, i) => {
                              const name = `${c.fname || ''} ${c.lname || ''}`.trim()
                              return (
                                <div key={c.id} onMouseDown={e => { e.preventDefault(); setAdminQuery(name); set('anr_admin_contact_id', c.id); setAdminContact(c); setAdminEmail(c.email || ''); setAdminPhone(c.phone || ''); setShowAdminDD(false) }} style={{ padding: '7px 10px', cursor: 'pointer', fontSize: 11, fontFamily: 'Inter', color: 'var(--c-fg)' }}
                                  onMouseEnter={e => (e.currentTarget.style.background = 'var(--c-wash)')} onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                                  <div>{name}</div>
                                  {c.role && <div style={{ fontSize: 9, color: 'var(--c-fg-3)', marginTop: 1 }}>{c.role}</div>}
                                </div>
                              )
                            })}
                            {adminQuery.trim().length >= 2 && !labelAdminContacts.some(c => `${c.fname || ''} ${c.lname || ''}`.trim().toLowerCase() === adminQuery.trim().toLowerCase()) && (() => {
                              const clientId = value.client_db_id
                              return (
                                <div onMouseDown={async e => { e.preventDefault(); if (!clientId) return; const parts = adminQuery.trim().split(/\s+/); const fname = parts[0] || '', lname = parts.slice(1).join(' '); const { data } = await supabase.from('client_contacts').insert({ client_id: clientId, fname, lname: lname || null, contact_type: 'admin' }).select().single(); if (data) { const contact = data as ClientContact; setLabelAdminContacts(prev => [...prev, contact]); setAdminQuery(adminQuery.trim()); set('anr_admin_contact_id', contact.id); setAdminContact(contact); setAdminEmail(''); setAdminPhone('') } setShowAdminDD(false) }} style={{ padding: '7px 10px', cursor: 'pointer', color: 'var(--c-fg)', fontSize: 11, fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, letterSpacing: '0.05em', display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <span style={{ fontSize: 14, lineHeight: 1 }}>+</span> Don&apos;t see this admin? Add &ldquo;{adminQuery.trim()}&rdquo;
                                </div>
                              )
                            })()}
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 5 }}>
                        <input value={adminEmail} disabled={readOnly} onChange={e => setAdminEmail(e.target.value)} onBlur={() => { if (adminContact?.id && adminEmail !== (adminContact.email || '')) { const cid = adminContact.id; setContactUpdatePrompt({ contactId: cid, column: 'email', value: adminEmail, onUpdate: () => { setAdminContact(p => p ? { ...p, email: adminEmail } : p); setLabelAdminContacts(p => p.map(c => c.id === cid ? { ...c, email: adminEmail } : c)) } }) } }} placeholder="Email" className="c-tin" style={cInpStyle} />
                        {!wide && <a href={adminEmail ? `mailto:${adminEmail}` : undefined} onClick={!adminEmail ? e => e.preventDefault() : undefined} style={aBtnStyle('var(--c-st-booked)', !!adminEmail)}>Email</a>}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 3 }}>
                        <input value={adminPhone} disabled={readOnly} onChange={e => setAdminPhone(e.target.value)} onBlur={() => { if (adminContact?.id && adminPhone !== (adminContact.phone || '')) { const cid = adminContact.id; setContactUpdatePrompt({ contactId: cid, column: 'phone', value: adminPhone, onUpdate: () => { setAdminContact(p => p ? { ...p, phone: adminPhone } : p); setLabelAdminContacts(p => p.map(c => c.id === cid ? { ...c, phone: adminPhone } : c)) } }) } }} placeholder="Phone" className="c-tin" style={cInpStyle} />
                        {!wide && <a href={adminPh ? `tel:${adminPh}` : undefined} onClick={!adminPh ? e => e.preventDefault() : undefined} style={aBtnStyle('var(--c-st-booked)', !!adminPh)}>Call</a>}
                        {!wide && <a href={adminPh ? `sms:${adminPh}` : undefined} onClick={!adminPh ? e => e.preventDefault() : undefined} style={aBtnStyle('var(--c-st-warm)', !!adminPh)}>Text</a>}
                      </div>
                    </div>
                  )
                })()}
                </div>{/* end A&R | Admin pair */}

                {/* Contact update prompt */}
                {contactUpdatePrompt && (
                  <div className="c-modal-backdrop" style={{ zIndex: 400 }}>
                    <div style={{ background: 'var(--c-wash)', borderRadius: 10, padding: '24px 28px', width: 340, maxWidth: '90vw', boxShadow: '0 16px 48px rgba(0,0,0,0.5)' }}>
                      <div style={{ fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, fontSize: 13, color: 'var(--c-fg)', marginBottom: 8 }}>Update client profile or just this session?</div>
                      <div style={{ fontFamily: 'Inter', fontSize: 11, color: 'var(--c-fg-2)', lineHeight: 1.6, marginBottom: 20 }}>
                        Save the new {contactUpdatePrompt.column} back to the contact record, or keep it for this booking only.
                      </div>
                      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                        <button type="button" onClick={() => setContactUpdatePrompt(null)} style={{ padding: '7px 16px', borderRadius: 6, cursor: 'pointer', fontFamily: 'Inter', fontSize: 11, background: 'transparent', color: 'var(--c-fg-2)' }}>Just this session</button>
                        <button type="button" onClick={async () => { await supabase.from('client_contacts').update({ [contactUpdatePrompt.column]: contactUpdatePrompt.value }).eq('id', contactUpdatePrompt.contactId); contactUpdatePrompt.onUpdate(); setContactUpdatePrompt(null) }} style={{ padding: '7px 16px', borderRadius: 6, cursor: 'pointer', fontFamily: 'Inter', fontSize: 11, fontWeight: 700, background: 'var(--c-fg)', color: 'var(--c-bg)' }}>Update profile</button>
                      </div>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                {artistField}
                <ClientCardField label="Email" value={value.email} fieldKey="email" onEdit={handleClientFieldEdit} />
                <ClientCardField label="Phone" value={value.phone} fieldKey="phone" onEdit={handleClientFieldEdit} />
              </>
            )
            })()}

            <button onClick={() => value.client_db_id && setShowProfile(true)} style={{ marginTop: 10, width: '100%', padding: '6px 10px', borderRadius: 4, background: 'transparent', color: value.client_db_id ? 'var(--c-fg-2)' : 'var(--c-fg-3)', fontFamily: 'Inter', fontSize: 10, cursor: value.client_db_id ? 'pointer' : 'default', textAlign: 'center' }}>
              {value.client_db_id ? 'View full profile →' : 'No profile linked'}
            </button>
          </div>
        </div>
      )}

      {/* COD method — only shown when COD toggle active */}
      {/* COD method — Was a flat grey box left over from before the carved
          system. Now the standard well, with its label inside as an IdWell
          prefix (§8): the field holds one short value, so a stacked label above
          it was a wasted line. */}
      {value.payment_type === 'COD' && (
        <div className="c-well">
          <span className="c-pfx">Method</span>
          <select
            value={value.cod_method}
            disabled={readOnly}
            onChange={e => set('cod_method', e.target.value)}
            style={{ cursor: readOnly ? 'default' : 'pointer', appearance: 'none' }}
          >
            <option value="">Select…</option>
            {COD_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
          <span className="c-ico" aria-hidden>▾</span>
        </div>
      )}

      {/* Client profile popup */}
      {showProfile && value.client_db_id && (
        <ClientProfilePopup clientId={value.client_db_id} onClose={() => setShowProfile(false)} />
      )}
    </div>
  )
}
