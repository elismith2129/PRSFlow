'use client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase, Lead } from '@/lib/supabase'
import { CampaignsView } from '@/components/crm/CampaignsView'
import { ContactsView } from '@/components/crm/ContactsView'
import { buildContacts, ContactListKey, CtAdd, CtBooking, CtClient, CtPerson } from '@/lib/contacts'
import { dbResult } from '@/lib/db'
import { getLocalToday } from '@/lib/time'
import { useClientsVersion } from '@/hooks/useClientsVersion'
import { Hint } from '@/components/ui/Hint'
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
 * page owns those four reads and their realtime; ContactsView only draws. Sending still
 * goes through the old Campaigns tab until the upload-and-send build lands.
 */

// THE TEXTING VIEW IS GONE (v1.63.1, Eli 2026-12-28, on first opening the page:
// "it default opens up to texting. so we can ditch that page all together").
// Only the view was removed. components/crm/TextingListView.tsx is still in the
// repo, unmounted; the registration form still asks the text-me question and
// clients.sms_opt_in / sms_consent_log still record the answer, so the list can
// come back when texting is built. The route stays /texting so nothing that
// links here breaks; the rail and the title say Contacts (v1.63.2).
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
  contacts: 'One row per email, built from client accounts, label contacts, inquiries and the calendar. Nobody tags anyone. Active: a session in the last 6 months or one coming up. Never booked includes Did Not Book. Reached out last month: first-timers plus anyone who did not book. Counts leave out unsubscribed people.',
  campaigns: 'New campaign: pick who, upload the email or build a flyer, send yourself a test, then send. The app hosts the pictures, adds the studio address and the unsubscribe link, and leaves out anyone who unsubscribed or bounced. Type [First Name] anywhere and each person gets their own name. In the results, clicks are solid and opens are a rough number.',
}
export default function TextingPage() {
  // Carved surfaces paint their own ground — same mount/unmount marker as /crm.
  useEffect(() => {
    document.documentElement.classList.add('c-page')
    return () => document.documentElement.classList.remove('c-page')
  }, [])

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
  // Addresses that must not be emailed: unsubscribed, bounced, marked as spam.
  const [suppressed, setSuppressed] = useState<{ email: string; reason: string | null }[]>([])
  // People put on a list by hand, from the people window on New campaign (v1.67.0).
  const [adds, setAdds] = useState<CtAdd[]>([])
  // "Email this list" on Contacts hands the list to the Campaigns view.
  const [startList, setStartList] = useState<ContactListKey | null>(null)
  const clearStart = useCallback(() => setStartList(null), [])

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

  const loadSuppressed = useCallback(async () => {
    const rows = await readAll<{ email: string; reason: string | null }>('Loading unsubscribes', (a, b) => supabase
      .from('email_suppressions').select('email, reason').order('email').range(a, b))
    if (rows) setSuppressed(rows)
    return !!rows
  }, [])

  const loadAdds = useCallback(async () => {
    const rows = await readAll<CtAdd>('Loading people added by hand', (a, b) => supabase
      .from('contact_list_adds').select('email, name, list_key').order('id').range(a, b))
    if (rows) setAdds(rows)
    return !!rows
  }, [])

  useEffect(() => { if (isEli) loadClients() }, [isEli, loadClients, clientsVersion])
  useEffect(() => {
    if (!isEli) return
    let live = true
    Promise.all([loadPeople(), loadBookings(), loadSuppressed(), loadAdds()]).then(() => { if (live) setContactsReady(true) })
    let timer: ReturnType<typeof setTimeout> | null = null
    const later = (fn: () => void) => () => { if (timer) clearTimeout(timer); timer = setTimeout(fn, 1500) }
    const ch1 = supabase.channel('texting-client-contacts')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'client_contacts' }, () => { loadPeople() })
      .subscribe()
    const ch2 = supabase.channel('texting-bookings')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, later(() => { loadBookings() }))
      .subscribe()
    const ch3 = supabase.channel('texting-email-suppressions')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'email_suppressions' }, () => { loadSuppressed() })
      .subscribe()
    const ch4 = supabase.channel('texting-contact-list-adds')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contact_list_adds' }, () => { loadAdds() })
      .subscribe()
    return () => { live = false; if (timer) clearTimeout(timer); supabase.removeChannel(ch1); supabase.removeChannel(ch2); supabase.removeChannel(ch3); supabase.removeChannel(ch4) }
  }, [isEli, loadPeople, loadBookings, loadSuppressed, loadAdds])

  // The day the lists are worked out for. Read on every render, so a tab left
  // open overnight rolls over the next time anything on the page changes.
  const today = getLocalToday()
  const built = useMemo(
    () => buildContacts({ leads, clients, people, bookings, suppressed, adds, today }),
    [leads, clients, people, bookings, suppressed, adds, today],
  )

  // Render nothing until the profile resolves, so the page never flashes its
  // contents to someone before the gate closes.
  if (profileLoading) return null
  if (!isEli || !profile) {
    return <div className="c-bempty">Contacts and campaigns are Eli&apos;s page.</div>
  }

  return (
    // NO 90% ZOOM HERE (v1.64.1). This page inherited the CRM's zoom: 0.9 frame
    // from when its views were CRM tabs, which drew everything 10% smaller
    // than written. Eli, 2026-12-28: "everything so small". The CRM page
    // itself still has its zoom; this one is full size.
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 36px)' }}>
      <div style={{ flexShrink: 0 }}>
        <PageTop<Tab>
          crumb="CRM"
          title="Contacts"
          hint={<Hint tip={HINTS[tab]} />}
          search={tab === 'contacts' ? { value: query, onChange: setQuery, placeholder: 'Search contacts — name or email…' } : undefined}
          views={[
            // No count beside the word (Eli, 2026-12-28: "dont think we need a little 53
            // beside the word contacts"). The no-email button inside the view carries it.
            { key: 'contacts', label: 'Contacts' },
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
            onEmail={key => { setStartList(key); setQuery(''); setTab('campaigns') }}
          />
        </div>
      )}

      {tab === 'campaigns' && (
        <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
          <CampaignsView
            contacts={built.contacts}
            monthLabel={built.monthLabel}
            today={today}
            profile={profile}
            startList={startList}
            onStarted={clearStart}
            onListsChanged={loadAdds}
          />
        </div>
      )}
    </div>
  )
}
