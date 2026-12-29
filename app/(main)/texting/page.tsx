'use client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase, Lead } from '@/lib/supabase'
import { STARTER_TAGS } from '@/lib/tags'
import { CampaignsPanel } from '@/components/crm/CampaignsPanel'
import { ContactsView } from '@/components/crm/ContactsView'
import { buildContacts, CtBooking, CtClient, CtPerson } from '@/lib/contacts'
import { dbResult } from '@/lib/db'
import { getLocalToday } from '@/lib/time'
import { useClientsVersion } from '@/hooks/useClientsVersion'
import { Hint } from '@/components/ui/Hint'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useUserProfile } from '@/hooks/useUserProfile'
import { useWebInquiries } from '@/components/notifications/WebInquiryProvider'
import { PageTop } from '@/components/layout/PageTop'

/**
 * TEXTING & CAMPAIGNS — the two outreach tabs, on a page of their own
 * (Eli, 2026-10-12, the rail rework: "leaving clients/crm/reg on the same page,
 * then one for campaigns/texting"). They were the 4th and 5th title-words on
 * /crm; both views are moved here unchanged (TextingListView, CampaignsPanel).
 *
 * ELI ONLY (ruling, same day: "campaigns and texting should be Eli only").
 * Campaigns always was; Texting was open to every CRM role and is not any more.
 * Same shape of gate as /nadines: the rail hides the item and this guards the
 * page BODY, so typing /texting does nothing for anyone else. NEITHER IS A DATA
 * BOUNDARY — the texting list is read from `clients`, which every CRM role can
 * read anyway, and a campaign send is gated separately by /api/send-campaign.
 *
 * Wears the shared page top (components/layout/PageTop) since 2026-10-13; the
 * search bar feeds the texting list.
 *
 * CONTACTS (v1.63.0, 2026-12-28) is the third view: one row per email, built
 * by lib/contacts.ts from clients, client_contacts, leads and bookings, in
 * nine ready-made lists, plus the list of client accounts with no email. This
 * page owns those four reads and their realtime; ContactsView only draws. The
 * number on the Contacts tab is client accounts with no email. Sending still
 * goes through the old Campaigns tab until the upload-and-send build lands.
 */

// THE TEXTING VIEW IS GONE (v1.63.1, Eli 2026-12-28, on first opening the page:
// "it default opens up to texting. so we can ditch that page all together").
// Only the view was removed. components/crm/TextingListView.tsx is still in the
// repo, unmounted; the registration form still asks the text-me question and
// clients.sms_opt_in / sms_consent_log still record the answer, so the list can
// come back when texting is built. The route stays /texting so nothing that
// links here breaks; the rail and the title now say Contacts & campaigns.
type Tab = 'contacts' | 'campaigns'

// A bare select stops at 1,000 rows. Every read here is paged to the end and
// reports its error, so a failed page can never quietly shorten a list.
async function readAll<T>(
  label: string,
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: Parameters<typeof dbResult>[1] }>,
): Promise<T[] | null> {
  const out: T[] = []
  const BATCH = 1000
  for (let from = 0; ; from += BATCH) {
    const { data, error } = await page(from, from + BATCH - 1)
    if (!dbResult(label, error)) return null
    const rows = (data || []) as T[]
    out.push(...rows)
    if (rows.length < BATCH) return out
  }
}

