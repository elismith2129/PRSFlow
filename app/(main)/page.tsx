'use client'
// ─────────────────────────────────────────────────────────────────────────────
// THE NOIR DASHBOARD (2026-09-06) — design law: docs/design-refs/
// dashboard-anchor-noir.html, option A1, LOCKED after the six-round redesign
// session. Replaces the §14b console dashboard AND absorbs /my-day (which
// becomes a redirect stub — chunk 3).
//
// The rulings this page implements:
//   · HIGH CONTRAST IS THE GROUND — near-black stage, bright ivory ink, in
//     BOTH themes (html.n-page). The soft-skin greys stay everywhere else
//     until the site-wide contrast project.
//   · FLO IS A STATEMENT, not a box — the briefing leads the page, large,
//     composed from the same real numbers as before (composeBriefing output).
//   · EVERY PORTAL CLICKS THROUGH to its page. The biggest thing on screen
//     is never mere state.
//   · FIXED GEOMETRY — row 1 portals are 356px, row 2 are 200px, always.
//     Underfill reads as quiet (data-empty is legal); overflow scrolls
//     inside. No masonry, ever. Same frames for every viewer.
//   · LANDED & HOLDS CARRY NAMES, NEVER MONEY. The money box is the billing
//     pipeline itself (review → approval → send) + COD out, same derivations
//     as the billing page (lib/home.ts).
//   · Retired from the dashboard: studio squares (loc chips carry counts),
//     flags panel (rail item remains), staff grid (HR → Punches), the
//     approvals banner (the money box's amber tile is the queue), task/flag
//     modals (rows click through to /tasks and /billing).
// ─────────────────────────────────────────────────────────────────────────────
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, Lead, Booking, DashboardTask } from '@/lib/supabase'
import { overlayDayTimes } from '@/lib/dayTimes'
import { useRouter } from 'next/navigation'
import { WorkOrderPopup } from '@/components/calendar/WorkOrderPopup'
import { deleteBlock } from '@/lib/deleteSession'
import { initials } from '@/components/calendar/SessionCard'
import { useUserProfile } from '@/hooks/useUserProfile'
import { useIsMobile } from '@/hooks/useIsMobile'
import { fetchMyTasks } from '@/lib/tasks'
import { YourListModal } from '@/components/dashboard/YourListModal'
import { PRSFloIcon } from '@/components/PRSFloIcon'
import { useWebInquiries } from '@/components/notifications/WebInquiryProvider'
import { formatCurrency } from '@/lib/format'
import { getLocalToday, opsToday } from '@/lib/time'
import { fetchApprovalsQueue, type InvoiceRow } from '@/lib/billing'
import { useWoInvoicesVersion } from '@/hooks/useWoInvoicesVersion'
import {
  loadMyDayDashboard, fetchStaffGrid, completeDuty, uncompleteDuty,
  fetchBalancesQueue, shortDayLabel,
  type MyDayRole, type MyDayDashboard, type GridRow, type DutyView, type QueueBookingItem,
} from '@/lib/myday'
import {
  fetchLandedToday, fetchNewInquiries, fetchBillingPulse, fetchHoldsWeek, fetchFloBriefing, requestFloBriefing,
  type LandedItem, type InquiryLead, type BillingPulse, type FloBriefing,
} from '@/lib/home'
import { FLO_GO_ROUTES, FLO_GO_LABELS, type FloLine } from '@/lib/floLines'
import { daysSince, needsActionCounts } from '@/lib/crm'
import { fetchUnsubmittedSessions, type UnsubmittedSession } from '@/lib/unsubmitted'
import { STUDIO_SHORT } from '@/lib/studios'
import { fetchOpenFlags, isHot as flagIsHot, ageLabel as flagAge, studioCode, KIND_LABEL, type Flag } from '@/lib/flags'

/** Per-device "I saw today's briefing" marker (Eli 2026-09-07 — the popup is
 *  the shift-start tap on the shoulder; forced 8:50 logout was rejected as
 *  disruptive and no guarantee anyone reads). Stores the briefing DATE seen. */
const BRIEF_SEEN_KEY = 'prsflo-brief-seen'

/** Per-device "the owner saw the Owner's Page offer" marker (one-time popup). */
const GUIDE_SEEN_KEY = 'prsflo-owner-guide-seen'
/** Per-device "I saw this ops day's unsubmitted list" marker (Eli 2026-09-17). */
const UNSUB_SEEN_KEY = 'prsflo-unsubmitted-seen'
/** LAST NIGHT ONLY (Eli, 2026-09-23). Was 14 days, which meant the pop-up
 *  carried every unhandled night forward and read as a backlog nobody could
 *  clear in one sitting — so it got dismissed rather than worked.
 *
 *  1 makes it exactly what it is named: what happened last night. Anything
 *  older is not lost — it keeps its red flag in the billing hub, which is the
 *  surface built for working a queue. The pop-up is a morning glance. */
const UNSUB_LOOKBACK_DAYS = 1

/** '2026-09-07' → 'Mon, Sep 7' — the briefing modal's date chip. */
function fmtBriefDate(d: string): string {
  return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC',
  })
}

type ViewAs = 'eli' | 'fernando' | 'aaron'
type QueueTab = 'mine' | 'fernando' | 'aaron'

// Needs Action predicates come from lib/crm — the single source shared with
// the CRM page (this page's local copies had drifted: warm fallback 3d vs the
// CRM's 8d, found 2026-09-07 when the predicates were extracted).

const ROOMS: { venue: string; studio: string; label: string; bookable?: boolean }[] = [
  { venue: 'Paramount', studio: 'Studio A', label: 'PRS · A' },
  { venue: 'Paramount', studio: 'Studio B', label: 'PRS · B' },
  { venue: 'Paramount', studio: 'Studio C', label: 'PRS · C' },
  { venue: 'Paramount', studio: 'Studio E', label: 'PRS · E' },
  { venue: 'Paramount', studio: 'Studio X', label: 'PRS · X' },
  // Bookable since v1.60.0 — Nadine's is a calendar room now (lib/studios.ts).
  { venue: 'Paramount', studio: "Nadine's", label: "Nadine's" },
  { venue: 'Ameraycan', studio: 'Studio A', label: 'ARS · A' },
  { venue: 'Ameraycan', studio: 'Studio B', label: 'ARS · B' },
  { venue: 'Encore', studio: 'Studio A', label: 'ERS · A' },
  { venue: 'Encore', studio: 'Studio B', label: 'ERS · B' },
  { venue: 'Track', studio: 'North', label: 'TRS · N' },
  { venue: 'Track', studio: 'South', label: 'TRS · S' },
]
const LOC_CHIPS = [
  { code: 'PRS', venue: 'Paramount' },
  { code: 'ARS', venue: 'Ameraycan' },
  { code: 'ERS', venue: 'Encore' },
  { code: 'TRS', venue: 'Track' },
]
const VENUE_CODE: Record<string, string> = {
  Paramount: 'PRS', Ameraycan: 'ARS', Encore: 'ERS', Track: 'TRS',
}

/** Booking status → noir room-card class. Solid fill + chip ink (§5). */
function roomFill(status: string | null | undefined): string {
  // Tenant rooms (MBA, Camper) wear the calendar's tenant aqua, not booked
  // green — the same --c-st-tenant the calendar and WO use (v1.44.2).
  if (status === 'tenant') return ' n-tenant'
  if (status === 'confirmed' || status === 'lockout') return ' n-on'
  if (status === 'tentative') return ' n-warmc'
  if (status === 'cancelled') return ' n-hotc'
  return ''
}
/** "Paramount"+"Studio A" → "PRS·A" for the holds chips. */
function roomChip(location: string, studio: string): string {
  const code = VENUE_CODE[location] || location.slice(0, 3).toUpperCase()
  const letter = (studio || '').replace('Studio ', '').charAt(0).toUpperCase()
  return letter ? `${code}·${letter}` : code
}

/** One row of the merged queue: a duty, a task, or an approval. */
type QueueRow = {
  key: string
  kind: 'duty' | 'task' | 'approve'
  text: string
  mn?: string
  red?: boolean
  done?: boolean
  /** Duty rows tick in place; others navigate. */
  duty?: DutyView
  href?: string
}

/** The leads the pipeline count can see, paged. A bare select stops at 1,000
 *  rows (newest first), which would quietly drop older leads from the count
 *  and make it disagree with the CRM page, which has always paged.
 *
 *  NARROW ON PURPOSE (2026-10-21). This used to be select('*') over every
 *  lead — five sequential pages of full rows, ~4,200 leads — and it ran on
 *  every day-arrow click because it shared an effect with the day's
 *  bookings. On a phone that was the "up to 10 seconds" per arrow (Eli). The
 *  dashboard reads exactly six columns of a lead (needsActionCounts), and a
 *  booked / dead / leasing lead can never count: the uncontacted branch
 *  excludes those statuses by name and the hot / warm branches require
 *  status hot / warm. So: six columns, three statuses out, and the effect
 *  below no longer re-runs on the arrows. */
async function fetchAllLeads(): Promise<{ data: Lead[] }> {
  let all: Lead[] = []
  let from = 0
  const BATCH = 1000
  while (true) {
    const { data, error } = await supabase
      .from('leads').select('id, status, last_contact, created_at, keep_hot_until, parked_until, needs_contact')
      .not('status', 'in', '(booked,dead,leasing)')
      .order('created_at', { ascending: false })
      .range(from, from + BATCH - 1)
    if (error || !data || data.length === 0) break
    all = all.concat(data as Lead[])
    if (data.length < BATCH) break
    from += BATCH
  }
  return { data: all }
}