const HINTS: Record<Tab, string> = {
  contacts: 'One row per email, built from client accounts, label contacts, inquiries and the calendar. Nobody tags anyone. Active: a session in the last 6 months or one coming up. Never booked includes Did Not Book. Reached out last month: first-timers plus anyone who did not book. Counts leave out unsubscribed people. The number on this tab is client accounts with no email.',
  campaigns: 'Pick who, write the email, send. Did Not Book people are included unless you pick statuses.',
}
export default function TextingPage() {
  // Carved surfaces paint their own ground — same mount/unmount marker as /crm.
  useEffect(() => {
    document.documentElement.classList.add('c-page')
    return () => document.documentElement.classList.remove('c-page')
  }, [])

  const isMobile = useIsMobile()
  const { profile, loading: profileLoading } = useUserProfile()
  const isEli = profile?.email === 'eli@paramountrecording.com'
  // Real-time: the shared leads channel (WebInquiryProvider) bumps this on any
  // leads change. Campaigns builds its recipient list from leads; never open a
  // second leads channel for it.
  const { leadsVersion } = useWebInquiries()
  const [tab, setTab] = useState<Tab>('contacts')
  const [query, setQuery] = useState('')
  const [leads, setLeads] = useState<Lead[]>([])

  // Same paged read as the CRM page — a bare select stops at 1,000 rows and
  // would quietly shorten a campaign's recipient list.
  const load = useCallback(async () => {
    let all: Lead[] = []
    let from = 0
    const BATCH = 1000
    while (true) {
      const { data, error } = await supabase
        .from('leads').select('*')
        .order('created_at', { ascending: false })
        .range(from, from + BATCH - 1)
      if (error || !data || data.length === 0) break
      all = all.concat(data as Lead[])
      if (data.length < BATCH) break
      from += BATCH
    }
    setLeads(all)
  }, [])
  useEffect(() => { if (isEli) load() }, [isEli, load, leadsVersion])

  // ── Contacts: the three other reads ─────────────────────────────────────
  // clients ride the app's shared channel (useClientsVersion); client_contacts
  // and bookings get one channel each here. A booking save writes several
  // cards at once, so the re-read waits for the burst to end.
  const clientsVersion = useClientsVersion()
  const [clients, setClients] = useState<CtClient[]>([])
  const [people, setPeople] = useState<CtPerson[]>([])
  const [bookings, setBookings] = useState<CtBooking[]>([])
  const [contactsReady, setContactsReady] = useState(false)

  const loadClients = useCallback(async () => {
    const rows = await readAll<CtClient>('Loading clients for contacts', (a, b) => supabase
      .from('clients').select('id, type, name, fname, lname, email, phone, tags, email_opt_out, all_star, created_at')
      .order('id').range(a, b))
    if (rows) setClients(rows)
    return !!rows
  }, [])
  const loadPeople = useCallback(async () => {
    const rows = await readAll<CtPerson>('Loading label contacts', (a, b) => supabase
      .from('client_contacts').select('id, client_id, fname, lname, email')
      .order('id').range(a, b))
    if (rows) setPeople(rows)
    return !!rows
  }, [])
  const loadBookings = useCallback(async () => {
    const rows = await readAll<CtBooking>('Loading sessions for contacts', (a, b) => supabase
      .from('bookings').select('client_id, work_order_id, start_date, status, session_type, email')
      .not('client_id', 'is', null)
      .order('id').range(a, b))
    if (rows) setBookings(rows)
    return !!rows
  }, [])

  useEffect(() => { if (isEli) loadClients() }, [isEli, loadClients, clientsVersion])
  useEffect(() => {
    if (!isEli) return
    let live = true
    Promise.all([loadPeople(), loadBookings()]).then(() => { if (live) setContactsReady(true) })
    let timer: ReturnType<typeof setTimeout> | null = null
    const later = (fn: () => void) => () => { if (timer) clearTimeout(timer); timer = setTimeout(fn, 1500) }
    const ch1 = supabase.channel('texting-client-contacts')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'client_contacts' }, () => { loadPeople() })
      .subscribe()
    const ch2 = supabase.channel('texting-bookings')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, later(() => { loadBookings() }))
      .subscribe()
    return () => { live = false; if (timer) clearTimeout(timer); supabase.removeChannel(ch1); supabase.removeChannel(ch2) }
  }, [isEli, loadPeople, loadBookings])

  // The day the lists are worked out for. Read on every render, so a tab left
  // open overnight rolls over the next time anything on the page changes.
  const today = getLocalToday()
  const built = useMemo(
    () => buildContacts({ leads, clients, people, bookings, today }),
    [leads, clients, people, bookings, today],
  )

  // Render nothing until the profile resolves, so the page never flashes its
  // contents to someone before the gate closes.
  if (profileLoading) return null
  if (!isEli || !profile) {
    return <div className="c-bempty">Contacts and campaigns are Eli&apos;s page.</div>
  }

  const allTags = Array.from(new Set([...STARTER_TAGS, ...leads.flatMap(l => l.tags || [])])).sort((a, b) => a.localeCompare(b))

  return (
    // The CRM's own frame (90% zoom on desktop, full-height column), so both
    // views sit exactly as they did when they were CRM tabs.
    <div style={{ display: 'flex', flexDirection: 'column', ...(isMobile
      ? { height: 'calc(100vh - 36px)' }
      : { zoom: 0.9, height: 'calc((100vh - 36px) / 0.9)' }) }}>
      {/* Counter-zoomed like the CRM page: 0.9 × 1/0.9 = 1, so the page top is
          the same size here as everywhere. Goes when the 90% zoom goes. */}
      <div style={isMobile ? { flexShrink: 0 } : { zoom: 1 / 0.9, flexShrink: 0 }}>
        <PageTop<Tab>
          crumb="CRM"
          title="Contacts & campaigns"
          hint={<Hint tip={HINTS[tab]} />}
          search={tab === 'contacts' ? { value: query, onChange: setQuery, placeholder: 'Search contacts — name or email…' } : undefined}
          views={[
            { key: 'contacts', label: 'Contacts', count: built.missing.length || null, title: built.missing.length ? `${built.missing.length} client accounts have no email` : undefined },
            { key: 'campaigns', label: 'Campaigns' },
          ]}
          view={tab}
          onView={k => { setQuery(''); setTab(k) }}
        />
      </div>

      {tab === 'contacts' && (
        <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
          <ContactsView
            contacts={built.contacts}
            missing={built.missing}
            monthLabel={built.monthLabel}
            search={query}
            loading={!contactsReady}
            onChanged={loadClients}
          />
        </div>
      )}

      {tab === 'campaigns' && (
        <CampaignsPanel leads={leads} allTags={allTags} profile={profile} />
      )}
    </div>
  )
}