export default function DashboardPage() {
  const [leads, setLeads] = useState<Lead[]>([])
  const [bookings, setBookings] = useState<Booking[]>([])
  const [loading, setLoading] = useState(true)
  const { profile } = useUserProfile()
  const isMobile = useIsMobile()
  const { leadsVersion, count: inquiryCount } = useWebInquiries()
  const router = useRouter()
  const [calDate, setCalDate] = useState(new Date())
  const [dashDataVersion, setDashDataVersion] = useState(0)
  const woVersion = useWoInvoicesVersion()

  // ── View-as (§14b): Eli previews any seat; everyone else IS their seat. ────
  const [viewAs, setViewAs] = useState<ViewAs>('eli')
  const isEli = profile?.email === 'eli@paramountrecording.com'
  const effectiveView: ViewAs = isEli
    ? viewAs
    : profile?.role === 'manager' ? 'fernando'
    : profile?.role === 'billing' ? 'aaron'
    : 'eli'
  const isOwnerHere = isEli || profile?.role === 'owner'
  // OWNERS WHO ARE NOT ELI (Adam, Mike — Eli, 2026-11-09): "they only use the
  // phone to look at the cal, or stop in. I don't want them dealing with staff
  // and I don't want them to see staff failures." Eli runs the staff; the
  // other owners get the business, not the office. So the statement drops the
  // red duty-miss lines, the orange review line and the "N things need you"
  // tally for them, and the Full briefing window shows the shared part only.
  // Landed clients and their approvals stay — that is their side of it.
  const ownerLite = isOwnerHere && !isEli

  // A flag raised from a work order or a runner checklist reads as the note
  // alone on this tile — one said just "No show" (Lori, 2026-10-21). The
  // source label (studio · artist / client) the Flags page shows under the
  // note comes along here, after the note, so the line says what it's about.
  const taskLine = (t: { text?: string | null; source?: string | null; source_label?: string | null }) => {
    const text = t.text || ''
    const src = (t.source === 'wo_flag' || t.source === 'runner_flag') ? (t.source_label || '') : ''
    return src ? `${text} · ${src}` : text
  }
  // ── The merged queue's tab (Eli gets Mine | Fernando | Aaron). ─────────────
  const [qTab, setQTab] = useState<QueueTab>('mine')
  useEffect(() => {
    setQTab(effectiveView === 'eli' ? 'mine' : effectiveView)
  }, [effectiveView])
  const dutyRole: MyDayRole | null =
    qTab === 'fernando' ? 'manager' : qTab === 'aaron' ? 'billing' : null

  // ── My Day machinery (duties + briefing) — unchanged from the console. ─────
  const [myDay, setMyDay] = useState<MyDayDashboard | null>(null)
  const [gridRows, setGridRows] = useState<GridRow[]>([])
  const [savingDuty, setSavingDuty] = useState<string | null>(null)
  const briefingViewer: MyDayRole | 'owner' =
    effectiveView === 'fernando' ? 'manager' : effectiveView === 'aaron' ? 'billing' : 'owner'

  const loadMyDay = useCallback(async () => {
    const grid = await fetchStaffGrid(14)
    setGridRows(grid)
    const dash = await loadMyDayDashboard({
      role: dutyRole ?? 'manager',
      viewer: briefingViewer,
      names: {
        manager: grid.find(g => g.role === 'manager')?.who,
        billing: grid.find(g => g.role === 'billing')?.who,
      },
    })
    setMyDay(dash)
  }, [dutyRole, briefingViewer])
  // dashDataVersion (the page's bookings channel) is a dep on purpose: the
  // missing-WO and roomless alarms inside loadMyDayDashboard read bookings, and
  // an alarm that only refreshes when a duty is ticked is not live (2026-09-14).
  useEffect(() => { loadMyDay() }, [loadMyDay, dashDataVersion])
  useEffect(() => {
    const ch = supabase
      .channel('myday-dashboard')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'myday_entries' }, () => loadMyDay())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'myday_duties' }, () => loadMyDay())
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [loadMyDay])

  async function toggleDuty(view: DutyView) {
    if (!myDay || savingDuty) return
    setSavingDuty(view.duty.id)
    const date = getLocalToday()
    if (view.done) {
      await uncompleteDuty(view.duty.id, date)
    } else {
      await completeDuty({
        duty: view.duty, date,
        completedBy: profile?.id ?? null,
        subState: view.entry?.sub_state,
        captured: view.entry?.captured,
        entries: myDay.entries,
      })
    }
    await loadMyDay()
    setSavingDuty(null)
  }

  // ── Tasks (viewer's own) + approvals (owners) for the merged queue. ────────
  const [tasks, setTasks] = useState<DashboardTask[]>([])
  useEffect(() => {
    if (profile?.id) fetchMyTasks(profile.id).then(setTasks)
  }, [profile?.id, dashDataVersion])
  // ── Tech (Eli, 2026-09-16: "they don't need much but cal and flags") ──────
  // Row 1 for a tech is the open Tech flags, not CRM + money. RLS already
  // scopes dashboard_tasks to department = 'tech' for them.
  const isTech = profile?.role === 'tech'
  const [techFlags, setTechFlags] = useState<Flag[]>([])
  useEffect(() => {
    if (!isTech) { setTechFlags([]); return }
    let live = true
    fetchOpenFlags().then(f => { if (live) setTechFlags(f) })
    return () => { live = false }
  }, [isTech, dashDataVersion])

  const [approvals, setApprovals] = useState<InvoiceRow[]>([])
  useEffect(() => {
    if (!isOwnerHere) { setApprovals([]); return }
    let live = true
    fetchApprovalsQueue().then(q => { if (live) setApprovals(q) })
    return () => { live = false }
  }, [isOwnerHere, woVersion])

  // ── Home data (lib/home.ts): landed · inquiries · pulse · holds · COD out. ─
  const [landed, setLanded] = useState<LandedItem[]>([])
  const [holds, setHolds] = useState<QueueBookingItem[]>([])
  const [inquiries, setInquiries] = useState<InquiryLead[]>([])
  const [pulse, setPulse] = useState<BillingPulse | null>(null)
  const [codOut, setCodOut] = useState<{ total: number; worst: number }>({ total: 0, worst: 0 })
  // Flo's AI briefing (the 8:50 cron). Null = none yet — no affordance shows.
  const [briefing, setBriefing] = useState<FloBriefing | null>(null)
  const [briefOpen, setBriefOpen] = useState(false)
  // Owners see ONE briefing (Eli, 2026-09-24: "all the different versions —
  // it's confusing"); the per-seat versions fold under a link.
  const [briefSeatsOpen, setBriefSeatsOpen] = useState(false)
  const [briefBusy, setBriefBusy] = useState(false)
  const [briefErr, setBriefErr] = useState<string | null>(null)
  // Tech joined both affordances (Eli, 2026-09-29: "tech needs this") — the
  // morning pop-up already reached them; they just had no way back to it.
  const canBrief = isEli || ['owner', 'manager', 'billing', 'tech'].includes(profile?.role ?? '')
  async function briefNow() {
    if (briefBusy) return
    setBriefBusy(true); setBriefErr(null)
    const r = await requestFloBriefing()
    if (!r.ok) setBriefErr(r.error ?? 'Something went wrong')
    else { const fresh = await fetchFloBriefing(); if (fresh) { setBriefing(fresh); setBriefOpen(true) } }
    setBriefBusy(false)
  }
  // AUTO-OPEN ONCE PER OPS DAY: the first dashboard visit after 8:50 opens
  // the briefing by itself; dismiss = seen (per device, localStorage). Also
  // fires for someone already sitting on the page when the 8:50 cron lands —
  // the realtime channel delivers the fresh briefing and this effect re-runs.
  // Before 8:50 the newest briefing IS the current ops day's, so the date
  // check stays honest around midnight shifts.
  useEffect(() => {
    if (!briefing || briefOpen || briefBusy) return
    if (briefing.date !== opsToday()) return
    try { if (localStorage.getItem(BRIEF_SEEN_KEY) === briefing.date) return } catch { return }
    setBriefOpen(true)
  }, [briefing, briefOpen, briefBusy])
  // Any open (auto or manual) marks today seen — so a hand-opened briefing
  // doesn't re-pop later, and dismissing the auto-open sticks.
  useEffect(() => {
    if (briefOpen && briefing) {
      try { localStorage.setItem(BRIEF_SEEN_KEY, briefing.date) } catch { /* private mode — popup just re-offers next visit */ }
    }
  }, [briefOpen, briefing])
  // ONE-TIME OWNER'S PAGE POPUP (Eli 2026-09-07): the first time the other
  // owner (not Eli) lands on the dashboard, offer the big-print guide. Seen
  // is per device (localStorage); reading it or dismissing it both count.
  // Sits ABOVE the briefing modal (z) — close it and the briefing is behind.
  const [guidePop, setGuidePop] = useState(false)
  useEffect(() => {
    if (!profile || profile.role !== 'owner' || isEli) return
    try { if (localStorage.getItem(GUIDE_SEEN_KEY)) return } catch { return }
    setGuidePop(true)
  }, [profile, isEli])
  function dismissGuide(read: boolean) {
    try { localStorage.setItem(GUIDE_SEEN_KEY, '1') } catch {}
    setGuidePop(false)
    if (read) router.push('/sop/owner')
  }
  // ── UNSUBMITTED WORK ORDERS, the morning pop-up (Eli, 2026-09-17) ────────
  // "what does office get… maybe a pop up when they log in in the morning as
  // well as a little thing on the row in the billing hub." The runner's own
  // stop is on the closing checklist; this is the office's backstop the next
  // morning — a session nobody turned in is a session nobody can bill with
  // confidence, and a runner conversation. Once per ops day per device, like
  // the briefing; the list itself is lib/unsubmitted (the one rule). Office
  // only — a tech never chases a work order. Rows open the work order here.
  const [unsub, setUnsub] = useState<UnsubmittedSession[]>([])
  const [unsubOpen, setUnsubOpen] = useState(false)
  useEffect(() => {
    if (!profile || isTech) return
    const to = opsToday()
    const d = new Date(to + 'T12:00:00'); d.setDate(d.getDate() - UNSUB_LOOKBACK_DAYS)
    const from = d.toISOString().slice(0, 10)
    const yesterday = new Date(to + 'T12:00:00'); yesterday.setDate(yesterday.getDate() - 1)
    let live = true
    fetchUnsubmittedSessions({ from, to: yesterday.toISOString().slice(0, 10) }).then(list => {
      if (!live) return
      setUnsub(list)
      if (list.length === 0) return
      try { if (localStorage.getItem(UNSUB_SEEN_KEY) === to) return } catch { return }
      setUnsubOpen(true)
    })
    return () => { live = false }
  }, [profile, isTech, dashDataVersion])
  function dismissUnsub() {
    try { localStorage.setItem(UNSUB_SEEN_KEY, opsToday()) } catch {}
    setUnsubOpen(false)
  }
  async function openUnsub(o: UnsubmittedSession) {
    const { data } = await supabase.from('bookings').select('*').eq('id', o.bookingId).limit(1)
    const b = data?.[0] as Booking | undefined
    if (!b) return
    dismissUnsub()
    setDashEditBooking(b)
  }
  const fmtUnsubDay = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number)
    return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  }

  // One briefing line: headline + optional jump chip (Eli 2026-09-07 — "a
  // bullet, and a button to the page they need"). The go→route map lives in
  // lib/floLines with the line shape itself.
  const briefLine = (ln: FloLine, key: string) => (
    <p key={key} className="n-bmln">
      {ln.text}
      {ln.go && (
        <span
          className="n-bmgo"
          onClick={() => { setBriefOpen(false); router.push(FLO_GO_ROUTES[ln.go!]) }}
        >
          {FLO_GO_LABELS[ln.go]} →
        </span>
      )}
    </p>
  )

  useEffect(() => {
    // Paired with the page's bookings channel (dashDataVersion).
    fetchLandedToday().then(v => { if (v) setLanded(v) })
    fetchHoldsWeek().then(setHolds)
    // Paired with the page's flo_briefings channel (same version counter).
    fetchFloBriefing().then(setBriefing)
  }, [dashDataVersion])
  useEffect(() => {
    // Paired with WebInquiryProvider's leads channel.
    fetchNewInquiries().then(v => { if (v) setInquiries(v) })
  }, [leadsVersion])
  useEffect(() => {
    // Paired with the shared work_orders/payment_rows channel.
    fetchBillingPulse().then(v => { if (v) setPulse(v) })
    fetchBalancesQueue().then(b => {
      const total = b.reduce((s, x) => s + x.balance, 0)
      const worst = b.reduce((s, x) => {
        if (!x.sessionDate) return s
        return Math.max(s, Math.floor(daysSince(x.sessionDate)))
      }, 0)
      setCodOut({ total, worst })
    })
  }, [woVersion, dashDataVersion])

  // ── Leads: the pipeline count. Its own effect (2026-10-21) — it used to
  //    share one with the day's bookings, so every arrow click and every
  //    booking change re-paged every lead. Paired with WebInquiryProvider's
  //    leads channel (leadsVersion).
  useEffect(() => {
    let live = true
    fetchAllLeads().then(({ data }) => { if (live) setLeads(data || []) })
    return () => { live = false }
  }, [leadsVersion])

  // ── The viewed day's bookings. ─────────────────────────────────────────────
  useEffect(() => {
    // The day arrows (2026-10-12) can be clicked faster than a day loads. Only
    // the LAST day asked for may land — an earlier day's answer arriving late
    // must not paint itself under a newer day's title.
    let live = true
    async function load() {
      const d = new Date(calDate)
      d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
      const today = d.toISOString().slice(0, 10)
      const { data: bookingsData } = await supabase.from('bookings').select('*').lte('start_date', today).gte('end_date', today).order('from_time', { ascending: true })
      if (!live) return
      // Today's own times/staff per card (lib/dayTimes, 2026-09-28).
      const dayCards = await overlayDayTimes(bookingsData || [], today)
      if (!live) return
      setBookings(dayCards)
      setLoading(false)
    }
    load()
    return () => { live = false }
  }, [calDate, dashDataVersion])

  // Realtime — bookings drive Tonight + landed + holds re-fetches.
  useEffect(() => {
    const channel = supabase
      .channel('dashboard-data')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, () => setDashDataVersion(v => v + 1))
      // Today's card times come from studio_time_rows (lib/dayTimes) — a WO edit must refresh the board too.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'studio_time_rows' }, () => setDashDataVersion(v => v + 1))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dashboard_tasks' }, () => setDashDataVersion(v => v + 1))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'flo_briefings' }, () => setDashDataVersion(v => v + 1))
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [])

  // ── Noir ground + welcome splash + clock (carried over). ───────────────────
  useEffect(() => {
    document.documentElement.classList.add('n-page')
    return () => document.documentElement.classList.remove('n-page')
  }, [])
  const [showWelcome, setShowWelcome] = useState<boolean>(
    () => typeof window !== 'undefined' && sessionStorage.getItem('showWelcome') === 'true'
  )
  const [welcomeFading, setWelcomeFading] = useState(false)
  const [nameVisible, setNameVisible] = useState(false)
  const [contentReady, setContentReady] = useState(false)
  const welcomeInit = useRef(false)
  const [clockNow, setClockNow] = useState(() => new Date())
  useEffect(() => {
    if (welcomeInit.current) return
    welcomeInit.current = true
    if (typeof window !== 'undefined' && sessionStorage.getItem('showWelcome') === 'true') {
      sessionStorage.removeItem('showWelcome')
      setShowWelcome(true)
      setTimeout(() => setWelcomeFading(true), 2000)
      setTimeout(() => {
        setShowWelcome(false)
        window.dispatchEvent(new Event('welcomeDone'))
      }, 2500)
    }
    setContentReady(true)
  }, [])
  useEffect(() => {
    if (showWelcome && profile?.display_name) {
      const t = setTimeout(() => setNameVisible(true), 300)
      return () => clearTimeout(t)
    }
  }, [showWelcome, profile?.display_name])
  useEffect(() => {
    if (contentReady && !showWelcome) {
      const el = document.getElementById('dashboard-content')
      if (el) el.style.visibility = 'visible'
    }
  }, [contentReady, showWelcome])
  useEffect(() => {
    const id = setInterval(() => setClockNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])

  const now = new Date()
  const hour = now.getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  // THE VIEWER'S OWN NAME, unless Eli is peeking at a seat (2026-10-21).
  // This used to resolve a manager or billing viewer to "the first profile
  // with that role" — fine while each role had one person, wrong the day it
  // didn't: Lori (billing) was greeted as Lynair the week Lynair's profile
  // was billing too. A seat name is for Eli's peek tabs only.
  const viewedName = isEli
    ? (effectiveView === 'fernando' ? gridRows.find(g => g.role === 'manager')?.who
      : effectiveView === 'aaron' ? gridRows.find(g => g.role === 'billing')?.who
      : profile?.display_name)
    : profile?.display_name
  const clockDate = clockNow.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  const clockTime = clockNow.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })

  // ── Pipeline numbers = the CRM's Needs Action count, from the ONE source
  // (lib/crm needsActionCounts — the CRM's Leads count and the rail badge read
  // the same function). Until 2026-10-12 this was a local copy that had
  // drifted from the CRM: it also counted hot / warm / uncontacted leads with a
  // missing field ("incomplete", a bucket the CRM dropped as double-counting)
  // and it kept never-contacted leasing leads, so the dashboard could show a
  // bigger number than the page it opens. The three chips are the three Needs
  // Action buckets and add up to the big number.
  const pipe = needsActionCounts(leads)

  // ── THE STATEMENT — the briefing's real sentences, sized to be read.
  //    Red bullets lead (max 2), the landed line follows when we landed
  //    anything, then the synopsis as the quiet coda. Same numbers as ever
  //    (composeBriefing); only the volume changed.
  // ANOMALIES FIRST, NEVER CUT (Eli, 2026-09-16): on a morning with three
  // duty misses the cap hid "13 sessions missing a WO" and "4 bookings with
  // no room" from the owner while a tech — who has no duty lines — saw them.
  // A data failure outranks queue pressure: anomalies always show, then up
  // to three of the rest.
  // ELI'S OWN STATEMENT LEAVES OUT THE STAFF DUTY-MISS LINES (Eli, 2026-12-22:
  // "i want to remove the notifications i get for the staff at the top of my
  // page, the flo box thats always red, its just not useful"). Three red
  // "Fernando missed…" lines every day stopped being news. Only on his own
  // view: viewing as a seat still shows that seat its own misses, the manager
  // and billing still see theirs, and Full briefing still has the whole
  // record. Data alarms (a session with no work order, a booking with no
  // room) and the COD-balance line are not duty lines and stay.
  const hideDutyMisses = isEli && effectiveView === 'eli'
  const alertsAll = (myDay?.briefing.bullets ?? []).filter(b => b.alert && !(hideDutyMisses && b.duty))
  const alertLines = ownerLite ? [] : [...alertsAll.filter(b => b.anomaly), ...alertsAll.filter(b => !b.anomaly).slice(0, 3)]
  // THE REVIEW LINE (Eli, 2026-09-07 — "Monday: he's got a ton from the
  // weekend; prioritize getting the WOs reviewed and ready for approval").
  // Same billingStage-derived count as the money tile, so Flo and the tile
  // can never disagree. Monday gets the weekend framing.
  const isMonday = clockNow.getDay() === 1
  const reviewLine = !ownerLite && pulse && pulse.review > 0
    ? `${isMonday ? 'Weekend catch-up: ' : ''}${pulse.review} work order${pulse.review === 1 ? '' : 's'} need${pulse.review === 1 ? 's' : ''} review — get ${pulse.review === 1 ? 'it' : 'them'} ready for approval.`
    : null
  const calmLine = (myDay?.briefing.bullets ?? []).find(b => !b.alert)
  // The owner-lite coda: their approvals, or nothing. Not the staff tally.
  const synopsisLine = ownerLite
    ? (approvals.length > 0
      ? `${approvals.length} work order${approvals.length === 1 ? '' : 's'} waiting on your approval.`
      : 'Nothing needs you today.')
    // composeBriefing's own synopsis counts the duty misses ("6 things need
    // you today — start with the longest backlog"), so with those lines gone
    // the tally is re-counted here from what is actually on the page.
    : hideDutyMisses
      ? (!myDay ? '…'
        : alertsAll.length > 1 ? `${alertsAll.length} things need you today.`
        : alertsAll.length === 1 ? 'One thing needs you today.'
        : reviewLine ? 'Nothing is on fire. The review queue is the one thing building.'
        : 'All clear.')
    : (myDay?.briefing.synopsis ?? '…')
  const landedNames = Array.from(new Set(landed.map(l => l.client)))
  const landedLine = landedNames.length > 0
    ? landedNames.length === 1
      ? `We landed ${landedNames[0]} today.`
      : `We landed ${landedNames.slice(0, -1).join(', ')} and ${landedNames[landedNames.length - 1]} today.`
    : null

  // ── The merged queue rows for the active tab. ──────────────────────────────
  function queueRows(): QueueRow[] {
    const rows: QueueRow[] = []
    if (qTab === 'mine') {
      for (const r of approvals) {
        rows.push({
          key: `ap-${r.workOrderId}`, kind: 'approve',
          text: `Approve — ${r.client}`,
          mn: formatCurrency(String(r.total)),
          href: '/billing',
        })
      }
      for (const t of tasks) {
        rows.push({ key: `t-${t.id}`, kind: 'task', text: taskLine(t), href: `/daily-ops?tab=flags&item=${t.id}` })
      }
      return rows
    }
    // A staff tab: the role's duty card (+ the viewer's own tasks when this IS
    // the viewer's seat — Eli peeking at Fernando doesn't see Fernando's tasks;
    // task visibility is RLS's job, not the dashboard's).
    const views = (myDay?.views ?? []).filter(v => v.isShown)
    for (const v of views) {
      const red = !v.done && (v.overdueDays > 0 || v.backlogDays > 0)
      rows.push({
        key: `d-${v.duty.id}`, kind: 'duty',
        text: v.duty.label,
        mn: v.overdueDays > 0 ? `${v.overdueDays}D LATE`
          : v.backlogDays > 0 ? `${v.backlogDays + 1} DAYS`
          : !v.isDue && !v.done ? 'NOT DUE' : undefined,
        red, done: v.done, duty: v,
      })
    }
    if (qTab === effectiveView) {
      for (const t of tasks) {
        rows.push({ key: `t-${t.id}`, kind: 'task', text: taskLine(t), href: `/daily-ops?tab=flags&item=${t.id}` })
      }
    }
    return rows
  }
  const qRows = queueRows()
  const qDone = qRows.filter(r => r.done).length

  // ── THE FULL LIST (Eli, 2026-09-24): the box is a door. The modal gets the
  // same views/tasks/approvals the box draws, so the two can't disagree; it
  // refreshes through the same loaders on any change.
  const [listOpen, setListOpen] = useState(false)
  // Own name for Mine, and for a staff viewer on their own seat; Eli viewing
  // as Fernando still reads Fernando.
  const listWho = (qTab === 'mine' || (!isEli && qTab === effectiveView))
    ? (profile?.display_name?.split(' ')[0] || 'Me')
    : (gridRows.find(g => g.role === dutyRole)?.who ?? (dutyRole === 'manager' ? 'Manager' : 'Billing'))
  const listRoleLabel = dutyRole === 'manager' ? 'Manager' : dutyRole === 'billing' ? 'Billing' : (isOwnerHere ? 'Owner' : '')
  const listIsOwnSeat = isOwnerHere || qTab === effectiveView
  const listSeatDuties = (myDay?.duties ?? []).filter(d => d.is_active && d.role === dutyRole)
  const refreshList = () => {
    loadMyDay()
    if (profile?.id) fetchMyTasks(profile.id).then(setTasks)
  }

  // ── Tonight's rooms. ───────────────────────────────────────────────────────
  const [dashEditBooking, setDashEditBooking] = useState<Booking | null>(null)
  // THE DAY ARROWS (Eli, 2026-10-12: "i want that dashboard cal to have the
  // little arrows to click between days. very helpful from the dashboard").
  // calDate was always the day this module shows; nothing could change it.
  // ‹ › step it a day, Today snaps back. Everything in the module already
  // follows calDate: the rooms, the PRS/ARS/ERS/TRS counts, and an empty
  // room's click (it books on the day being looked at, not on today).
  const calIsToday = calDate.toDateString() === new Date().toDateString()
  function shiftCalDay(n: number) {
    setCalDate(prev => { const d = new Date(prev); d.setDate(d.getDate() + n); return d })
  }
  function openNewRoomBooking(room: { venue: string; studio: string }) {
    const d = new Date(calDate)
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
    const date = d.toISOString().slice(0, 10)
    const params = new URLSearchParams({ newBooking: '1', location: room.venue, studio: room.studio, date })
    router.push(`/calendar?${params.toString()}`)
  }
  async function refreshDayBookings() {
    const d = new Date(calDate)
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
    const today = d.toISOString().slice(0, 10)
    const { data } = await supabase.from('bookings').select('*').lte('start_date', today).gte('end_date', today).order('from_time', { ascending: true })
    setBookings(await overlayDayTimes(data || [], today))
  }
  async function handleDashDelete() {
    if (!dashEditBooking) return
    // Blocks only — the popup shows no Delete for a session (billing hub only).
    if (!(await deleteBlock(dashEditBooking))) return
    setDashEditBooking(null)
    await refreshDayBookings()
  }

  // No cap (2026-09-07 — the Invoke hold fell off the end of a slice(0,6)):
  // the list lives in an n-qscroll, so a busy week scrolls instead of hiding.
  const holdsWeek = holds

  return (
    <>
      {/* One-time post-login welcome splash (unchanged). */}
      {showWelcome && (
        <div
          data-splash=""
          style={{
            position: 'fixed', inset: 0, zIndex: 100000,
            background: '#0b0a09',
            display: 'flex', flexDirection: 'column',
            alignItems: 'center', justifyContent: 'center',
            opacity: welcomeFading ? 0 : 1,
            transition: 'opacity 0.6s ease',
            animation: welcomeFading ? undefined : 'welcomeFadeIn 0.4s ease',
          }}
        >
          <div style={{ marginBottom: 2 }}><PRSFloIcon size={72} /></div>
          <div style={{ fontFamily: 'Inter', fontSize: 13, letterSpacing: '0.2em', color: 'rgba(242,239,231,.34)', textTransform: 'uppercase' }}>
            {greeting.toUpperCase()}
          </div>
          <div style={{
            fontFamily: 'Archivo Black', fontWeight: 400, fontSize: isMobile ? 48 : 64, color: '#f2efe7', lineHeight: 1.1, marginTop: 14, marginBottom: 108, textAlign: 'center',
            opacity: nameVisible ? 1 : 0,
            transform: nameVisible ? 'translateY(0)' : 'translateY(8px)',
            transition: 'opacity 0.6s ease, transform 0.6s ease',
          }}>
            {profile?.display_name || ' '}
          </div>
        </div>
      )}

      <div
        id="dashboard-content"
        className={`n-home${isMobile ? ' n-mobile' : ''}`}
        style={{ opacity: contentReady && !showWelcome ? 1 : 0, transition: 'opacity 0.3s ease', maxWidth: 1280, margin: '0 auto' }}
      >

      {/* HEADER — greeting label, title, view-as (Eli), datechip. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '2px 4px 16px', flexWrap: isMobile ? 'wrap' : undefined }}>
        <div>
          {/* THE STONE HEADER (locked T1, 2026-09-07): PARAMOUNT in Bebas — the
              building's own voice, distinct from Flo's Archivo. No motion, no
              glow up here; the header is stone. */}
          <h1 className="n-title" style={isMobile ? { fontSize: 30 } : undefined}>
            Paramount Recording Studios
          </h1>
          <div className="n-titlesub">
            {greeting}{viewedName ? ` ${viewedName}` : ''} · Hollywood, CA
          </div>
        </div>
        <div style={{ flex: 1 }} />
        {isEli && !isMobile && (
          <span className="n-seg" style={{ flexShrink: 0 }}>
            <button className={viewAs === 'eli' ? 'n-on' : ''} onClick={() => setViewAs('eli')}>Eli</button>
            <button className={viewAs === 'fernando' ? 'n-on' : ''} onClick={() => setViewAs('fernando')}>
              {gridRows.find(g => g.role === 'manager')?.who ?? 'Manager'}
            </button>
            <button className={viewAs === 'aaron' ? 'n-on' : ''} onClick={() => setViewAs('aaron')}>
              {gridRows.find(g => g.role === 'billing')?.who ?? 'Billing'}
            </button>
          </span>
        )}
        {!isMobile && (
          <div className="n-datechip" style={{ flexShrink: 0 }}>
            {clockDate.toUpperCase()}
            <small>{clockTime}</small>
          </div>
        )}
      </div>

      {/* ── THE STATEMENT ── */}
      <div className="n-statement">
        <div className="n-fhead">
          <PRSFloIcon size={26} />
          <span className="n-fname">Flo</span>
          <span className="n-label">· Your briefing · {clockNow.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
        </div>
        {/* TECH (Eli, 2026-09-16: "just bookings and tech stuff"): the
            statement is sessions + open tech flags, computed here. No Flo
            prose — the company briefing reads the whole business. */}
        {isTech ? (() => {
          const live = bookings.filter(b => !['cancelled'].includes(b.status ?? ''))
          const hot = techFlags.filter(f => flagIsHot(f))
          const rooms = Array.from(new Set(live.map(b => `${b.location ?? ''} ${b.studio ?? ''}`.trim()).filter(Boolean)))
          return (
            <>
              {hot.length > 0 && (
                <span className="n-ln n-red" style={{ fontSize: isMobile ? 17 : undefined }}>
                  {hot.length} tech flag{hot.length === 1 ? '' : 's'} open past 72h — {hot[0].text}{hot.length > 1 ? ` and ${hot.length - 1} more` : ''}.
                </span>
              )}
              <span className="n-ln" style={{ fontSize: isMobile ? 17 : undefined }}>
                {live.length === 0 ? 'No sessions on the books today.' : <>{live.length} session{live.length === 1 ? '' : 's'} today across <span className="n-grad">{rooms.length} room{rooms.length === 1 ? '' : 's'}</span>.</>}
              </span>
              <span className="n-ln n-dim">
                {techFlags.length === 0 ? 'Nothing open on the tech list.' : `${techFlags.length} open on the tech list${hot.length ? `, ${hot.length} aging` : ''}.`}
              </span>
            </>
          )
        })() : (<>
        {alertLines.map((b, i) => (
          <span key={i} className="n-ln n-red" style={{ fontSize: isMobile ? 17 : undefined }}>{b.text}</span>
        ))}
        {reviewLine && (
          <span className="n-ln n-warmln" style={{ fontSize: isMobile ? 17 : undefined }}>{reviewLine}</span>
        )}
        {landedLine && (
          <span className="n-ln" style={{ fontSize: isMobile ? 17 : undefined }}>
            We landed <span className="n-grad">{landedNames.slice(0, -1).join(', ')}{landedNames.length > 1 ? ' and ' : ''}{landedNames[landedNames.length - 1]}</span> today.
          </span>
        )}
        {alertLines.length === 0 && !landedLine && calmLine && !ownerLite && (
          <span className="n-ln" style={{ fontSize: isMobile ? 17 : undefined }}>{calmLine.text}</span>
        )}
        <span className="n-ln n-dim">{synopsisLine}</span>
        </>)}
        {/* THE 8:50 BRIEFING (2026-09-07) — Flo's first real AI: the cron
            reads the night's notes, flags, holds and the duty/task record and
            writes today's briefing. The affordance only exists when a briefing
            does; the statement above stays deterministic and authoritative for
            numbers. ("Ask Flo" chat is phase 2 — this repurposes its slot.) */}
        <div style={{ display: 'flex', gap: 18, alignItems: 'baseline' }}>
          {briefing && (
            <div className="n-askflo" style={{ cursor: 'pointer' }} onClick={() => setBriefOpen(true)}>
              Full briefing →
            </div>
          )}
          {canBrief && (
            <div
              className="n-askflo"
              style={{ cursor: briefBusy ? 'default' : 'pointer', opacity: briefBusy ? 0.55 : undefined }}
              onClick={briefNow}
            >
              {briefBusy ? 'Flo is reading the room…' : briefing ? 'Re-brief ↻' : 'Brief me now →'}
            </div>
          )}
          {briefErr && <div className="n-askflo" style={{ color: 'var(--n-hot)' }}>{briefErr}</div>}
        </div>
      </div>

      {unsubOpen && unsub.length > 0 && (
        <div className="n-bmwrap" style={{ zIndex: 10007 }} onClick={dismissUnsub}>
          <div className="n-bmodal" onClick={e => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <div className="n-bmhead">
              <span style={{ width: 22, height: 22, borderRadius: 99, background: 'var(--c-st-hot)', color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'Inter', fontWeight: 800, fontSize: 13, flexShrink: 0 }}>!</span>
              <b>{unsub.length === 1 ? 'Last night: a work order was never submitted' : `Last night: ${unsub.length} work orders were never submitted`}</b>
              <span className="n-bmx" onClick={dismissUnsub}>✕</span>
            </div>
            <p className="n-bmln" style={{ fontSize: 13.5, lineHeight: 1.55, opacity: 0.8 }}>
              Nobody has said what happened in {unsub.length === 1 ? 'that room' : 'those rooms'}. Fix {unsub.length === 1 ? 'it' : 'them'} today — {unsub.length === 1 ? 'it' : 'they'} won&rsquo;t appear here again, only as a red flag in the billing hub.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
              {unsub.map(o => (
                <div
                  key={`${o.bookingId}-${o.date}`}
                  onClick={() => openUnsub(o)}
                  style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'var(--n-wash)', borderRadius: 12, padding: '9px 12px', cursor: 'pointer' }}
                >
                  <span style={{ fontFamily: 'DM Mono, ui-monospace, monospace', fontSize: 11.5, fontWeight: 600, color: 'var(--c-st-hot)', width: 92, flexShrink: 0 }}>{fmtUnsubDay(o.date)}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {STUDIO_SHORT[o.location] ?? o.location} {o.room} · {o.client}
                    </span>
                    <span style={{ display: 'block', fontSize: 11, opacity: 0.6 }}>
                      {o.woNumber ?? 'No work order'} · {o.closedBy ? `closed by ${o.closedBy}` : 'nobody closed out in the app'}
                    </span>
                  </span>
                  <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: '.05em', textTransform: 'uppercase', opacity: 0.6, flexShrink: 0 }}>Open →</span>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
              <button
                onClick={() => { dismissUnsub(); router.push('/billing') }}
                style={{ flex: 1, minHeight: 44, borderRadius: 12, border: 'none', cursor: 'pointer', background: 'var(--n-ink)', color: 'var(--n-stage)', fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, fontSize: 13, letterSpacing: '0.03em' }}
              >Billing hub →</button>
              <button
                onClick={dismissUnsub}
                style={{ minHeight: 44, padding: '0 18px', borderRadius: 12, border: 'none', cursor: 'pointer', background: 'var(--n-wash)', color: 'var(--n-ink2)', fontSize: 13, fontWeight: 700 }}
              >Later today</button>
            </div>
          </div>
        </div>
      )}

      {guidePop && (
        <div className="n-bmwrap" style={{ zIndex: 10006 }} onClick={() => dismissGuide(false)}>
          <div className="n-bmodal" onClick={e => e.stopPropagation()} style={{ maxWidth: 460 }}>
            <div className="n-bmhead">
              <PRSFloIcon size={22} />
              <b>The Owner&apos;s Page</b>
              <span className="n-bmx" onClick={() => dismissGuide(false)}>✕</span>
            </div>
            <p className="n-bmln" style={{ fontSize: 16, lineHeight: 1.6 }}>
              A one-page map of your day — the dashboard, the CRM, and the billing hub.
              What every color means, and where approvals and COD live. Two minutes,
              big print, always in Training if you want it later.
            </p>
            <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
              {/* Ink-fill primary (the noir small-element convention) — status
                  colours stay status (§5), so no green CTA. */}
              <button
                onClick={() => dismissGuide(true)}
                style={{ flex: 1, minHeight: 46, borderRadius: 12, border: 'none', cursor: 'pointer', background: 'var(--n-ink)', color: 'var(--n-stage)', fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, fontSize: 13, letterSpacing: '0.03em' }}
              >Read it now →</button>
              <button
                onClick={() => dismissGuide(false)}
                style={{ minHeight: 46, padding: '0 18px', borderRadius: 12, border: 'none', cursor: 'pointer', background: 'var(--n-wash)', color: 'var(--n-ink2)', fontSize: 13, fontWeight: 700 }}
              >Later</button>
            </div>
          </div>
        </div>
      )}

      {briefOpen && briefing && (
        <div className="n-bmwrap" onClick={() => setBriefOpen(false)}>
          <div className="n-bmodal" onClick={e => e.stopPropagation()}>
            <div className="n-bmhead">
              <PRSFloIcon size={22} />
              <b>The 8:50 briefing</b>
              <span className="n-bmdate">{fmtBriefDate(briefing.date)}</span>
              <span className="n-bmx" onClick={() => setBriefOpen(false)}>✕</span>
            </div>
            {briefing.shared.map((ln, i) => briefLine(ln, `s${i}`))}
            {/* THE AUDIENCE RULING (Eli): each person sees their own seat's
                accountability. Sliced by REAL role — the view-as toggle
                previews layouts, not people's mail. OWNERS SEE ONE BRIEFING
                (Eli, 2026-09-24): the shared part + "Across the seats". The
                per-seat versions used to stack underneath — four briefings in
                one window, "confusing" — and now fold under a link at the
                foot for the times he wants to check what a seat was told. */}
            {(() => {
              const seatDefs: { key: 'manager' | 'billing' | 'asst_manager'; label: string }[] = [
                { key: 'manager', label: gridRows.find(g => g.role === 'manager')?.who ?? 'Manager' },
                { key: 'billing', label: gridRows.find(g => g.role === 'billing')?.who ?? 'Billing' },
                { key: 'asst_manager', label: 'Asst Mgr' },
              ]
              const role = profile?.role
              // ownerLite (Adam, Mike): the shared part above is their whole
              // briefing — no seat slices, no "Across the seats".
              const isOwnerRole = isEli
              const seats = isOwnerRole
                ? seatDefs
                : seatDefs.filter(s => s.key === role)
              return (
                <>
                  {isOwnerRole && (briefing.slices.owner?.length ?? 0) > 0 && (
                    <div className="n-bmseat">
                      <div className="n-bmseathd">Across the seats</div>
                      {briefing.slices.owner!.map((ln, i) => briefLine(ln, `o${i}`))}
                    </div>
                  )}
                  {!isOwnerRole && seats.map(s => (briefing.slices[s.key]?.length ?? 0) > 0 && (
                    <div key={s.key} className="n-bmseat">
                      <div className="n-bmseathd">For you</div>
                      {briefing.slices[s.key]!.map((ln, i) => briefLine(ln, `${s.key}${i}`))}
                    </div>
                  ))}
                  {isOwnerRole && seats.some(s => (briefing.slices[s.key]?.length ?? 0) > 0) && (
                    <>
                      <button
                        type="button"
                        onClick={() => setBriefSeatsOpen(v => !v)}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--n-ink3)', font: 'inherit', fontSize: 10.5, fontWeight: 700, textDecoration: 'underline', padding: '10px 0 0' }}
                      >
                        What each seat was told · {briefSeatsOpen ? 'hide ▴' : 'show ▾'}
                      </button>
                      {briefSeatsOpen && seats.map(s => (briefing.slices[s.key]?.length ?? 0) > 0 && (
                        <div key={s.key} className="n-bmseat">
                          <div className="n-bmseathd">{s.label}</div>
                          {briefing.slices[s.key]!.map((ln, i) => briefLine(ln, `${s.key}${i}`))}
                        </div>
                      ))}
                    </>
                  )}
                </>
              )
            })()}
            <div className="n-bmfoot">Written by Flo from last night's notes, the open flags, this week's holds, and the duty record. The numbers above the fold are computed live — this is the reading.</div>
          </div>
        </div>
      )}

      {/* ── ROW 1 (Eli 2026-09-07): CRM + Money LEAD — the business numbers outrank the day view. Slimmed to ~1/4 of the page. ── */}
      {/* Tech sees neither (2026-09-16): one portal, the open Tech flags. */}
      {isTech ? (
      <div className="n-row2">
        <div className="n-portal" onClick={() => router.push('/daily-ops?tab=flags')}>
          <div className="n-pt"><b>Flags — tech</b><span className="n-arrow">→</span></div>
          <div className="n-pbody">
            <div className="n-pleft">
              <div>
                <div className="n-pipebig">{techFlags.length}</div>
                <div className="n-pipesub">open</div>
              </div>
              <div className="n-pstat">
                <span className="n-chip n-h">{techFlags.filter(f => flagIsHot(f)).length} over 72h</span>
              </div>
            </div>
            <div className={`n-inqblock${techFlags.length === 0 ? ' n-quietblock' : ''}`}>
              {techFlags.length === 0 ? (
                <div className="n-inqk">Nothing open — the buildings are quiet</div>
              ) : techFlags.slice(0, 3).map(f => (
                <div key={f.id} className="n-who" style={{ color: flagIsHot(f) ? 'var(--c-st-hot)' : undefined }}>
                  {f.text}
                  <span className="n-src"> · {[studioCode(f.studio), f.kind ? KIND_LABEL[f.kind] : null, flagAge(f.created_at)].filter(Boolean).join(' · ')}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      ) : (
      <div className="n-row2">

        <div className="n-portal" onClick={() => router.push('/crm')}>
          <div className="n-pt"><b>CRM — pipeline</b><span className="n-arrow">→</span></div>
          <div className="n-pbody">
            <div className="n-pleft">
              <div>
                <div className="n-pipebig">{loading ? '–' : pipe.total}</div>
                <div className="n-pipesub">active leads</div>
              </div>
              <div className="n-pstat">
                <span className="n-chip n-h">{pipe.hot} hot</span>
                <span className="n-chip n-wchip">{pipe.warm} warm</span>
                <span className="n-chip n-u">{pipe.uncontacted} uncon</span>
              </div>
            </div>
            <div className={`n-inqblock${inquiries.length === 0 ? ' n-quietblock' : ''}`}>
              {inquiries.length === 0 ? (
                <div className="n-inqk">No new inquiries</div>
              ) : (
                <>
                  <div className="n-inqk"><span className="n-pulse" />{inquiryCount || inquiries.length} new inquir{(inquiryCount || inquiries.length) === 1 ? 'y' : 'ies'}</div>
                  {inquiries.slice(0, 2).map(q => (
                    <div key={q.id} className="n-who">
                      {q.name} <span className="n-src">· web form{q.createdAt ? ` · ${shortDayLabel(q.createdAt.slice(0, 10))}` : ''}</span>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        </div>

        <div className="n-portal" onClick={() => router.push('/billing')}>
          <div className="n-pt"><b>The money — where billing is at</b><span className="n-arrow">→</span></div>
          <div className="n-stagegrid">
            <div className="n-stile n-hotf">
              {/* Whole dollars — cents made the figure bleed out of its tile. */}
              <div className="n-bn">${Math.round(codOut.total).toLocaleString('en-US')}</div>
              <div className="n-bk">COD out{codOut.worst > 0 ? ` · worst ${codOut.worst}d` : ''}</div>
            </div>
            {/* Colours mirror the billing badges (Eli 2026-09-07): review =
                amber (work in front of you), approval = blue (waiting on an
                owner). */}
            <div className="n-stile n-warmt">
              <div className="n-bn">{pulse?.review ?? '–'}</div>
              <div className="n-bk">WOs need review</div>
            </div>
            <div className="n-stile n-coldt">
              <div className="n-bn">{pulse?.approval ?? '–'}</div>
              <div className="n-bk">Wait on approval{pulse && pulse.approvalTotal > 0 ? ` · ${formatCurrency(String(pulse.approvalTotal))}` : ''}</div>
            </div>
            <div className="n-stile n-okt">
              <div className="n-bn">{pulse?.send ?? '–'}</div>
              <div className="n-bk">Ready to go out</div>
            </div>
          </div>
        </div>
      </div>
      )}

      {/* ── ROW 2: Tonight · Your list · Landed & in the air ── */}
      <div className="n-row1">

        <div className="n-portal" style={{ cursor: 'pointer' }} onClick={() => setListOpen(true)} title="Open the full list">
          <div className="n-pt">
            <b>Your list</b>
            {effectiveView === 'eli' && isEli && (
              <span className="n-qtabs" onClick={e => e.stopPropagation()}>
                <button className={qTab === 'mine' ? 'n-on' : ''} onClick={() => setQTab('mine')}>Mine</button>
                <button className={qTab === 'fernando' ? 'n-on' : ''} onClick={() => setQTab('fernando')}>
                  {gridRows.find(g => g.role === 'manager')?.who ?? 'Mgr'}
                </button>
                <button className={qTab === 'aaron' ? 'n-on' : ''} onClick={() => setQTab('aaron')}>
                  {gridRows.find(g => g.role === 'billing')?.who ?? 'Billing'}
                </button>
              </span>
            )}
            <span className="n-prog">{qDone} of {qRows.length}</span>
            <span className="n-arrow" style={{ marginLeft: 8 }}>→</span>
          </div>
          <div className="n-qscroll" onClick={e => e.stopPropagation()}>
            {qRows.map(r => (
              <div
                key={r.key}
                className={`n-q${r.done ? ' n-done' : ''}${r.red ? ' n-redq' : ''}`}
                style={{ opacity: savingDuty && r.duty?.duty.id === savingDuty ? 0.5 : undefined }}
                onClick={() => {
                  if (r.duty) toggleDuty(r.duty)
                  else if (r.href) router.push(r.href)
                }}
              >
                <span className="n-bx" />
                <span className={`n-tag${r.kind === 'approve' ? ' n-ap' : ''}`}>{r.kind}</span>
                {/* The whole label on hover (2026-10-21). A tap here toggles
                    the duty done, so "tap to open" lives in the full pop-up
                    (YourListModal), not on the tile. */}
                <span className="n-tx" title={r.text}>{r.text}</span>
                {r.mn && <span className="n-mn">{r.mn}</span>}
              </div>
            ))}
            {qRows.length === 0 && <div className="n-quiet">Quiet — nothing on you today.</div>}
            {qRows.length > 0 && qRows.length < 6 && qRows.every(r => r.done) && (
              <div className="n-quiet">All clear.</div>
            )}
          </div>
        </div>

        <div className="n-portal" onClick={() => router.push('/calendar')}>
          <div className="n-pt">
            {/* The title sits in a fixed-width slot so › stays under the
                pointer while you click through a week (house rule: boxes do
                not move). Clicks here never open the calendar page. */}
            <span className="n-daynav" onClick={e => e.stopPropagation()}>
              <button type="button" className="n-daybtn" aria-label="Previous day" title="Previous day" onClick={() => shiftCalDay(-1)}>‹</button>
              <b>{calIsToday ? (isMobile ? 'Today' : "Today's sessions") : calDate.toLocaleDateString('en-US', { weekday: isMobile ? 'short' : 'long', month: 'short', day: 'numeric' })}</b>
              <button type="button" className="n-daybtn" aria-label="Next day" title="Next day" onClick={() => shiftCalDay(1)}>›</button>
              {!calIsToday && (
                <button type="button" className="n-daytoday" title="Back to today" onClick={() => setCalDate(new Date())}>Today</button>
              )}
            </span>
            <span className="n-loccount" style={{ marginLeft: 'auto' }} onClick={e => e.stopPropagation()}>
              {LOC_CHIPS.map(lc => {
                const n = bookings.filter(b => b.location === lc.venue && b.status === 'confirmed').length
                return <span key={lc.code} className={n > 0 ? 'n-live' : ''}>{lc.code} {n}</span>
              })}
            </span>
            <span className="n-arrow">→</span>
          </div>
          {loading ? (
            <div className="n-quiet">Loading…</div>
          ) : (
            <div className="n-rgrid" onClick={e => e.stopPropagation()}>
              {ROOMS.map(room => {
                // EVERY session in the room, not the first one (Eli, 2026-09-21:
                // "dashboard cal does not show if there are two sessions in one
                // day. only shows the first session"). A day session and a night
                // session in the same room are two blocks in one card, each
                // wearing its own status colour, each opening its own WO.
                const inRoom = bookings.filter(b => b.location === room.venue && b.studio === room.studio)
                if (inRoom.length === 0) {
                  return (
                    <div
                      key={room.label}
                      className="n-rc"
                      style={{ cursor: room.bookable === false ? 'default' : 'pointer', opacity: .55 }}
                      onClick={room.bookable === false ? undefined : () => openNewRoomBooking(room)}
                    >
                      <span className="n-rn">{room.label}</span>
                    </div>
                  )
                }
                if (inRoom.length === 1) {
                  const booking = inRoom[0]
                  const eng = initials(booking.engineer_name)
                  const asst = initials(booking.assistant_name)
                  return (
                    <div
                      key={room.label}
                      className={`n-rc${roomFill(booking.status)}`}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setDashEditBooking(booking)}
                    >
                      <span className="n-rn">{room.label}</span>
                      <div className="n-a">{booking.artist || booking.client_name || booking.label || '—'}</div>
                      <div className="n-c">{booking.label || booking.client_name || ''}</div>
                      <div className="n-tm">{[booking.from_time, booking.to_time].filter(Boolean).join('–')}</div>
                      {(eng || asst) && <span className="n-eng">{eng ? `1ST-${eng}` : `2ND-${asst}`}</span>}
                    </div>
                  )
                }
                return (
                  <div key={room.label} className="n-rc n-multi">
                    <span className="n-rn n-rn-multi">{room.label} · {inRoom.length} sessions</span>
                    {inRoom.map(booking => {
                      const eng = initials(booking.engineer_name)
                      const asst = initials(booking.assistant_name)
                      return (
                        <div
                          key={booking.id}
                          className={`n-rs${roomFill(booking.status)}`}
                          style={{ cursor: 'pointer' }}
                          onClick={() => setDashEditBooking(booking)}
                        >
                          <div className="n-a">{booking.artist || booking.client_name || booking.label || '—'}</div>
                          <div className="n-tm">{[booking.from_time, booking.to_time].filter(Boolean).join('–')}</div>
                          {(eng || asst) && <span className="n-eng">{eng ? `1ST-${eng}` : `2ND-${asst}`}</span>}
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="n-portal" onClick={() => router.push('/calendar')}>
          <div className="n-pt"><b>Landed & in the air</b><span className="n-arrow">→</span></div>
          <div className="n-landhead">Landed today</div>
          {landedNames.length === 0 ? (
            <div className="n-quiet" style={{ paddingBottom: 10 }}>Nothing landed yet today.</div>
          ) : (
            <div className="n-landed">
              {landedNames.map(n => <span key={n} className="n-land">{n}</span>)}
            </div>
          )}
          <div className="n-landhead">Holds to check — next 7 days</div>
          <div className="n-qscroll">
            {holdsWeek.length === 0 && <div className="n-quiet">No holds — the week is open.</div>}
            {holdsWeek.map(h => (
              <div key={h.bookingId} className="n-holdrow">
                <span className="n-d">{shortDayLabel(h.date)}</span>
                <b>{h.artist || h.client}</b>
                <span className="n-chip n-w">{roomChip(h.location, h.studio)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Booked room card → the Work Order directly (Step 8 — the WO IS the booking). */}
      {listOpen && (
        <YourListModal
          who={listWho}
          roleLabel={listRoleLabel}
          seatRole={dutyRole}
          viewer={profile}
          isOwnSeat={listIsOwnSeat}
          approvals={qTab === 'mine' ? approvals : []}
          views={qTab === 'mine' ? [] : (myDay?.views ?? [])}
          tasks={qTab === 'mine' || qTab === effectiveView ? tasks : []}
          seatDuties={listSeatDuties}
          savingDutyId={savingDuty}
          onToggleDuty={toggleDuty}
          onGoto={href => { setListOpen(false); router.push(href) }}
          onChanged={refreshList}
          onClose={() => setListOpen(false)}
        />
      )}
      {dashEditBooking && (
        <WorkOrderPopup
          booking={dashEditBooking}
          onClose={() => { setDashEditBooking(null); refreshDayBookings() }}
          onSaved={refreshDayBookings}
          onDelete={handleDashDelete}
        />
      )}

      </div>
    </>
  )
}
