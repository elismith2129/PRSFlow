'use client'
// ─────────────────────────────────────────────────────────────────────────────
// /billing — the invoice hub, v2 (docs/design-refs/billing-hub-v2.html).
//
// Replaces /wo-hub AND the Dropbox folder system. Eli's folders were a status
// field he maintained by hand; here they are derived from the work order, so the
// filing disappears and the window he already looks at becomes the app.
//
// WHY v1 HAD NINE TABS AND THIS HAS SEVEN ACROSS TWO PIPELINES:
// Eli, 2026-08-11 — "open, needs invoice can be combined with status info on the
// line items… an open WO is not ready to be finished, a finished WO is not ready
// to be approved until it has an invoice, a combined WO and invoice isn't ready
// to send until approved." Exactly right: those were never four PLACES. They are
// one package being assembled, and v1 modelled each rung as its own room. They
// collapse into In progress, and the rungs become three lights on the row.
//
// And the other half of the bloat: BILLING AND COD ARE DIFFERENT PIPELINES.
// Billing assembles over days or weeks; COD money is already in and just needs
// checking. Forcing both through one set of tabs is what made nine feel
// necessary. They share a work order and nothing else, so they get a toggle.
//
// Ported from the approved mock per the port protocol — values from the
// reference file, not from prose. Mock polarity is inverted (mock dark =
// data-theme="dark"; app dark = the ABSENCE of the attribute), so tokens are
// used directly and no [data-theme] rules are written here.
//
// RULINGS honoured:
//   · SEARCH OVERRIDES EVERYTHING — every bucket, both pipelines, closed
//     included. Searching within the current tab would mean guessing the right
//     folder before you can find anything: the exact Dropbox problem this page
//     removes.
//   · UPCOMING IS PINNED BELOW THE PAGER, not a footer row inside the list — a
//     footer row in a paginated list falls onto page 3.
//   · APPROVAL IS OWNERS ONLY. The button is hidden for everyone else, and a
//     Postgres trigger enforces it regardless of what the UI does.
//   · CLICK THE ROW to open it (single click since 2026-09-01). No Open-WO
//     button — opening a record to read it is navigation, not an action.
//     Before the invoice it opens the work order; after, it opens the PACKAGE
//     (both documents, one window).
//   · THE STAGE BADGE REPLACED THE LIGHTS on the billing side (Eli,
//     2026-09-03, mock billing-badges-po-simple.html): one badge names where
//     the row is; the button column is only ever the next real act — Add PO,
//     Download, Mark sent, Mark paid. Approve lives in the strip; Attach and
//     re-queue are the drop gesture.
//   · DOWNLOAD AND SENT ARE TWO ACTS. PRSFlo builds ONE merged black-and-white
//     PDF (work order + invoice); a person emails it. So Download records only
//     that the file was built, and Mark sent is the human confirmation. A
//     package built but not sent for two days goes hot — that reminder is what
//     makes the split safe rather than merely honest.
//   · PAGINATION: 20 on In progress (the daily working list), 10 elsewhere.
// ─────────────────────────────────────────────────────────────────────────────

import { useReloadOnReturn } from '@/hooks/useReloadOnReturn'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase, type Booking } from '@/lib/supabase'
import { WorkOrderPopup } from '@/components/calendar/WorkOrderPopup'
import { ApCard, type ApProfile } from '@/components/billing/ApCard'
import { useUserProfile } from '@/hooks/useUserProfile'
import { CollectNotesModal, useCollectNoteCounts, NotesButton } from '@/components/billing/CollectNotes'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useWoInvoicesVersion } from '@/hooks/useWoInvoicesVersion'
import { formatCurrency, profileInitials } from '@/lib/format'
import { toast } from '@/components/ui/Toaster'
import { deleteWorkOrderEverywhere, fetchDeleted, type DeletedEntry } from '@/lib/deleteSession'
import { DeletedPanel } from '@/components/billing/DeletedLog'
import { RemovedHoldsPanel } from '@/components/billing/RemovedHolds'
import { Hint } from '@/components/ui/Hint'
import { PageTop } from '@/components/layout/PageTop'
import { DateStep } from '@/components/layout/DateStep'
import { CalendarPeek } from '@/components/calendar/CalendarPeek'
import { currentMonth, shiftMonth, monthLabel } from '@/lib/tenants'
import { FinancialsView } from '@/components/billing/FinancialsView'
import { TenantsView } from '@/components/billing/TenantsView'
import {
  fetchInvoices, searchRows, paymentHitLabel, rowsInBucket, bucketCounts, paginate,
  pageCount, summarise, isPastDue, bucketLabel, tabsFor, hasCodAlert, nextAction,
  approveInvoice, rejectInvoice, previewPackageUrl,
  markSent, markPaid, undoSent, undoPaid, closeInvoice, reopenInvoice,
  uploadInvoiceDoc, detachInvoice, canDetachInvoice, signedInvoiceUrl, signedPackageUrl, downloadPackage, pullBack, markDownloaded,
  pipelineCount, recordPoNumber, setNoPoNeeded, setPoRequested, billingStage, sortByColumn,
  downloadBlankWorkOrder, staleDownloads, pageSizeFor, approvalQueue,
  BILLING_LIGHTS, COD_LIGHTS,
  type InvoiceRow, type BucketKey, type ClosedReason, type Pipeline,
  CLOSED_REASONS, closedReasonLabel,
  type SortCol, type StageKey, stageGroup,
} from '@/lib/billing'
import { readParam, useAddress } from '@/lib/navMemory'

export default function BillingPage() {
  const { profile, loading: profileLoading } = useUserProfile()
  const isMobile = useIsMobile()

  const isEli = profile?.email === 'eli@paramountrecording.com'
  const isOwner = isEli || profile?.role === 'owner'
  // DELETE + RECOVER: owner, manager, billing (Eli, 2026-10-05 — "I do want
  // Lori and Fernando to be able to do this"). The database checks the same
  // three roles again inside delete_with_archive().
  const canDelete = isOwner || profile?.role === 'manager' || profile?.role === 'billing'

  const [rows, setRows] = useState<InvoiceRow[]>([])
  const [loading, setLoading] = useState(true)
  const [pipeline, setPipeline] = useState<Pipeline>('billing')
  // FINANCIALS IS A THIRD TITLE, NOT A TAB (2026-08-20). The pipeline words ARE
  // the page heading (ruling 2026-08-13), so the one control that changes what
  // the whole screen is about already lives there — putting revenue anywhere
  // else would mean two controls of that kind on one page. It is deliberately
  // NOT a `Pipeline` value: `Pipeline` types the invoice buckets, and revenue
  // history has no bucket, no row and no next action. Widening that union to
  // carry a view mode would put a non-pipeline through every function in
  // lib/billing that switches on it.
  // TENANTS joined the heading 2026-09-02 (rent board + the Mustard shared-
  // runner sheet) — same shape as Financials: a view, deliberately NOT a
  // `Pipeline` value, rendered as its own branch.
  // PETTY CASH LEFT THIS HEADING (Eli, 2026-09-24) for its own route at
  // /petty-cash, under Billing in the rail beside Client AP Protocols. It sat
  // here for a day and it was the wrong shelf: these words are PIPELINES and
  // views of one thing — invoices — and a month of cash movements is none of
  // those. Up here it also competed with the COD toggle, which is in the title
  // on purpose so nobody forgets COD (ruling 2026-08-13).
  const [view, setView] = useState<'invoices' | 'financials' | 'tenants'>('invoices')
  const [tab, setTab] = useState<BucketKey>('progress')
  // COD TABS ARE LATCHES (Eli, 2026-08-19: "make the latching buttons only on
  // COD… say COD in progress and balance due. that way we dont miss
  // anything"). Independent toggles, several can be on, the merged list wears
  // per-row bin badges. Billing keeps plain single tabs — its buckets are
  // sequential stages, not parallel queues. Same family as the CRM
  // multi-select status tabs: persisted, last latch can't turn off.
  // COD lands on Balance due + Needs review (Eli, 2026-09-16) — the two bins
  // with work in them. In progress is sessions still running; nothing to do.
  const [codBins, setCodBins] = useState<Set<BucketKey>>(new Set(['balance', 'review']))
  useEffect(() => {
    try {
      const s = sessionStorage.getItem('prsflo-billing-cod-bins-v2')
      if (s) { const arr = JSON.parse(s) as BucketKey[]; if (Array.isArray(arr) && arr.length) setCodBins(new Set(arr)) }
    } catch { /* first visit */ }
  }, [])
  useEffect(() => {
    try { sessionStorage.setItem('prsflo-billing-cod-bins-v2', JSON.stringify([...codBins])) } catch { /* private mode */ }
  }, [codBins])
  // NAV MEMORY (Eli, 2026-11-09 — lib/navMemory, nav-memory-options.html).
  // The hub's position lives in the address: ?v=billing|cod|tenants|financials,
  // ?tab=<bucket> on Billing, ?bins=a,b on COD. Restored once after mount
  // (same shape as the sessionStorage restore above — a lazy initializer
  // reading window would mismatch the server render); from then on every
  // change rewrites the address in place, and the rail's Billing link brings
  // you back to it. The bins stay in sessionStorage too: that is the
  // "latch" memory for a fresh /billing with no query.
  const addrRestored = useRef(false)
  useEffect(() => {
    if (addrRestored.current) return
    addrRestored.current = true
    const v = readParam('v')
    if (v === 'tenants' || v === 'financials') setView(v)
    else if (v === 'billing' || v === 'cod') {
      setView('invoices'); setPipeline(v)
      const t = readParam('tab') as BucketKey | null
      const keys = tabsFor(v).map(b => b.key)
      if (v === 'billing') setTab(t && keys.includes(t) ? t : keys[0])
      else {
        const bins = (readParam('bins') ?? '').split(',').filter((k): k is BucketKey => keys.includes(k as BucketKey))
        if (bins.length) setCodBins(new Set(bins))
      }
    }
  }, [])
  const addrView = view === 'invoices' ? pipeline : view
  // THE PEEK (option C, 2026-11-09): ▤ Calendar in the page top slides this
  // week over the hub without leaving it. components/calendar/CalendarPeek.
  const [peek, setPeek] = useState(false)
  useAddress(
    {
      v: addrView === 'billing' ? undefined : addrView,       // default view leaves a clean address
      tab: addrView === 'billing' && tab !== tabsFor('billing')[0].key ? tab : undefined,
      bins: addrView === 'cod' ? [...codBins].join(',') : undefined,
    },
    addrView === 'tenants' ? 'Tenants'
      : addrView === 'financials' ? 'Financials'
      : addrView === 'cod' ? `COD · ${[...codBins].map(bucketLabel).join(' + ')}`
      : bucketLabel(tab),
  )
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [busy, setBusy] = useState<string | null>(null)
  // COLUMN SORT — billing only (Eli, 2026-09-03: sort, never filter). Date
  // desc is the default and the only order that shows the day dividers.
  const [sortCol, setSortCol] = useState<SortCol>('queue')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  // THE ADD-PO STRIP (Eli, 2026-09-03) — a fold under the row, not a modal.
  // One open at a time; the row id is the key.
  const [poFor, setPoFor] = useState<string | null>(null)
  const [poNum, setPoNum] = useState('')
  const [poFile, setPoFile] = useState<File | null>(null)
  const [closing, setClosing] = useState<InvoiceRow | null>(null)
  // DELETE WO: the ONE place a session's work order can be deleted (the WO
  // popup's Delete is gone for sessions — 2026-10-05). Owner / manager /
  // billing. Typed confirmation. Every delete is kept whole in the deleted
  // log (the Deleted WOs tab, beside Removed holds) and can be recovered from there.
  const [deleting, setDeleting] = useState<InvoiceRow | null>(null)
  const [deleteTyped, setDeleteTyped] = useState('')
  async function confirmDelete() {
    if (!deleting || busy) return
    const r = deleting
    setBusy(r.workOrderId)
    const res = await deleteWorkOrderEverywhere(r.workOrderId)
    setBusy(null)
    if (res.ok) {
      // A tentative session is a hold: it is listed under the Removed holds tab.
      toast(res.kind === 'hold'
        ? `${r.woNumber || 'Hold'} removed — kept under the Removed holds tab`
        : `${r.woNumber || 'Work order'} deleted — kept under the Deleted WOs tab`)
      setDeleting(null); setDeleteTyped(''); await load(); await loadHolds()
    }
    else toast(`Could not delete — ${res.reason ?? 'unknown error'}`)
  }
  const [moreFor, setMoreFor] = useState<InvoiceRow | null>(null)
  // COLLECTION NOTES (Eli, 2026-09-24): the ✎ beside ⋯. Counts drive the dot;
  // the modal holds the log. components/billing/CollectNotes.tsx.
  const [notesFor, setNotesFor] = useState<InvoiceRow | null>(null)
  const noteCounts = useCollectNoteCounts()
  // AP submission card (2026-09-08). Reference only — it gates nothing.
  // The row carries apProfileId so the chip can render without a lookup; the
  // profile body is fetched on open, because 20 rows do not need 20 procedures
  // loaded to show one.
  const [apFor, setApFor] = useState<InvoiceRow | null>(null)
  const [apProfile, setApProfile] = useState<ApProfile | null>(null)
  useEffect(() => {
    if (!apFor?.apProfileId) { setApProfile(null); return }
    let alive = true
    ;(async () => {
      const { data } = await supabase
        .from('ap_profiles').select('*').eq('id', apFor.apProfileId).limit(1)
      if (alive) setApProfile((data?.[0] as ApProfile) ?? null)
    })()
    return () => { alive = false }
  }, [apFor?.apProfileId])
  const [openBooking, setOpenBooking] = useState<Booking | null>(null)
  // THE PACKAGE: the work order and the invoice in one window, opened by
  // double-clicking the row once an invoice exists.
  const [pkg, setPkg] = useState<{ row: InvoiceRow; booking: Booking } | null>(null)
  // THE SITTING (Eli, 2026-10-26: "a small nav at the top where i can see
  // whats next and previous in the pipeline"). When an owner opens an approval
  // package, the queue is snapshotted so the cards across the top of the
  // window stay put while they work — an approved package leaves `approvals`
  // on the next load, but keeps its card (dimmed, APPROVED) until the window
  // closes. Cleared on close. docs/design-refs/approval-queue-options.html.
  const [approvalsAll, setApprovalsAll] = useState(false)
  const [sitting, setSitting] = useState<{ rows: InvoiceRow[]; decided: Record<string, 'ok' | 'ret'> } | null>(null)
  const [dragOver, setDragOver] = useState<string | null>(null)
  /** The page-level ⋯ menu. Rare actions that belong to the PAGE, not a row. */
  const [pageMenu, setPageMenu] = useState(false)
  // TENANTS' controls live in the page top (2026-10-13): the ‹ month › stepper
  // and "+ Tenant". The month is the page's; TenantsView reads it.
  const [tenantMonth, setTenantMonth] = useState(currentMonth())
  const [newTenantRequest, setNewTenantRequest] = useState(0)
  const canEditTenants = profile?.role === 'owner' || profile?.role === 'manager'
  const [blankBusy, setBlankBusy] = useState(false)
  const uploadFor = useRef<InvoiceRow | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  // ── Load ───────────────────────────────────────────────────────────────────

  const load = useCallback(async () => {
    setRows(await fetchInvoices())
    setLoading(false)
  }, [])

  // Realtime — standing rule: every fetch pairs with a subscription. Payments
  // are watched because a COD work order moves between Balance due and Paid
  // when one lands and nothing else would tell this page about it.
  //
  // SHARED CHANNEL (2026-09-01): the Rail's Billing badge and the dashboard's
  // approvals banner watch the same tables now, so the page's own
  // 'billing-hub' channel became `useWoInvoicesVersion` — one channel among
  // the three surfaces, per the standing rule against duplicate channels on
  // one table per page. The version effect also runs on mount, so it carries
  // the initial load too.
  const woVersion = useWoInvoicesVersion()
  useEffect(() => { load() }, [load, woVersion])
  // PHONE ↔ DESKTOP SYNC (Eli, 2026-09-18: "the billing hub on my computer and my
  // phone are not really syncing in real time"). The channel keeps this live
  // while the socket is open; the phone drops the socket every time the
  // screen locks and missed events are never replayed. Same fix as the runner
  // pages and the WO popup: reload on return to the foreground.
  useReloadOnReturn(load)

  // REMOVED HOLDS (Eli, 2026-10-07: "I want on the billing hub a 'removed
  // holds' where they will all live. Put beside closed."). Not a bucket: a
  // removed hold has no work order left to be a row, so it is its own little
  // list (the deleted log, holds only) with its own switch — `holdsView` —
  // drawn as one more tab after Closed on both pipelines. Loaded by the page
  // because the tab needs its count before anyone opens it. Its own channel:
  // nothing else on this page watches that table.
  // PARKED PILES (Eli, 2026-11-09: "deleted WOs should be beside removed
  // holds"). One switch for both tabs after Closed: 'holds' = Removed holds,
  // 'deleted' = Deleted WOs (the old ⋯ → Deleted work orders modal, now a tab
  // next door — one place for everything that was taken away). null = the
  // invoice list.
  const [parked, setParked] = useState<null | 'holds' | 'deleted'>(null)
  const holdsView = parked !== null
  const [holds, setHolds] = useState<DeletedEntry[]>([])
  const [deleted, setDeleted] = useState<DeletedEntry[]>([])
  const [holdsLoading, setHoldsLoading] = useState(true)
  const loadHolds = useCallback(async () => {
    if (!canDelete) { setHolds([]); setDeleted([]); setHoldsLoading(false); return }
    const [h, d] = await Promise.all([fetchDeleted('holds'), fetchDeleted('deleted')])
    setHolds(h); setDeleted(d)
    setHoldsLoading(false)
  }, [canDelete])
  useEffect(() => {
    loadHolds()
    if (!canDelete) return
    const ch = supabase
      .channel('billing-removed-holds')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'deleted_work_orders' }, () => { loadHolds() })
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [loadHolds, canDelete])
  useReloadOnReturn(loadHolds)

  // ── Derived ────────────────────────────────────────────────────────────────

  const searching = query.trim().length > 0
  const tabs = tabsFor(pipeline)
  const counts = useMemo(() => bucketCounts(rows, pipeline), [rows, pipeline])
  const stats = useMemo(() => summarise(rows, pipeline), [rows, pipeline])
  const codAlert = useMemo(() => hasCodAlert(rows), [rows])
  // Packages built but never sent. The safety net that makes a two-step send
  // safe rather than merely honest.
  const stale = useMemo(() => staleDownloads(rows).length, [rows])
  // The green-dot sweep (Eli, 2026-09-01) — the rows whose button says
  // Approve, fronted for owners. Same derivation as the Rail badge and the
  // dashboard banner (lib/billing approvalQueue), so the three always agree.
  const approvals = useMemo(() => approvalQueue(rows), [rows])

  // UPCOMING IS GONE ENTIRELY (Eli, 2026-08-19 — it was an inline expand for
  // one day: "ditch the upcoming bin and just organize all WO into in
  // progress based on date"). Not-yet-started sessions are ordinary In
  // progress rows now, sorted below the started work with a "Not started"
  // chip (lib/billing: deriveBucket + sortBucket + notStarted).
  const activeBucket: BucketKey = tab
  // COD merges every latched bin into ONE list, in tab order — the critical
  // bin (Balance due) always leads, and each bin keeps its own internal sort
  // (rowsInBucket → sortBucket).
  const visible = useMemo(() => {
    if (searching) return searchRows(rows, query)
    if (pipeline === 'cod') {
      return tabsFor('cod').map(t => t.key).filter(k => codBins.has(k))
        .flatMap(k => rowsInBucket(rows, k, 'cod'))
    }
    // Billing sorts by the clicked column (date desc default). This replaces
    // sortBucket's started-work-first order on the billing side — the day
    // dividers + the In-progress badge carry that information now.
    return sortByColumn(rowsInBucket(rows, activeBucket, pipeline), sortCol, sortDir)
  }, [rows, activeBucket, pipeline, query, searching, codBins, sortCol, sortDir])

  // Badges only when 2+ bins are on screen — with one, the tab names it.
  const codMulti = pipeline === 'cod' && !searching && codBins.size > 1
  // THE STAGE LAYOUT (Eli, 2026-09-03): billing rows lead with a stage badge
  // and drop the three lights. Search gets it too — results mix pipelines, so
  // billing hits wear their stage and COD hits wear their bin, one column.
  // THE COD SWEEP (2026-09-07): the staged layout is universal now — COD rows
  // get the stage badge, the drop-to-attach flag cell and the single button
  // column, exactly like billing. The old bin-badge multi view retires with it.
  const staged = true
  // Day dividers only under date order — over money-ordered rows a date
  // heading lies about what follows it. Billing only; COD's merged bins keep
  // their own internal queue order.
  const dividers = staged && !searching && sortCol === 'date'
  // STAGE DIVIDERS under the queue order (2026-09-14): "Needs review · 6"
  // above the six, then "Needs invoice · 3", and so on — the list reads as a
  // queue with its sections named, which is what makes a second page safe.
  const stageDividers = staged && !searching && sortCol === 'queue'

  const perPage = pageSizeFor(activeBucket, pipeline)
  const pages = pageCount(visible.length, perPage)
  const safePage = Math.min(page, pages)
  const pageRows = paginate(visible, safePage, perPage)
  // Age counts days since SENT, so on In progress / Needs review it is a
  // column of dashes. Dropped there rather than filled with nothing.
  const showAge = searching || (pipeline === 'cod'
    ? codBins.has('paid')
    : ['awaiting', 'paid', 'closed'].includes(activeBucket))

  useEffect(() => { setPage(1); setPoFor(null) }, [tab, query, pipeline, codBins])

  // Each tab's default order: Awaiting payment leads with the OLDEST debt
  // (the chase list — sortBucket's old order, kept); Not started reads
  // soonest-first (the next session to happen leads); everything else by date,
  // newest first. Changing tab resets the sort so a Balance sort on one tab
  // doesn't quietly reorder the next.
  // In progress opens in QUEUE order (Eli, 2026-09-14: needs review always on
  // top); Awaiting PO oldest-approved first (the chase list) — sortBucket
  // already orders it, so the column sort is date asc to match.
  useEffect(() => {
    // QUEUE ORDER ON BOTH SIDES (Eli, 2026-09-16: "needs review invoices were
    // buried" in COD — the Sep 14 default only covered billing's tab).
    // Balance due leads, then review, invoice, approval — see QUEUE_RANK.
    setSortCol(tab === 'awaiting' ? 'age' : (tab === 'progress' || tab === 'balance') ? 'queue' : 'date')
    setSortDir(tab === 'notstarted' || tab === 'po' ? 'asc' : 'desc')
  }, [tab, pipeline])

  // Switching pipeline lands on that side's FIRST tab — for COD that is Balance
  // due, which is the whole reason it leads.
  function switchPipeline(p: Pipeline) {
    setParked(null)
    setPipeline(p)
    setTab(tabsFor(p)[0].key)
  }

  // ── Actions ────────────────────────────────────────────────────────────────

  async function run(id: string, fn: () => Promise<boolean>) {
    if (busy) return
    setBusy(id)
    await fn()
    await load()
    setBusy(null)
  }

  // Who is acting — attach and PO writes log WO history lines now.
  const actor = { id: profile?.id ?? null, name: profile?.display_name || '' }

  /**
   * A FILE IS CHECKED BEFORE IT LANDS (2026-10-06).
   *
   * Every row is a drop target, and a drop used to attach at once whatever
   * the row was: a PDF let go one row too low replaced the invoice on a SENT
   * or PAID work order (the as-sent package survives, the invoice of record
   * did not), or silently swapped the one an owner was about to approve.
   *   · Sent, paid or closed → refused, with the way to do it on purpose.
   *   · Already has an invoice → asked first, naming the row and the file.
   *   · No invoice yet → attaches at once, as before; that is the daily
   *     gesture and a question on it would be a tax. Its undo is the row's
   *     ⋯ → "Remove the attached invoice".
   */
  const [replacing, setReplacing] = useState<{ row: InvoiceRow; file: File } | null>(null)
  async function attachFile(row: InvoiceRow, file: File) {
    if (row.bucket === 'closed' || (!row.isCod && row.step >= 4)) {
      toast(
        row.bucket === 'closed'
          ? `${row.woNumber || 'That work order'} is closed — reopen it before attaching an invoice.`
          : `${row.woNumber || 'That invoice'} has already been sent, so its invoice can't be swapped here. If it really needs replacing: ⋯ → Pull it back.`,
        'error',
      )
      return
    }
    if (row.hasInvoiceDoc) { setReplacing({ row, file }); return }
    await run(row.workOrderId, () => uploadInvoiceDoc(row, file, actor))
  }

  async function onPickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    const row = uploadFor.current
    e.target.value = '' // let the same file be picked again after a failure
    if (!file || !row) return
    await attachFile(row, file)
  }

  /**
   * DROP THE QUICKBOOKS PDF STRAIGHT ONTO THE ROW (ruling 2026-08-11).
   *
   * Attaching and filing become one gesture. Billing exports from QuickBooks,
   * drags it here, and the work order routes itself — Needs approval for a
   * billing client, or back to its computed COD bucket. No scanning, no
   * combining, no remembering which folder.
   */
  async function onDropFile(row: InvoiceRow, e: React.DragEvent) {
    e.preventDefault()
    setDragOver(null)
    const file = e.dataTransfer.files?.[0]
    if (!file) return
    await attachFile(row, file)
  }

  /**
   * DOUBLE-CLICK OPENS THE ROW (ruling 2026-08-11) — and what it opens depends
   * on how far along the package is:
   *
   *   no invoice yet → the work order, to review and complete
   *   invoice on file → the PACKAGE: work order and invoice side by side, so
   *                     you see what the client is actually going to receive
   *                     before you send it.
   *
   * Opening a record to read it is navigation, not an action, which is why it
   * stopped being a button.
   */
  async function openRow(row: InvoiceRow) {
    const { data } = row.bookingId
      ? await supabase.from('bookings').select('*').eq('id', row.bookingId).limit(1)
      : { data: null }
    const booking = data?.[0] as Booking | undefined
    // SAY SOMETHING (fix, 2026-08-13). Both of these used to `return` in
    // silence, so a work order whose session had been deleted was a row that
    // simply did not open — indistinguishable from a double-click that missed.
    // `work_orders.booking_id` is nullable and the work order screen is opened
    // FROM a booking, so this is reachable, and a row you cannot open is
    // exactly the row someone needs to look at.
    if (!booking) {
      toast(
        row.bookingId
          ? 'That session has been deleted, so the work order cannot be opened. The invoice is still here — tell Eli before closing it out.'
          : 'This work order has no session attached, so there is nothing to open.',
        'error',
      )
      return
    }
    if (row.hasInvoiceDoc) {
      if (isOwner && !sitting && approvals.some(a => a.workOrderId === row.workOrderId)) {
        setSitting({ rows: approvals.filter(a => a.hasInvoiceDoc), decided: {} })
      }
      setPkg({ row, booking })
    }
    else setOpenBooking(booking)
  }

  /** Jump the package window to another card in the sitting. */
  async function jumpTo(target: InvoiceRow) {
    if (!target.bookingId) return
    const { data } = await supabase.from('bookings').select('*').eq('id', target.bookingId).limit(1)
    const booking = data?.[0] as Booking | undefined
    if (!booking) { toast('That session has been deleted, so the work order cannot be opened.', 'error'); return }
    // Prefer the freshest copy of the row (a decision may have changed it).
    const fresh = rows.find(r => r.workOrderId === target.workOrderId) ?? target
    setPkg({ row: fresh, booking })
  }



  /**
   * AFTER A DECISION, THE NEXT ONE OPENS (Eli, 2026-10-06: "when i hit approve
   * i want it to jump to the next one… instead of going back to the billing
   * hub page and i have to click the next one").
   *
   * The owner's sweep: Approve (or Don't approve) in the package window swaps
   * straight to the next package waiting, in the strip's own order — oldest
   * first, continuing from the one just decided and wrapping round to any that
   * were skipped. When nothing is left it closes and says so.
   *
   * ONLY rows that open as a PACKAGE are stepped to. A queue row with no
   * invoice on file opens the work order instead, which has no Approve in it —
   * jumping there would strand the sweep on a screen that cannot continue it.
   * Those stay in the strip, where their Approve button is.
   *
   * The window is swapped, not closed and reopened, so the hub never flashes
   * in between; PackageModal is keyed on the work order so nothing (the view,
   * the built preview, a half-typed return note) carries across.
   */
  async function openNextApproval(after: InvoiceRow, kind: 'ok' | 'ret') {
    // Record the decision on the sitting so its card dims and labels itself.
    const decided = { ...(sitting?.decided ?? {}), [after.workOrderId]: kind }
    // The sitting's order, plus anything that joined the queue since it opened.
    const base = sitting?.rows ?? approvals.filter(r => r.hasInvoiceDoc)
    const extra = approvals.filter(r => r.hasInvoiceDoc && !base.some(b => b.workOrderId === r.workOrderId))
    const order = [...base, ...extra]
    setSitting({ rows: order, decided })
    const i = order.findIndex(r => r.workOrderId === after.workOrderId)
    const rest = (i >= 0 ? [...order.slice(i + 1), ...order.slice(0, i)] : order)
      .filter(r => r.workOrderId !== after.workOrderId && !decided[r.workOrderId])
    load()
    for (const next of rest) {
      if (!next.bookingId) continue
      const { data } = await supabase.from('bookings').select('*').eq('id', next.bookingId).limit(1)
      const booking = data?.[0] as Booking | undefined
      if (booking) { setPkg({ row: next, booking }); return }
    }
    setPkg(null)
    setSitting(null)
    // Only when the WHOLE queue is empty — a row with no invoice on file may
    // still be waiting in the strip, and "all caught up" would be a lie.
    if (!approvals.some(r => r.workOrderId !== after.workOrderId && !decided[r.workOrderId])) toast('All caught up — nothing left to approve', 'success')
  }

  async function openDoc(row: InvoiceRow) {
    const url = await signedInvoiceUrl(row.workOrderId)
    if (url) window.open(url, '_blank', 'noopener')
  }

  /** The one button on a row, resolved to what it actually does. */
  function act(row: InvoiceRow) {
    const label = nextAction(row)
    switch (label) {
      case 'Reopen':          return run(row.workOrderId, () => reopenInvoice(row))
      case 'Mark paid':       return run(row.workOrderId, () => markPaid(row))
      case 'Approve':         return run(row.workOrderId, () => approveInvoice(row, profile?.id ?? null, profile?.display_name || undefined))
      // THE PO ARRIVED LATE (Eli, 2026-09-03): open the fold under the row.
      // The strip itself performs the acts (PO → replacement invoice →
      // download); this just opens it.
      case 'Add PO':
        setPoFor(row.workOrderId); setPoNum(row.poNumber ?? ''); setPoFile(null)
        return
      // SEND IS ONE PRESS (Eli, 2026-08-11): "you hit the send button and it
      // downloads, and now it says it's sent." No confirmation step — you have
      // already looked at the package to get here, so a dialogue asking whether
      // you meant it would be asking about something you just read.
      //
      // ONE FILE: the work order drawn in black and white with the invoice's
      // pages stapled on, built fresh from the live record. Then the 31-day
      // clock starts. The undo lives in the row's ⋯ menu.
      // DOWNLOAD builds the file and records only that. It does NOT claim the
      // invoice was sent — PRSFlo never sends anything, a person emails it.
      case 'Download':        return run(row.workOrderId, async () => {
        const ok = await downloadPackage(row.workOrderId)
        return ok ? markDownloaded(row) : false
      })
      case 'Mark sent':       return run(row.workOrderId, () => markSent(row))
      default:                return
    }
  }

  /** Sort cycle: desc → asc → back to the date default. */
  function clickSort(c: SortCol) {
    if (sortCol !== c) { setSortCol(c); setSortDir('desc') }
    else if (sortDir === 'desc') setSortDir('asc')
    else { setSortCol('date'); setSortDir('desc') }
  }

  /**
   * ATTACH VIA CLICK — the button is gone (the column stops narrating,
   * 2026-09-03), so the flag cell's "Drop invoice here · or click" opens the
   * same picker the button used to. The drop gesture is unchanged.
   */
  function attachFor(row: InvoiceRow) {
    uploadFor.current = row
    fileInput.current?.click()
  }

  /**
   * THE ADD-PO SAVE (Eli, 2026-09-03) — four acts, one press, in order: the PO
   * onto the work order (same field the WO writes), the re-issued invoice over
   * the attached one (the label usually re-dates it to the PO date — the date
   * lives in the PDF, nothing else to type), then the package builds and
   * downloads. The approval is untouched throughout: the replacement attach no
   * longer re-snapshots the total, so an unchanged-money swap can't drift, and
   * a changed-money one correctly goes back to the owner.
   */
  async function savePoStrip(row: InvoiceRow) {
    const po = poNum.trim()
    if (!po) return
    const file = poFile
    setPoFor(null)
    await run(row.workOrderId, async () => {
      if (!(await recordPoNumber(row, po, actor))) return false
      if (file && !(await uploadInvoiceDoc(row, file, actor))) return false
      const ok = await downloadPackage(row.workOrderId)
      return ok ? markDownloaded(row) : false
    })
  }

  if (profileLoading) return null

  // The heading is shared by both views, so it is built once. Financials is an
  // owner-only word in it — hidden for everyone else, and backed by an
  // owner-only RLS policy on `financial_history`, because a hidden button is
  // presentation and never a boundary.
  // THE SHARED PAGE TOP since 2026-10-12 (components/layout/PageTop, mock
  // docs/design-refs/rail-header-real-pages.html): the label, the title, the
  // one search bar, and Billing · COD · Tenants · Financials as quiet
  // underlined words. It replaced the "Work orders & invoices" label over the
  // big title-words (.c-btitle) and the search bar that sat under the approval
  // bin.
  //
  // THE COD RULING STILL HOLDS (2026-08-13, spec §17 — "I don't want staff to
  // forget about COD"): both pipelines are always named in the heading, and
  // COD's count goes HOT the moment a balance exists, at full strength even
  // while you are on Billing. Quiet words, never a quiet number.
  //
  // The search looks across BOTH pipelines and outranks the tabs (it always
  // has). Typing while on Tenants or Financials shows the invoice hits — see
  // the two early returns below, which stand aside while searching.
  const top = (
    <PageTop<'billing' | 'cod' | 'tenants' | 'financials'>
      crumb="Billing"
      title="Billing Hub"
      hint={view === 'tenants'
        ? <Hint tip="One row per tenant per period: Mark sent (the rent email) → Mark paid (asks how much; less is a Partial) → In QB. Tap a name for the ledger; ✎ edits the tenant (owner/manager). Tenants don't have work orders — except Mustard, whose OT and shared-runner hours bill through Billing." />
        : view === 'financials'
          ? undefined
          : <Hint tip="Two pipelines. COD: the money is already in — check the work order, attach the invoice, done. Billing: the full cycle — review, invoice, owner approval, send, chase, paid. Every row shows at most one button — always the next action. Click a row to open the work order (or the combined package once an invoice is attached). Drag a QuickBooks PDF straight onto a row to attach it." />}
      search={{ value: query, onChange: setQuery, placeholder: 'Search Billing Hub — client, artist, invoice #, WO #, PO…' }}
      views={[
        // Hot only on COD, only when a balance exists. Sanctioned under
        // hot-as-needs-you-now (§5) — this is money nobody is chasing.
        { key: 'billing', label: 'Billing', count: pipelineCount(rows, 'billing') },
        { key: 'cod', label: 'COD', count: pipelineCount(rows, 'cod'), hot: codAlert },
        { key: 'tenants', label: 'Tenants', title: "Tenant rent board — what's open, what's paid and when" },
        ...(isOwner ? [{ key: 'financials' as const, label: 'Financials', title: 'Revenue over time — owners only' }] : []),
      ]}
      view={view === 'invoices' ? pipeline : view}
      onView={k => {
        if (k === 'billing' || k === 'cod') { setView('invoices'); switchPipeline(k) }
        else setView(k)
      }}
      dimViews={searching}
      actions={view === 'tenants' && !searching ? (
        <>
          <button className="c-soft c-control" onClick={() => setPeek(true)} title="Peek at this week's calendar without leaving">▤ Calendar</button>
          <DateStep label={monthLabel(tenantMonth)} onPrev={() => setTenantMonth(shiftMonth(tenantMonth, -1))} onNext={() => setTenantMonth(shiftMonth(tenantMonth, 1))} />
          {canEditTenants && (
            <button className="c-btn c-control c-raised-primary" onClick={() => setNewTenantRequest(n => n + 1)}>+ Tenant</button>
          )}
        </>
      ) : view === 'invoices' || searching ? (
        <>
          <button className="c-soft c-control" onClick={() => setPeek(true)} title="Peek at this week's calendar without leaving">▤ Calendar</button>
          {/* PAGE-LEVEL "⋯" (2026-08-13). Same control as the row's, one level up:
             things that belong to the PAGE rather than to an invoice. It is not a
             header button because a blank work order is rare — Eli: "these are
             gonna be rare occasions". */}
          <button
            className="c-bmore"
            onClick={() => setPageMenu(true)}
            title="More — blank work order, deleted work orders"
            style={{ fontSize: 15, padding: '4px 6px' }}
          >
            ⋯
          </button>
        </>
      ) : (
        <button className="c-soft c-control" onClick={() => setPeek(true)} title="Peek at this week's calendar without leaving">▤ Calendar</button>
      )}
    />
  )
  const peekEl = peek ? <CalendarPeek onClose={() => setPeek(false)} /> : null

  // Revenue is a different page that happens to live behind the same heading —
  // no search, no buckets, no rows, no modals. Rendering it as a branch rather
  // than threading `view` through the invoice tree keeps the two from acquiring
  // each other's conditionals.
  if (view === 'financials' && isOwner && !searching) {
    return (
      <div className="c-root">
        {top}
        {peekEl}
        <FinancialsView />
      </div>
    )
  }

  // Tenants renders as its own branch for the same reason Financials does —
  // and the early return matters doubly here: it unmounts WorkOrderPopup,
  // which is what makes TenantsView's studio_time_rows channel safe under
  // the one-channel-per-table-per-page rule (see TenantsView header).
  if (view === 'tenants' && !searching) {
    return (
      <div className="c-root">
        {top}
        {peekEl}
        <TenantsView month={tenantMonth} newTenantRequest={newTenantRequest} onNewTenantRequestHandled={() => setNewTenantRequest(0)} />
      </div>
    )
  }

  return (
    <div className="c-root">
      {/* HEADER — THE PIPELINE IS THE TITLE (RULING 2026-08-13, spec §17).
          Eli: "I don't want staff to forget about COD."

          A toggle shows you the side you are ON and says nothing about the side
          you are not on — and the risk is asymmetric. A forgotten billing
          invoice is late; a forgotten COD balance is money that was meant to be
          collected at the desk and never will be, because nobody knows. So both
          words are always in the heading, and the count beside COD goes hot the
          moment a balance exists. You cannot read this page without reading
          "COD".

          This replaces the top-right pill switch, which sat in the conventional
          home for a view control AND the least-read corner of the screen — a
          quiet place for the one control that changes what the whole page is
          about.

          Since 2026-08-20 the heading also carries FINANCIALS for owners; it is
          built above as `header` because both views wear it. */}
      {top}
      {peekEl}

      {/* SUMMARY — AR aging without leaving the page, computed from the same
          rows the tabs use, so a figure up here can never disagree with the
          list below it. Clicking one jumps to its bucket: the numbers ARE the
          filters, so a figure is never a dead end. */}
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(4, 1fr)', gap: 8, marginBottom: 12 }}>
        {stats.map(s => (
          <div
            key={s.label}
            className="c-bstat"
            style={{ cursor: s.goto ? 'pointer' : 'default' }}
            onClick={() => {
              if (!s.goto) return
              setQuery('')
              setParked(null)
              // On COD a stat jump FOCUSES that bin (latches it alone) —
              // "the numbers ARE the filters" only holds if the click shows
              // exactly what was counted.
              if (pipeline === 'cod') setCodBins(new Set([s.goto]))
              else setTab(s.goto)
            }}
          >
            <div className="c-arch" style={{ fontSize: 20, letterSpacing: '-0.02em', color: s.alert ? 'var(--c-st-hot)' : undefined }}>
              {s.value}
            </div>
            <div style={{ fontSize: 10, opacity: 0.55, marginTop: 1 }}>{s.label}</div>
          </div>
        ))}
      </div>

      {/* THE GREEN-DOT SWEEP (Eli, 2026-09-01 — option D of
          docs/design-refs/billing-approval-notify-options.html). Dropbox's
          "billing invoices need approvals" folder, as a strip: owners only,
          pinned above In progress, one Approve per row — the Finder gesture
          without hunting the list. It FRONTS rows the list below already
          holds, never hides them. Drift ⚠ is the one thing worth reading
          before signing off; the PO chip is informational — since 2026-08-31
          a missing PO blocks sending, not approval. Empty queue = no strip,
          and billing staff never see it (they can't approve). */}
      {/* Shown on BOTH pipelines since 2026-09-01 (COD sessions need the
          owner's sign-off too — the queue mixes both, chip marks COD).
          ON EVERY TAB since 2026-10-07 (Eli: "when you select other categories
          such as awaiting payment it doesn't show the approval bin anymore.
          approval bin should always be there"). It used to be pinned to In
          progress on the billing side, on the reasoning that its rows live
          there — but the strip is the owner's to-do, not a view of a tab, and
          hiding it on Awaiting payment made it look like nothing was waiting.
          NOT EVEN A SEARCH hides it (Eli, 2026-10-07: "I don't want the
          approval bin to ever disappear"). Its rows come from the full list,
          never the search, so typing changes nothing in it. */}
      {isOwner && approvals.length > 0 && (
        /* ONE FIXED SIZE (2026-10-12 — the fixed-box house rule, CLAUDE.md).
           The bin used to grow a row per invoice and push the pills and the
           list down the page. It is now the height of its heading plus two
           rows, always: one waiting leaves room, a third scrolls inside. */
        /* FIVE, THEN ALL (Eli, 2026-10-26: "keep that. but expand it to 5. also
           have a button to expand to all. but default is 5"). Still one fixed
           size by default — five rows tall; Show all opens it to the whole queue. */
        /* SIZED TO ITS ROWS, CAPPED AT FIVE (Eli, 2026-11-11: "approval box is
           not auto sizing. staying too big"). The Oct 12 fixed 286px, then
           Oct 26's "five rows tall", were set when a row was one line; the
           Total / Balance due pair (v1.52.2) made rows taller, so the fixed
           height left air under two rows and could not hold five. Now the
           box is as tall as its rows up to five; a sixth scrolls inside;
           Show all lifts the cap. */
        <div style={{ borderRadius: 14, background: 'var(--c-wash)', padding: '12px 14px', marginBottom: 12, display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 3, flexShrink: 0 }}>
            <span style={{
              minWidth: 19, height: 17, borderRadius: 99, padding: '0 6px',
              fontSize: 9.5, fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              background: 'var(--c-st-booked)', color: 'var(--c-chip-ink)',
            }}>{approvals.length}</span>
            <span className="c-arch" style={{ fontSize: 12 }}>Ready for your approval</span>
            {approvals.length > 5 && (
              <button className="c-bact" onClick={() => setApprovalsAll(v => !v)} style={{ marginLeft: 4 }}>
                {approvalsAll ? 'Show 5' : `Show all ${approvals.length}`}
              </button>
            )}
            {!isMobile && (
              <span style={{ marginLeft: 'auto', fontSize: 10, opacity: 0.45 }}>
                click a row to read the package first
              </span>
            )}
          </div>
          <div style={{ minHeight: 0, overflowY: 'auto', margin: '0 -4px', padding: '0 4px 4px', ...(approvalsAll ? {} : { maxHeight: APPROVAL_ROW_H * 5 + 6 }) }}>
          {(approvalsAll ? approvals : approvals.slice(0, 5)).map(r => (
            <div
              key={r.workOrderId}
              className="c-panel"
              onClick={() => openRow(r)}
              style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '9px 12px', marginTop: 6, cursor: 'pointer' }}
            >
              <span style={{ fontWeight: 700, fontSize: 12.5, minWidth: isMobile ? 0 : 150, flexShrink: 1 }}>
                {r.client}{r.artist ? ` — ${r.artist}` : ''}
              </span>
              {r.isCod && (
                <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: '.05em', background: 'var(--c-wash2)', padding: '3px 8px', borderRadius: 99, opacity: 0.8, flexShrink: 0 }}>COD</span>
              )}
              {!isMobile && (
                <span style={{ fontSize: 11, opacity: 0.55 }}>
                  {[r.dateRange, r.rooms].filter(Boolean).join(' · ')}
                </span>
              )}
              {r.awaitingPo && (
                <span
                  title="No PO on the work order yet — approving is fine; sending is what it blocks"
                  style={{ fontSize: 9, fontWeight: 800, letterSpacing: '.05em', background: 'var(--c-wash2)', padding: '3px 8px', borderRadius: 99, opacity: 0.8, flexShrink: 0 }}
                >AWAITING PO</span>
              )}
              <span style={{ marginLeft: 'auto' }}><TotalAndBalance row={r} /></span>
              <button
                className="c-bact"
                disabled={busy === r.workOrderId}
                onClick={e => { e.stopPropagation(); run(r.workOrderId, () => approveInvoice(r, profile?.id ?? null, profile?.display_name || undefined)) }}
                onDoubleClick={e => e.stopPropagation()}
              >
                Approve
              </button>
            </div>
          ))}
          </div>
        </div>
      )}

      {/* THE SEARCH BAR MOVED UP (2026-10-12): it is the page top's one bar
          now (PageTop, above the title). Same query, same reach — both
          pipelines, outranking the tabs. Its row hint rides on the title's "?". */}

      <div className={`c-btabs${searching ? ' c-dim' : ''}`}>
        {tabs.map(b => (
          <span
            key={b.key}
            className={`c-btab${!holdsView && (pipeline === 'cod' ? codBins.has(b.key) : tab === b.key) ? ' c-on' : ''}`}
            onClick={() => {
              // Coming back from Removed holds: the click just returns to the
              // invoices. On COD it also makes sure the clicked bin is on,
              // rather than toggling it off — nobody leaves a list to hide one.
              if (holdsView) {
                setParked(null)
                if (pipeline === 'cod') setCodBins(prev => prev.has(b.key) ? prev : new Set([...prev, b.key]))
                else setTab(b.key)
                return
              }
              if (pipeline === 'cod') {
                // Latch: toggle on/off; the LAST latched bin refuses to turn
                // off — a zero-bin list means nothing. (Built by filter, not
                // Set mutation — the selftest write-scan pattern-matches
                // mutating method calls and would flag this file.)
                setCodBins(prev => {
                  if (prev.has(b.key)) {
                    if (prev.size === 1) return prev
                    return new Set([...prev].filter(k => k !== b.key))
                  }
                  return new Set([...prev, b.key])
                })
              } else setTab(b.key)
            }}
          >
            {b.label}{' '}
            <span
              className="c-bn"
              style={(b.hot && (counts[b.key] ?? 0) > 0) || (b.key === 'progress' && stale > 0)
                ? { color: 'var(--c-st-hot)', opacity: 1 } : undefined}
            >
              {counts[b.key] ?? 0}
            </span>
          </span>
        ))}
        {/* REMOVED HOLDS — after Closed, on both pipelines (a hold is not yet
            Billing or COD in any way that matters once it is gone). Only for
            the roles that can read the log. The count is holds still removed;
            a recovered one stays in the list, greyed, and stops counting. */}
        {canDelete && (
          <span
            className={`c-btab${parked === 'holds' ? ' c-on' : ''}`}
            onClick={() => setParked('holds')}
          >
            Removed holds{' '}
            <span className="c-bn">{holds.filter(h => !h.recovered_at).length}</span>
          </span>
        )}
        {/* DELETED WOs — beside Removed holds (Eli, 2026-11-09). Was the page
            ⋯ → Deleted work orders modal; a parked pile next to a parked pile. */}
        {canDelete && (
          <span
            className={`c-btab${parked === 'deleted' ? ' c-on' : ''}`}
            onClick={() => setParked('deleted')}
          >
            Deleted WOs{' '}
            <span className="c-bn">{deleted.filter(d => !d.recovered_at).length}</span>
          </span>
        )}
      </div>

      {parked === 'holds' && !searching && (
        <RemovedHoldsPanel rows={holds} loading={holdsLoading} onRecovered={() => { loadHolds(); load() }} />
      )}
      {parked === 'deleted' && !searching && (
        <DeletedPanel rows={deleted} loading={holdsLoading} onRecovered={() => { loadHolds(); load() }} />
      )}

      <div
        className={`c-panel${showAge ? "" : " c-bage-off"}${staged && !isMobile ? ' c-bstaged' : ''}`}
        // Hidden, not unmounted, under Removed holds — the invoice list keeps
        // its page and sort for when you click back. A search outranks the
        // tabs (it always has), so results show even from Removed holds.
        style={holdsView && !searching ? { display: 'none' } : undefined}
      >
        <div className="c-lozenge">
          <b>{searching
            ? 'Search results'
            : pipeline === 'cod'
              ? tabsFor('cod').filter(t => codBins.has(t.key)).map(t => t.label).join(' + ')
              : bucketLabel(tab)}</b>
          {/* COUNT ONLY (Eli, 2026-08-13: "don't need the balance shown in the
              top right corner of the list. messy."). The bucket total was a
              third money figure on a screen that already leads with Outstanding
              and Received in the summary — and unlike those two it changed
              meaning with every tab, so it read as noise rather than as a fact. */}
          <span className="c-ct">{visible.length}</span>
        </div>

        {!isMobile && visible.length > 0 && (staged ? (
          /* SORTABLE HEADER (Eli, 2026-09-03) — click sorts, click again
             reverses, a third click returns to the default date order (there
             is no Date column to click — the date lives in Client & session).
             Sort ONLY, never filter: the buckets already are the filters.
             "Next" is not sortable — it derives from the step, so sorting by
             it would be Status under a confusing name. Search results keep the
             header as plain labels. */
          <div className="c-browhd">
            <SortHd col="status" label="Status" {...{ searching, sortCol, sortDir, clickSort }} />
            <SortHd col="wo" label="WO" {...{ searching, sortCol, sortDir, clickSort }} />
            <SortHd col="client" label="Client & session" {...{ searching, sortCol, sortDir, clickSort }} />
            <span>Notes</span>
            <span className="c-r">Flag</span>
            <SortHd col="balance" label="Amount" right {...{ searching, sortCol, sortDir, clickSort }} />
            {showAge && <SortHd col="age" label="Age" right {...{ searching, sortCol, sortDir, clickSort }} />}
            <span className="c-bacthd">Next</span>
            <span />
          </div>
        ) : (
          <div className="c-browhd">
            {codMulti && <span>Bin</span>}
            <span>WO</span>
            <span>Client &amp; session</span>
            <span>Notes</span>
            <span className="c-r">Flag</span>
            <span>Progress</span>
            <span className="c-r">Amount</span>
            {showAge && <span className="c-r">Age</span>}
            <span className="c-bacthd">Next</span>
            <span />
          </div>
        ))}

        {loading && <div className="c-bempty">Loading…</div>}
        {!loading && pageRows.length === 0 && (
          <div className="c-bempty">{searching ? 'Nothing matches that.' : 'Nothing here.'}</div>
        )}

        {pageRows.map((r, i) => (
          <span key={r.workOrderId} style={{ display: 'contents' }}>
            {/* DAY DIVIDER (Eli, 2026-09-03 — the CRM's idiom, grouped by
                session date). Only under date order; a "Sep 2" heading over
                money-ordered rows lies about what follows it. */}
            {dividers && (i === 0 || (pageRows[i - 1].sessionDate ?? '') !== (r.sessionDate ?? '')) && (
              <div className="c-bday">
                <b>{fmtDayHeading(r.sessionDate)}</b><i />
                <u>{pageRows.filter(x => (x.sessionDate ?? '') === (r.sessionDate ?? '')).length} session{pageRows.filter(x => (x.sessionDate ?? '') === (r.sessionDate ?? '')).length === 1 ? '' : 's'}</u>
              </div>
            )}
            {stageDividers && (i === 0 || stageGroup(billingStage(pageRows[i - 1]).key) !== stageGroup(billingStage(r).key)) && (() => {
              const k = stageGroup(billingStage(r).key)
              // Count across the WHOLE tab, not the page — "Needs review · 6"
              // must say six even when four of them are on the next page.
              // Grey and green IN PROGRESS are one section (stageGroup).
              const n = visible.filter(x => stageGroup(billingStage(x).key) === k).length
              return (
                <div className="c-bday">
                  <b>{billingStage(r).label}</b><i />
                  <u>{n} invoice{n === 1 ? '' : 's'}</u>
                </div>
              )
            })()}
            {/* THE COD SWEEP (2026-09-07): every row wears its STAGE now —
                billingStage carries a COD ladder branch, so a paid session
                that still owes review no longer looks finished. The bin badge
                (`badge`) still leads in the multi-bin COD view. */}
            <Row
              row={r}
              searching={searching}
              hit={searching ? paymentHitLabel(r, query) : null}
              isOwner={isOwner}
              busy={busy === r.workOrderId}
              showAge={showAge}
              badge={null /* bin badge retired with the sweep — the stage says it */}
              stage={staged ? billingStage(r) : null}
              onAct={() => act(r)}
              onAttach={() => attachFor(r)}
              onMore={() => setMoreFor(r)}
              noteCount={noteCounts[r.workOrderId] ?? 0}
              onNotes={() => setNotesFor(r)}
              onPoRequested={on => run(r.workOrderId, () => setPoRequested(r, on, profile?.initials || profileInitials(profile?.display_name) || ''))}
              onOpen={() => openRow(r)}
              onAp={() => setApFor(r)}
              dragOver={dragOver === r.workOrderId}
              onDragOver={e => { e.preventDefault(); setDragOver(r.workOrderId) }}
              onDragLeave={() => setDragOver(null)}
              onDrop={e => onDropFile(r, e)}
            />
            {/* THE ADD-PO STRIP — a fold under its row, not a modal. */}
            {poFor === r.workOrderId && (
              <div className="c-bpostrip" onClick={e => e.stopPropagation()}>
                <span>
                  <span className="c-bpolbl">PO number</span>
                  <input
                    type="text"
                    value={poNum}
                    autoFocus
                    onChange={e => setPoNum(e.target.value)}
                    placeholder="From the label"
                  />
                </span>
                <span style={{ flex: 1, minWidth: 220 }}>
                  <span className="c-bpolbl">Re-issued invoice (usually re-dated to the PO date)</span>
                  <label className="c-bpofile" style={{ display: 'block' }}>
                    {poFile ? poFile.name : 'Choose the new invoice PDF — replaces the attached one'}
                    <input
                      type="file"
                      accept="application/pdf,image/*"
                      style={{ display: 'none' }}
                      onChange={e => setPoFile(e.target.files?.[0] ?? null)}
                    />
                  </label>
                </span>
                <button
                  className="c-bact"
                  disabled={!poNum.trim() || busy === r.workOrderId}
                  onClick={() => savePoStrip(r)}
                  title="Writes the PO to the work order, swaps the invoice if you chose one, and downloads the rebuilt package. The approval is untouched — the money never moved."
                >
                  Save &amp; download
                </button>
                <button className="c-bact c-bmuted" onClick={() => setPoFor(null)}>Cancel</button>
              </div>
            )}
          </span>
        ))}

        {/* PINNED PAGER (Eli, 2026-09-14). Sticky to the bottom of the
            viewport while the list scrolls, and it says what is below —
            "Page 1 of 3 · 16 more" — so a second page is announced where you
            are looking, not discovered by scrolling past the last row. A
            single page pins nothing: the count alone, unpinned. */}
        {visible.length > 0 && (
          <div className={`c-bpager${pages > 1 ? ' c-bpager-pinned' : ''}`}>
            <span className="c-binfo">
              {pages > 1
                ? <>Page <b>{safePage}</b> of <b>{pages}</b> · {(safePage - 1) * perPage + 1}–{Math.min(safePage * perPage, visible.length)} of {visible.length}{visible.length - safePage * perPage > 0 ? <> · <b style={{ color: 'var(--c-st-warm)' }}>{visible.length - safePage * perPage} more</b></> : null}</>
                : <>{visible.length} of {visible.length}</>}
            </span>
            {pages > 1 && Array.from({ length: pages }, (_, i) => i + 1).map(p => (
              <span key={p} className={`c-bpg${p === safePage ? ' c-on' : ''}`} onClick={() => setPage(p)}>{p}</span>
            ))}
          </div>
        )}

        <div className="c-bnote">
          {searching
            ? 'Searching every bucket and both pipelines, closed included — each result shows where it lives. Clear the search to go back.'
            : pipeline === 'cod'
              ? 'COD is paid at the top of the session. Check the work order is accurate, drop the QuickBooks invoice on it, done. A balance means collection was missed — the only way COD goes wrong.'
              : 'In progress is a queue: Needs review first, then invoice, approval, then the packages ready to go out. A package waiting on the client\u2019s PO sits in Awaiting PO. The button is only ever the next real act \u2014 Add PO, Download, Mark sent, Mark paid. Drop a QuickBooks PDF straight onto a row to attach it (that also re-queues a Not-approved row). Approving happens in the strip above; a missing PO blocks sending, never approval.'}
        </div>
      </div>

      {/* The file picker is hidden; the row buttons drive it. */}
      <input ref={fileInput} type="file" accept="application/pdf,image/*" style={{ display: 'none' }} onChange={onPickFile} />

      {openBooking && (
        <WorkOrderPopup booking={openBooking} onClose={() => { setOpenBooking(null); load() }} />
      )}

      {pkg && (
        <PackageModal
          key={pkg.row.workOrderId}
          row={pkg.row}
          booking={pkg.booking}
          onClose={() => { setPkg(null); setSitting(null); load() }}
          onDecided={kind => openNextApproval(pkg.row, kind)}
          queue={sitting && sitting.rows.length > 1 ? { rows: sitting.rows, decided: sitting.decided, onJump: jumpTo } : null}
          isOwner={isOwner}
          approverId={profile?.id ?? null}
          approverName={profile?.display_name || ''}
        />
      )}

      {/* AP submission card — a sibling of the other overlays, not nested in
          one. Reference only; it never blocks a send. */}
      {apFor && apProfile && (
        <ApCard
          profile={apProfile}
          clientName={apFor.client}
          clientNotes={apFor.apNotes}
          woNumber={apFor.woNumber || apFor.invoiceNumber}
          workOrderId={apFor.workOrderId}
          ticks={apFor.apTicks}
          actorName={profile?.display_name ?? null}
          onClose={() => setApFor(null)}
        />
      )}

      {notesFor && (
        <CollectNotesModal
          workOrderId={notesFor.workOrderId}
          title={`${notesFor.client}${notesFor.artist ? ` · ${notesFor.artist}` : ''} · ${notesFor.woNumber || notesFor.invoiceNumber || ''}`}
          onClose={() => setNotesFor(null)}
        />
      )}
      {moreFor && (
        <MoreModal
          row={moreFor}
          onCancel={() => setMoreFor(null)}
          onOpenDoc={() => { openDoc(moreFor); setMoreFor(null) }}
          onDetach={() => {
            const r = rows.find(x => x.workOrderId === moreFor.workOrderId) ?? moreFor
            setMoreFor(null)
            run(r.workOrderId, async () => {
              const ok = await detachInvoice(r, actor)
              if (ok) toast(`Invoice removed from ${r.woNumber || 'the work order'}`)
              return ok
            })
          }}
          onAp={() => { const r = moreFor; setMoreFor(null); setApFor(r) }}
          onClose={() => { const r = moreFor; setMoreFor(null); setClosing(r) }}
          onDelete={canDelete ? () => { const r = moreFor; setMoreFor(null); setDeleteTyped(''); setDeleting(r) } : undefined}
          onRedownload={() => { downloadPackage(moreFor.workOrderId); setMoreFor(null) }}
          onExportWo={() => { downloadPackage(moreFor.workOrderId, true); setMoreFor(null) }}
          onNoPo={() => {
            const r = moreFor
            setMoreFor(null)
            run(r.workOrderId, () => setNoPoNeeded(r, true))
          }}
          onAddPo={() => {
            const r = moreFor
            setMoreFor(null)
            setPoFor(r.workOrderId); setPoNum(r.poNumber ?? ''); setPoFile(null)
          }}
          onPullBack={() => {
            const r = moreFor
            setMoreFor(null)
            run(r.workOrderId, () => pullBack(r))
          }}
          isOwner={isOwner}
          onUndoSent={() => {
            const r = moreFor
            setMoreFor(null)
            run(r.workOrderId, async () => {
              const ok = await undoSent(r)
              if (ok) toast(`${r.woNumber || 'Invoice'} is back in Ready to send`)
              return ok
            })
          }}
          onUndoPaid={() => {
            const r = moreFor
            setMoreFor(null)
            run(r.workOrderId, async () => {
              const ok = await undoPaid(r)
              if (ok) toast(`${r.woNumber || 'Invoice'} is back in Awaiting payment`)
              return ok
            })
          }}
        />
      )}

      {/* THE PAGE MENU. Same shell as the row's ⋯ so there is one "everything
          else" pattern on this screen, not two. */}
      {pageMenu && (
        <div className="c-bmodal-wrap" onClick={() => setPageMenu(false)}>
          <div className="c-bmodal" onClick={e => e.stopPropagation()}>
            <div className="c-lozenge"><b>Billing</b></div>
            {/* A BLANK WORK ORDER PDF, NOT A "CREATE WO" BUTTON (ruling
                2026-08-12). Nothing is created, nothing is stored, nothing
                lands on the calendar — it is the paper form, printed from the
                same generator as a real work order so the two cannot drift.
                THE FORK TO WATCH: safe while it is a FORM. If these start being
                filled in for real paid work, that work never enters AR unless
                the work order is entered properly afterwards — and that is the
                signal it needs to be a real session instead. */}
            <button
              className="c-bact c-bblock"
              disabled={blankBusy}
              onClick={async () => {
                setBlankBusy(true)
                await downloadBlankWorkOrder()
                setBlankBusy(false)
                setPageMenu(false)
              }}
            >
              {blankBusy ? 'Building…' : 'Generate WO — a blank work order to fill in'}
            </button>
            <div style={{ fontSize: 10.5, opacity: 0.45, lineHeight: 1.5, margin: '2px 2px 10px' }}>
              An empty work order you can type into and then print, or print and
              fill in by hand. It creates nothing and appears nowhere — if the
              session is real, enter it properly too.
            </div>
            {/* THE DELETED LOG left this menu on 2026-11-09 — it is the
                Deleted WOs tab beside Removed holds now. */}
            <button className="c-bact c-bmuted c-bblock" onClick={() => setPageMenu(false)}>Cancel</button>
          </div>
        </div>
      )}

      {replacing && (
        <div className="c-bmodal-wrap" onClick={() => setReplacing(null)}>
          <div className="c-bmodal" onClick={e => e.stopPropagation()}>
            <div className="c-lozenge"><b>Replace the invoice on {replacing.row.woNumber || 'this work order'}?</b></div>
            <div style={{ fontSize: 12.5, marginBottom: 6 }}>{[replacing.row.client, replacing.row.artist, replacing.row.sessionDate].filter(Boolean).join(' · ')}</div>
            <div style={{ fontSize: 11.5, color: 'var(--c-fg-2)', lineHeight: 1.55, marginBottom: 12 }}>
              It already has an invoice attached. <b style={{ color: 'var(--c-fg)' }}>{replacing.file.name}</b> will take its place.
              {replacing.row.rejectedAt ? ' That puts it back in the owner\u2019s approval queue.' : ''}
            </div>
            <button
              className="c-bact c-bblock"
              onClick={() => {
                if (busy) { toast('Still finishing the last thing — try again in a moment.'); return }
                // The row as it stands NOW, not as it was when the file was
                // dropped: someone may have sent or closed it in between.
                const r = replacing
                const now = rows.find(x => x.workOrderId === r.row.workOrderId) ?? r.row
                setReplacing(null)
                if (now.bucket === 'closed' || (!now.isCod && now.step >= 4)) {
                  toast(`${now.woNumber || 'That invoice'} was sent or closed in the meantime — nothing was replaced.`, 'error')
                  return
                }
                run(now.workOrderId, () => uploadInvoiceDoc(now, r.file, actor))
              }}
            >Replace it</button>
            <button className="c-bact c-bmuted c-bblock" onClick={() => setReplacing(null)}>Cancel — wrong row</button>
          </div>
        </div>
      )}

      {deleting && (
        <div className="c-bmodal-wrap" onClick={() => setDeleting(null)}>
          <div className="c-bmodal" onClick={e => e.stopPropagation()}>
            <div className="c-lozenge"><b>Delete {deleting.woNumber || 'this work order'}</b></div>
            <div style={{ fontSize: 12.5, marginBottom: 6 }}>{[deleting.client, deleting.artist, deleting.sessionDate, deleting.invoiceNumber ? `invoice ${deleting.invoiceNumber}` : ''].filter(Boolean).join(' · ')}</div>
            <div style={{ fontSize: 11.5, color: 'var(--c-fg-2)', lineHeight: 1.55, marginBottom: 12 }}>
              This removes the WHOLE work order — every day on it and every calendar card that belongs to it, with its studio time, staff, equipment, rentals, payments and history. To remove one day, open the work order and delete that day instead.
              <br /><br />
              A full copy is kept with your name on it. It can be put back from the Deleted WOs tab — or, for a tentative hold, from the Removed holds tab.
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--c-fg-3)', marginBottom: 6 }}>Type <b style={{ color: 'var(--c-fg)', fontFamily: "'DM Mono', ui-monospace, monospace" }}>{deleting.woNumber || 'DELETE'}</b> to confirm.</div>
            <input
              autoFocus
              value={deleteTyped}
              onChange={e => setDeleteTyped(e.target.value)}
              placeholder={deleting.woNumber || 'DELETE'}
              className="c-input"
              style={{ width: '100%', boxSizing: 'border-box', marginBottom: 10, fontFamily: "'DM Mono', ui-monospace, monospace" }}
            />
            <button
              className="c-bact c-bblock"
              disabled={busy === deleting.workOrderId || deleteTyped.trim().toUpperCase() !== (deleting.woNumber || 'DELETE').toUpperCase()}
              onClick={confirmDelete}
              style={{ color: 'var(--c-st-hot)', opacity: deleteTyped.trim().toUpperCase() === (deleting.woNumber || 'DELETE').toUpperCase() ? 1 : 0.45 }}
            >
              {busy === deleting.workOrderId ? 'Deleting…' : 'Delete it'}
            </button>
            <button className="c-bact c-bblock" onClick={() => setDeleting(null)}>Keep it</button>
          </div>
        </div>
      )}
      {closing && (
        <CloseModal
          row={closing}
          onCancel={() => setClosing(null)}
          onConfirm={async (reason, note) => {
            const r = closing
            setClosing(null)
            await run(r.workOrderId, () => closeInvoice(r, reason, profile?.id ?? null, note))
          }}
        />
      )}

    </div>
  )
}

// ─── Pieces ──────────────────────────────────────────────────────────────────

/**
 * THE THREE LIGHTS. Derived, never pressable — same law as the rest of the app:
 * if PRSFlo can determine it, it is a light; only what it cannot know is a
 * button. The labels name the STATE, not the artifact, which is what makes an
 * amber "Reviewed" read as *not yet reviewed* at a glance.
 */
function Lights({ row }: { row: InvoiceRow }) {
  const steps = row.isCod ? COD_LIGHTS : BILLING_LIGHTS
  return (
    <span className="c-blights">
      {steps.map((s, i) => (
        <span key={s.label} style={{ display: 'contents' }}>
          <span className={`c-blt${row.step >= s.at ? ' c-done' : ''}${row.step === s.at - 1 ? ' c-next' : ''}`}>
            <i />{s.label}
          </span>
          {i < steps.length - 1 && <span className="c-barrow">›</span>}
        </span>
      ))}
    </span>
  )
}

// Bin badge colors — the row's home bin when several are latched (COD).
// Matches the tab pill colors so the badge and the tab read as one system.
const BIN_COLOR: Partial<Record<BucketKey, string>> = {
  balance: 'var(--c-st-hot)',
  progress: 'var(--c-st-uncon)',
  review: 'var(--c-st-warm)',
  paid: 'var(--c-st-booked)',
}

/**
 * STAGE BADGE COLOURS (Eli, 2026-09-03, from the approved mock
 * billing-badges-po-simple.html): In progress is COD's exact blue; amber waits
 * on someone in-house; Awaiting PO is a lighter blue (waiting on the label —
 * fixed literal, both themes, like every status colour); Approved and Paid are
 * green (his call — the Paid tab is rarely open, so they never sit together);
 * Not approved is hot; Closed is the wash. Buttons are never green — colour
 * belongs to status, a button is a verb.
 */
const STAGE_STYLE: Record<StageKey, React.CSSProperties> = {
  // RECOLOURED (Eli, 2026-09-07, corrected same day): nothing-is-happening
  // stages are GREY — a running session and a future one are dormant, not
  // signals. NEEDS REVIEW stays AMBER (the work in front of you); NEEDS
  // APPROVAL takes COD's freed blue (waiting on an owner). Review and
  // approval finally differ. The dashboard money tiles mirror this.
  progress:     { background: 'var(--c-wash2)', color: 'var(--c-fg)' },
  // GREEN IN PROGRESS (Eli, 2026-09-23, docs/design-refs/billing-multiday-
  // green.html): a running multi-day with every submitted night reviewed.
  // Same word as grey IN PROGRESS; the colour says "you've done last night,
  // nothing more today". Shares the fill with Ready to send / Paid on
  // purpose — Eli's call, the two-line badge and the missing button tell them
  // apart.
  progress_reviewed: { background: 'var(--c-st-booked)', color: 'var(--c-chip-ink)' },
  not_started:  { background: 'var(--c-wash2)', color: 'var(--c-fg)', opacity: 0.55 },
  review:       { background: 'var(--c-st-warm)', color: 'var(--c-chip-ink)' },
  invoice:      { background: 'var(--c-st-warm)', color: 'var(--c-chip-ink)', opacity: 0.75 },
  approval:     { background: 'var(--c-st-uncon)', color: 'var(--c-chip-ink)' },
  po:           { background: '#b9d5f1', color: 'var(--c-chip-ink)' },
  approved:     { background: 'var(--c-st-booked)', color: 'var(--c-chip-ink)' },
  not_approved: { background: 'var(--c-st-hot)', color: 'var(--c-hot-text)' },
  sent:         { background: 'var(--c-st-uncon)', color: 'var(--c-chip-ink)' },
  paid:         { background: 'var(--c-st-booked)', color: 'var(--c-chip-ink)' },
  closed:       { background: 'var(--c-wash2)', opacity: 0.65 },
  // COD's own stage (the sweep, 2026-09-07): a missed collection is hot.
  balance:      { background: 'var(--c-st-hot)', color: 'var(--c-hot-text)' },
}

/** "Wed, Sep 3" from a YYYY-MM-DD — local, never Date-parse of a bare string. */
function fmtDayHeading(iso: string | null): string {
  if (!iso) return 'No date'
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return iso
  const dt = new Date(y, m - 1, d)
  return dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

/** One sortable header cell — active column keeps the caret. */
function SortHd({ col, label, right, searching, sortCol, sortDir, clickSort }: {
  col: SortCol
  label: string
  right?: boolean
  searching: boolean
  sortCol: SortCol
  sortDir: 'asc' | 'desc'
  clickSort: (c: SortCol) => void
}) {
  const on = !searching && sortCol === col
  return (
    <span
      className={`${right ? 'c-r' : ''}${searching ? '' : ` c-bsort${on ? ' c-on' : ''}`}`.trim()}
      onClick={searching ? undefined : () => clickSort(col)}
      title={searching ? undefined : 'Click to sort · again to reverse · again for date order'}
    >
      {label}{on ? (sortDir === 'desc' ? ' ▼' : ' ▲') : ''}
    </span>
  )
}

/** One approval-strip row with the Total / Balance due pair: 9px padding ×2
 *  + two-line amount (~40px) + 6px gap. The strip's five-row cap reads it. */
const APPROVAL_ROW_H = 64

function Row({
  row, searching, hit, isOwner, busy, dragOver, showAge, badge, stage,
  onAct, onAttach, onMore, onOpen, onAp, onDragOver, onDragLeave, onDrop,
  noteCount, onNotes, onPoRequested,
}: {
  row: InvoiceRow
  searching: boolean
  /** While searching: the payment that matched ("Zelle $1,250.00 · memo 8842"),
      or null when the row matched on something already in view (v1.69.0). */
  hit?: string | null
  isOwner: boolean
  busy: boolean
  dragOver: boolean
  showAge: boolean
  /** The row's bucket, when 2+ COD bins are latched — null renders no cell. */
  badge: BucketKey | null
  /** The stage badge (2026-09-03; COD joined 2026-09-07) — one word for the
      whole position, both pipelines. */
  stage: { key: StageKey; label: string } | null
  onAct: () => void
  onAttach: () => void
  onMore: () => void
  onOpen: () => void
  /** Open the AP submission card for this row's client. */
  onAp: () => void
  onDragOver: (e: React.DragEvent) => void
  onDragLeave: () => void
  onDrop: (e: React.DragEvent) => void
  /** Collection notes on this work order (2026-09-24) — the dot, never the text. */
  noteCount: number
  onNotes: () => void
  /** PO requested (Lori, 2026-11-12): toggle the chase mark on an Awaiting PO row. */
  onPoRequested: (on: boolean) => void
}) {
  const overdue = isPastDue(row)
  const label = nextAction(row)
  const inStaged = stage !== null
  // THE ROW RENDERS NO APPROVE BUTTON on the billing side (Eli, 2026-09-03 —
  // the button column stops narrating): owners approve from the strip above
  // the list or inside the package window, both of which show the drift ⚠ and
  // the package first. nextAction still SAYS 'Approve' because approvalQueue's
  // membership is that predicate — the label is hidden here, never re-derived.
  // COD rows keep their Approve button: the COD side is untouched.
  const hideLabel = label === 'Approve' && !row.isCod
  // Approving is owners-only, so for everyone else the row has no action rather
  // than a button that will be refused by the database.
  const canAct = label !== 'Approve' || isOwner
  // Every row accepts a dropped PDF — replacing an invoice is legitimate — but
  // only a row waiting on its invoice ADVANCES on drop (see lib/billing).
  const wantsInvoice = row.step === 1
  // Lights only on the COD layout now — the billing side's stage badge already
  // says how far along the line a row is (Eli, 2026-09-03: "you no longer
  // need those"). In the staged layout there is no lights column at all.
  const showLights = !inStaged && ['progress', 'review', 'balance'].includes(row.bucket)
  // ANY live row can be closed (Eli, 2026-09-07 — the Lonzo duplicates were
  // step-0/1 rows, and the old `step >= 2` gate left them with NO ⋯ menu and
  // no way out of AR; "Voided — should never have existed" is exactly the
  // duplicate case). Paid and already-closed rows still can't.
  const canClose = row.bucket !== 'closed' && row.bucket !== 'paid'
  const hasMore = row.hasInvoiceDoc || canClose || (row.awaitingPo && !row.isCod)

  return (
    <div
      className={`c-brow${overdue ? ' c-od' : ''}${dragOver ? ' c-drop' : ''}`}
      style={{ opacity: busy ? 0.5 : 1, cursor: row.bookingId ? 'pointer' : 'default' }}
      // SINGLE click opens (Eli, 2026-09-01: "1 click from 2 clicks. driving me
      // nuts") — reversing the Aug 11 double-click ruling. The original fear
      // was a click aimed at the row's button opening the WO behind it; the
      // action and ⋯ cells stop click propagation now, so the button path and
      // the open path can't collide.
      onClick={onOpen}
      title={row.hasInvoiceDoc ? 'Click to see the package' : 'Click to open the work order'}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {badge && (
        <span
          className="c-bbin"
          style={{ background: BIN_COLOR[badge] ?? 'var(--c-wash2)', color: badge === 'balance' ? 'var(--c-hot-text)' : 'var(--c-chip-ink)' }}
        >
          {bucketLabel(badge)}
        </span>
      )}
      {/* THE STAGE BADGE (Eli, 2026-09-03) — the COD bin badge, on billing.
          One word for the whole position; the lights are gone. A COD hit in
          search wears its bin in the same column so the grid stays aligned. */}
      {stage && (
        /* MULTI-DAY, TWO WORDS (Eli, 2026-09-17, option 2A of
           docs/design-refs/submitted-row-options.html): a running session with
           a night waiting on review says NEEDS REVIEW over "in progress"; a
           running one with everything reviewed says IN PROGRESS over "all
           reviewed". One-night sessions are one word, as before. */
        <span className={`c-bbin${(stage.key === 'review' && row.stillRunning && row.daysTotal > 1) || stage.key === 'progress_reviewed' ? ' c-bbin-two' : ''}`} style={STAGE_STYLE[stage.key]}>
          {stage.label}
          {stage.key === 'review' && row.stillRunning && row.daysTotal > 1 && <small>in progress</small>}
          {stage.key === 'progress_reviewed' && <small>all reviewed</small>}
        </span>
      )}
      <span className="c-binv">{row.woNumber || row.invoiceNumber || '—'}</span>
      <span className="c-bwho">
        <b>{row.client}</b>
        {/* WHY THIS ROW (v1.69.0): the search matched a payment's memo, last
            four or amount, none of which the row shows. Straight after the
            client, because this cell cuts off at its right edge. An <em>, not
            a <span>: spans in here are dimmed to half. */}
        {hit ? (
          <em title={hit} style={{ fontStyle: 'normal', marginLeft: 7, padding: '1px 8px', borderRadius: 99, background: 'var(--c-wash2)', fontSize: 11, fontWeight: 700, verticalAlign: 'middle' }}>{hit}</em>
        ) : null}
        {/* AP CHIP — the label's submission procedure. Beside the CLIENT, never
            in the action column: that column is "only ever the next real act"
            (header ruling) and opening a reference is navigation, not an act.
            Renders only when the client has a procedure linked, so COD rows and
            unlinked labels stay clean. stopPropagation because the row itself
            opens the work order. */}
        {row.apProfileId && (
          <button
            onClick={e => { e.stopPropagation(); onAp() }}
            title={`How to send this invoice to ${row.client}`}
            style={{
              marginLeft: 7, padding: '1px 6px', borderRadius: 99,
              border: '1px solid var(--c-fg-3)', background: 'none', color: 'var(--c-fg-2)',
              font: 'inherit', fontSize: 9.5, fontWeight: 800, letterSpacing: '0.08em',
              lineHeight: 1.5, cursor: 'pointer', verticalAlign: 'middle',
            }}
          >AP</button>
        )}
        {row.artist ? <span> · {row.artist}</span> : null}
        {/* The real span and the real rooms. A raw 2026-08-05 on a four-day
            session read as a one-nighter, and nobody scans ISO dates. */}
        {row.dateRange ? <span> · {row.dateRange}</span> : null}
        {row.rooms ? <span> · {row.rooms}</span> : null}
        {/* Which bucket a hit lives in — only while searching, since otherwise
            the tab already says it. */}
        {searching ? <span> · {bucketLabel(row.bucket)}</span> : null}
      </span>

      {/* NOTES (Eli, 2026-11-11): the button, left of the flag — grey when
          empty, lit with the count when not; hover for the newest three,
          click to open and write. Was a ✎ + orange dot in the ⋯ cell.
          components/billing/CollectNotes NotesButton. */}
      <NotesButton workOrderId={row.workOrderId} count={noteCount} onOpen={onNotes} />

      {/* FLAG COLUMN — locked, so a row without a flag leaves the space empty
          rather than sliding everything else left. */}
      <span className="c-bflagcell">
        {row.unsubmittedDays.length > 0 && (row.completedBy || row.woCompleted) ? (
          // THE TRAIL CLOSES (Eli, 2026-09-22): the runner forgot, the office
          // picked it up and pressed Complete WO. Green, because this row no
          // longer needs anybody — it is the record of who covered, not a
          // thing to do. Only shown where a night WAS missed, so it never
          // becomes a badge on every completed work order.
          //
          // ONE COLUMN, ONE SENTENCE (Eli, 2026-09-23: "it will always say
          // submitted by. If they forget it goes flag in red, correct,
          // document by who corrected"). The runner's window closes with the
          // night — after that it is the office's job, so the office taking it
          // over is still a SUBMISSION, just by someone else. Same words as
          // the runner's tag, green instead of warm, so a rescued row reads at
          // a glance without a second vocabulary. "Completed by" was the first
          // attempt and it was wrong: it named the button pressed rather than
          // the duty discharged.
          <span className="c-bdone" title={`The runner never submitted ${row.unsubmittedDays.map(fmtDayHeading).join(', ')}${row.unsubmittedBy ? ` — ${row.unsubmittedBy} was on that night` : ''}. ${row.completedBy} corrected the work order and submitted it for them.`}>
            {/* No name on rows completed before completed_by_name existed
                (2026-09-22). "the office" is honest about what we know —
                inventing a name for a press nobody recorded would be worse
                than admitting the trail starts later. */}
            Submitted by {row.completedBy || 'the office'}
          </span>
        ) : row.unsubmittedDays.length > 0 ? (
          // NEVER SUBMITTED (Eli, 2026-09-17): the runner never turned that
          // night in, so nobody has said what happened in the room — check
          // the work order before billing a number nobody looked at. Hot,
          // and first: it outranks every other flag because every other
          // flag assumes the day was real.
          //
          // THE NAME (2026-09-22) is not a submitter — there isn't one. It is
          // whoever filed that studio's closing checklist that night, which is
          // the runner who was in the building. No checklist either, and the
          // chip stays nameless rather than guessing.
          <span className="c-bdrift" title={`The runner never submitted ${row.unsubmittedDays.length === 1 ? 'this day' : 'these days'}: ${row.unsubmittedDays.map(fmtDayHeading).join(', ')}${row.unsubmittedBy ? ` — ${row.unsubmittedBy} closed out that night` : ''} — open the work order, fix it and press Complete WO`}>
            Never submitted{row.unsubmittedBy ? ` · ${row.unsubmittedBy}` : ''}{row.unsubmittedDays.length > 1 ? ` · ${row.unsubmittedDays.length} days` : ''}
          </span>
        ) : row.rejectedAt ? (
          // NOT APPROVED: the owner looked and bounced it. The badge says so;
          // the flag carries the note and the way back — dropping the
          // corrected invoice on the row re-queues it (2026-09-03).
          <span className="c-bdrift" title={row.rejectNote ? `Owner: “${row.rejectNote}” — drop the corrected invoice on this row to send it back for approval` : 'The owner did not approve this package — drop the corrected invoice on this row to re-queue it'}>
            See note · drop the corrected invoice
          </span>
        ) : row.reopenedAt && !row.woCompleted ? (
          // REOPENED (Eli, 2026-10-21): "a visible tag on the WO in the
          // billing hub when it's reopened from under needs approval, so if
          // we need to update an invoice we don't lose track that it's
          // reopened — it stays under needs approval with no outer change."
          // Reopen on the work order sets it back to OPEN but only pulls it
          // out of billing from Needs invoice; with an invoice already on
          // file the row stayed at step 2 and looked like every other row.
          // WRITTEN, not derived (unlike drift): "open + invoice on file"
          // can't tell a reopen from an invoice attached before Complete,
          // which is a legal path. There is exactly ONE reopen path
          // (WorkOrderPopup.handleComplete), and it stamps reopened_at; the
          // same function clears it on the next Complete.
          // SINCE 2026-11-12 a reopen detaches the invoice, so the chip says
          // "recheck the invoice" only when one is still on the row (older
          // reopens) and plain "Reopened" otherwise.
          <span className="c-bdrift" title={`Reopened ${fmtDayHeading(row.reopenedAt.slice(0, 10))}${row.reopenedBy ? ` by ${row.reopenedBy}` : ''}${row.hasInvoiceDoc ? ' after the invoice was attached — make sure the invoice still matches before it is approved' : ' — finish it and press Complete WO again'}`}>
            Reopened{row.reopenedBy ? ` · ${row.reopenedBy}` : ''}{row.hasInvoiceDoc ? ' · recheck the invoice' : ''}
          </span>
        ) : row.invoiceDrift ? (
          // DRIFT: edited after the invoice went out. Hot, because the
          // alternative to seeing it here is hearing it from the client.
          <span
            className="c-bdrift"
            title={`Invoiced ${formatCurrency(String(row.invoicedTotal ?? 0))}, now ${formatCurrency(String(row.total))}`}
          >
            Changed since invoiced
          </span>
        ) : row.awaitingPo && !row.isCod ? (
          /* PO REQUESTED (Lori, 2026-11-12): the Awaiting PO pile was one
             pile — nothing said which invoices she had already sent out to
             the label for a PO. A manual mark: grey "Request PO" until she
             taps it, then "PO requested · LB · Nov 12"; tap again to undo.
             Lands beside the approved date (staged) or the Awaiting PO chip. */
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, justifyContent: 'flex-end', minWidth: 0 }} onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
            {stage && row.approvedAt && !row.poRequestedAt && (
              <span className="c-bhint">Approved {fmtDayHeading(row.approvedAt.slice(0, 10))}</span>
            )}
            {!stage && !row.poRequestedAt && <span className="c-bflag c-po">Awaiting PO</span>}
            {row.poRequestedAt ? (
              <button
                type="button"
                className="c-bporeq c-on"
                title={`Sent to the label for a PO${row.poRequestedBy ? ` by ${row.poRequestedBy}` : ''} · ${fmtDayHeading(row.poRequestedAt.slice(0, 10))}. Click to undo.`}
                onClick={() => onPoRequested(false)}
              >
                PO requested{row.poRequestedBy ? ` · ${row.poRequestedBy}` : ''} · {fmtDayHeading(row.poRequestedAt.slice(0, 10))}
              </button>
            ) : (
              <button type="button" className="c-bporeq" title="Mark that this invoice went out to the label to get its PO" onClick={() => onPoRequested(true)}>
                Request PO
              </button>
            )}
          </span>
        ) : row.closedReason ? (
          // The note renders ON THE ROW, not behind a click. The entire value of
          // recording a reason is that someone who was not there can read it.
          <span className="c-bflag c-soon" title={row.closedNote || undefined}>
            {closedReasonLabel(row.closedReason)}
            {row.closedNote ? ` · ${row.closedNote}` : ''}
          </span>
        ) : stage?.key === 'progress_reviewed' && row.reviewedThru ? (
          /* THE REVIEW STAMP (Eli, 2026-09-23): once the office has checked
             every night that's in, the runner's line gives way to the office's
             — same cell, green, the last act on the row. "Did I do yesterday"
             is answered without opening the WO. (Who and when need
             locked_by/locked_at on studio_time_rows — not yet; date only.) */
          <span className="c-bflag c-brev" title={`Every submitted night is reviewed through ${fmtDayHeading(row.reviewedThru)}`}>
            ✓ Reviewed thru {fmtDayHeading(row.reviewedThru)}
          </span>
        ) : row.step === 0 && row.submittedBy ? (
          /* WHO TURNED IT IN (Eli, 2026-09-17, option 1A): the same column
             that says "Runner never submitted" says who did — that column is
             the runner's line. Step 0 only; once an invoice is on it the cell
             has billing work to show. */
          <span className="c-bflag c-bsub" title={row.stillRunning ? `Latest night submitted by ${row.submittedBy}` : `Submitted by ${row.submittedBy}`}>
            Submitted by {row.submittedBy}
            {row.submittedAt ? <span className="c-bsubat"> {new Date(row.submittedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' })}</span> : null}
          </span>
        ) : row.notStarted && row.bucket === 'progress' && !stage ? (
          /* The staged layout's In-progress badge already says it. */
          <span className="c-bflag c-soon">Not started</span>
        ) : wantsInvoice ? (
          /* CLICK OR DROP (2026-09-03): the Attach button is gone, so the hint
             is also the picker. Swallows the click so the row doesn't open. */
          <span
            className="c-bhint"
            style={{ cursor: 'pointer' }}
            onClick={e => { e.stopPropagation(); onAttach() }}
          >
            {dragOver ? 'Release to attach' : 'Drop invoice here · or click'}
          </span>
        ) : row.staleDownload ? (
          // Downloaded days ago and still not sent. Hot, because the work is
          // already done and the only thing missing is the one act PRSFlo
          // cannot see.
          <span className="c-bdrift" title="The package was built but nobody has confirmed it went out">
            Built, not sent
          </span>
        ) : row.bucket === 'balance' ? (
          // A COD balance has no button — the money is recorded on the work
          // order, and a button here would be a second door to that field. But
          // a row with no button and no explanation reads as broken, so it says
          // where to go instead.
          <span className="c-bhint">Record payment on the WO</span>
        ) : row.hasInvoiceDoc && !showLights && !stage ? (
          // COD's sent/paid/closed rows show no lights, so without this there
          // is no sign the invoice is stapled on. The staged layout doesn't
          // need it — Invoiced is step 2, and every badge from Needs approval
          // up implies it.
          <span className="c-bflag c-soon">Invoice on file</span>
        ) : null}
      </span>

      {/* The lights column only exists on the COD layout — the staged grid has
          no cell for it (the badge replaced it, 2026-09-03). */}
      {!inStaged && <span>{showLights && <Lights row={row} />}</span>}

      {/* A PAID INVOICE OWES NOTHING (2026-10-08). Mark paid only stamps the
          state — it writes no payment row — so a paid billing row kept showing
          its full amount under "Balance" as if it were still owed. It now
          shows what was paid, dimmed, and its Age is frozen at how long the
          client took (lib/billing ageDays). */}
      {/* THE SESSION'S AMOUNT, ALWAYS (Eli, 2026-10-26: "i do need to be able
          to quick scan and see amounts of every session"). The column used to be
          the BALANCE — a settled COD row read "—", so the list couldn't be
          scanned for size. Now the total always leads; what's still owed sits
          under it when it's only part of the total; settled rows dim. */}
      {(() => {
        const settled = (!row.isCod && row.state === 'paid') || (row.total > 0 && row.balance <= 0)
        const partOwed = row.balance > 0 && row.balance < row.total
        return (
          <span className="c-bamt" style={{ lineHeight: 1.2, ...(settled ? { opacity: 0.45 } : {}) }}
            title={settled ? 'Paid in full — nothing owed' : row.balance > 0 ? `${formatCurrency(String(row.balance))} still owed` : undefined}>
            {row.total > 0 ? formatCurrency(String(row.total)) : '—'}
            {partOwed && (
              <span style={{ display: 'block', fontSize: 9.5, opacity: 0.75, color: row.bucket === 'balance' ? 'var(--c-st-hot)' : undefined }}>
                {formatCurrency(String(row.balance))} due
              </span>
            )}
          </span>
        )
      })()}
      {showAge && (
        <span
          className="c-bage"
          title={!row.isCod && row.state === 'paid' && row.ageDays != null ? `Paid ${row.ageDays} day${row.ageDays === 1 ? '' : 's'} after it was sent` : undefined}
        >{row.ageDays != null ? `${row.ageDays}d` : '—'}</span>
      )}

      {/* ONE ACTION PER ROW: whatever comes next. A row with five buttons is a
          row nobody reads.

          THE RARE ACTIONS GO BEHIND "⋯" (fix, 2026-08-11). They were two naked
          controls on the row — an "INV" that meant nothing, and a "✕" sitting
          directly beside the invoice you had just attached, which reads as
          "delete this". A destructive-looking glyph next to a thing you just
          created is the worst possible guess to invite. Opening the PDF and
          writing an invoice off are both rare and both deliberate, so they live
          together in a menu that names them in full. */}
      {/* A BUTTON IS NOT THE ROW (fix, 2026-08-13). The row opens the work order
          on double-click, and these controls sit inside it — so double-clicking
          Approve fired the button AND opened the work order behind it. Buttons
          swallow the double-click; only the row itself opens. */}
      <span className="c-bactcell" onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
        {/* THE GREYED DOWNLOAD IS GONE (2026-09-03). An Awaiting-PO row's
            button used to be a disabled Download pointing at the work order;
            now it is Add PO — the thing you actually came to do — so nothing
            here ever renders disabled. Nothing can still leave without a PO:
            Download simply isn't offered until one exists (nextAction). */}
        {label && canAct && !hideLabel && (
          <button className="c-bact" onClick={onAct}>
            {label}
          </button>
        )}
      </span>
      <span className="c-bmorecell" onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
        {/* The ✎ + dot that lived here (2026-09-24) is the Notes button
            left of the flag since 2026-11-11. */}
        {hasMore && (
          <button className="c-bmore" onClick={onMore} title="More — open the invoice, write it off, void it">⋯</button>
        )}
      </span>
    </div>
  )
}

/**
 * The overflow. Both actions are spelled out in full, because the version that
 * used a "✕" beside a freshly-attached invoice invited exactly the wrong guess.
 * "Close" here means close the INVOICE — write it off or void it — and the
 * modal it opens says so again before anything happens.
 */
function MoreModal({ row, isOwner, onCancel, onOpenDoc, onDetach, onClose, onPullBack, onUndoSent, onUndoPaid, onRedownload, onExportWo, onNoPo, onAddPo, onAp, onDelete }: {
  row: InvoiceRow
  /** Pull it back strips an owner's approval, so only an owner is offered it. */
  isOwner: boolean
  onUndoSent: () => void
  onUndoPaid: () => void
  onCancel: () => void
  onDetach: () => void
  /** Eli only — absent for everyone else, so the button never renders. */
  onDelete?: () => void
  onOpenDoc: () => void
  onAp: () => void
  onClose: () => void
  onPullBack: () => void
  onRedownload: () => void
  onExportWo: () => void
  onNoPo: () => void
  onAddPo: () => void
}) {
  // Mirrors Row's canClose — any live row (the step >= 2 gate trapped
  // duplicate step-0/1 rows in AR with no exit, 2026-09-07).
  const canClose = row.bucket !== 'closed' && row.bucket !== 'paid'
  return (
    <div className="c-bmodal-wrap" onClick={onCancel}>
      <div className="c-bmodal" onClick={e => e.stopPropagation()}>
        <div className="c-lozenge"><b>{row.woNumber || 'Work order'}</b></div>
        <div style={{ fontSize: 12.5, marginBottom: 12 }}>{row.client}</div>
        {row.hasInvoiceDoc && (
          <button className="c-bact c-bblock" onClick={onOpenDoc}>Open the attached invoice PDF</button>
        )}
        {/* THE UNDO FOR A DROP ON THE WRONG ROW (2026-10-06). Only while no
            approval is STORED (canDetachInvoice — see lib/billing for why the
            derived step is the wrong test). From approval onward Pull it back
            is the tool, because there the approval has to go with it. */}
        {canDetachInvoice(row) && (
          <button className="c-bact c-bblock" onClick={onDetach}>
            Remove the attached invoice — it went on the wrong work order
          </button>
        )}
        {/* The AP procedure. Duplicated from the row's chip on purpose: the chip
            is the shortcut at the moment of need, this is the findable home. */}
        {row.apProfileId && (
          <button className="c-bact c-bblock" onClick={onAp}>
            How to send this to {row.client}
          </button>
        )}
        {/* The rare sibling of Add PO — this job goes out without one. Same
            work_orders.no_po_needed field the WO screen writes; here because
            the WO trip was the whole complaint (2026-09-03). */}
        {row.awaitingPo && !row.isCod && (
          <button className="c-bact c-bblock" onClick={onNoPo}>
            No PO required — this one can go out without it
          </button>
        )}
        {/* THE COD SWEEP (2026-09-07): rare, but a COD client can send a PO —
            same strip, same work_orders.po_number field, never blocking. */}
        {row.isCod && row.step >= 1 && (
          <button className="c-bact c-bblock" onClick={onAddPo}>
            Add a PO number{row.poNumber ? ` (currently ${row.poNumber})` : ''}
          </button>
        )}
        {/* Build the package again — after a correction, or because the first
            download went astray. Here rather than on the row: the row's button
            is whatever comes NEXT, and once you have downloaded, what comes
            next is confirming it went out. */}
        {row.step === 3 && row.downloadedAt && (
          <button className="c-bact c-bblock" onClick={onRedownload}>Download the package again</button>
        )}
        {/* THE WORK ORDER, EARLY (Eli, 2026-10-01): a COD client's business
            management sometimes needs the WO in hand BEFORE they will pay the
            balance — and the only export used to sit behind approval. The WO
            alone (`wo=1`, no invoice stapled, internal fields excluded by
            lib/woPdf) is a client-safe document at any step; what approval
            protects is the INVOICE, which this does not include. COD only —
            billing clients get theirs through the normal cycle. */}
        {row.isCod && !(row.step === 3 && row.downloadedAt) && (
          <button className="c-bact c-bblock" onClick={onExportWo}>
            Export the work order PDF — for the client, before approval
          </button>
        )}
        {/* PULL IT BACK — one control that means "this isn't right, start the
            end of the process again". It clears the sent stamp, the approval
            AND the attached invoice, so the row lands back at Needs invoice and
            the cycle is exactly: fix the WO, attach the corrected invoice,
            re-approve, re-send.
            Not two undos to choose between. And it is the only way back out of
            Awaiting payment, which is what stops a misclicked send becoming a
            permanent lie about when the client was billed. */}
        {/* THE LIGHT UNDO (Eli, 2026-10-08) — see undoSent / undoPaid in
            lib/billing. Takes back only the press: the invoice and the
            approval stay, so billing can fix their own slip without an owner.
            Billing rows only — COD has no Mark sent or Mark paid. */}
        {!row.isCod && row.state === 'sent' && (
          <button className="c-bact c-bblock" onClick={onUndoSent}>
            Undo Mark sent — it hasn&rsquo;t gone out yet
          </button>
        )}
        {!row.isCod && row.state === 'paid' && (
          <button className="c-bact c-bblock" onClick={onUndoPaid}>
            Undo Mark paid — the money hasn&rsquo;t landed
          </button>
        )}
        {/* OWNERS ONLY since 2026-10-08. It clears the approval stamps, and the
            database lets only an owner change those — so for everyone else
            this button could only ever answer "ask Eli or Adam-Mike". They now
            have the light undo above for the slip they can actually make. */}
        {isOwner && (row.step >= 3 || row.state === 'approved' || row.state === 'awaiting_po') && row.bucket !== 'closed' && (
          <button className="c-bact c-bblock" onClick={onPullBack}>
            Pull it back — removes the invoice and the approval, back to the start
          </button>
        )}
        {onDelete && (
          <button className="c-bact c-bblock" onClick={onDelete} style={{ color: 'var(--c-st-hot)' }}>
            Delete this work order — every day and calendar card on it (kept, recoverable)
          </button>
        )}
        {canClose && (
          <button className="c-bact c-bblock" onClick={onClose}>
            Close this invoice — write it off or void it
          </button>
        )}
        <button className="c-bact c-bmuted c-bblock" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}

/**
 * THE PACKAGE — what the client is about to receive, in one window.
 *
 * Eli, 2026-08-11: "once the invoice is attached, when you double click the row
 * you get to see both combined. See what the actual package looks like."
 *
 * Not a merged PDF — that still needs a PDF library and the work order rendered
 * to a real file. But the REVIEW problem is not the file format, it is being
 * able to look at both halves together before sending, and a two-pane window
 * solves that completely. The work order pane is the real WorkOrderPopup
 * rendered inline, so it is fully editable and prints from its own button; the
 * invoice pane is the stored PDF.
 */
function PackageModal({ row, booking, onClose, onDecided, isOwner, approverId, approverName, queue }: {
  row: InvoiceRow
  booking: Booking
  onClose: () => void
  /** After Approve / Don't approve succeeds: the hub swaps this window to the
   *  next package waiting, or closes it when there is none (2026-10-06). */
  onDecided: (kind: 'ok' | 'ret') => void | Promise<void>
  isOwner: boolean
  approverId: string | null
  approverName: string
  /** The owner's approval sitting — renders the queue cards across the top. */
  queue?: { rows: InvoiceRow[]; decided: Record<string, 'ok' | 'ret'>; onJump: (r: InvoiceRow) => void } | null
}) {
  // ── THE APPROVAL SURFACE (Eli, 2026-09-01): "the approval needs to be the
  // package, black and white — the owner needs to approve what is actually
  // going out." Owners with an approval pending land on the PACKAGE view (the
  // live B&W render from the same generator that builds the client PDF), with
  // Approve / Don't approve in the footer. The loop is entirely in-window:
  // review the B&W → Don't approve + note → billing fixes on the Work order
  // tab (the live editor) → Send for approval → review the fresh B&W → Approve.
  const approvalPending = isOwner && row.step === 2
    && (nextAction(row) === 'Approve' || row.rejectedAt !== null)
  const [busy, setBusy] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const [rejectNote, setRejectNote] = useState('')
  // UNSAVED WORK-ORDER EDITS (2026-10-06). The Work order tab is the live
  // editor, but this window's Close, its backdrop and its other tabs all
  // unmount it without going through the work order's own "you've made
  // changes" question — an hour of corrections could vanish on a stray click.
  // The work order reports its dirty flag (onDirtyChange); anything that would
  // leave it while dirty parks here and asks first.
  //
  // IT DOES NOT OFFER "DISCARD". Throwing the edits away properly is not just
  // unmounting: "Delete day" has already hit the database and only the work
  // order's own Cancel puts those rows back. So the question has one answer —
  // go back and press Save or Cancel on the work order — and those two buttons
  // close this window themselves.
  const [woDirty, setWoDirty] = useState(false)
  const [blocked, setBlocked] = useState(false)
  // A function, not a const: `view` is declared further down.
  function dirtyOnWo() { return view === 'wo' && woDirty }
  function leave(fn: () => void) {
    if (dirtyOnWo()) setBlocked(true)
    else fn()
  }
  // WHAT ACTUALLY WENT OUT WINS (ruling 2026-08-11). Once a package has been
  // built, the default view is the STORED FILE — page for page, as the client
  // received it. Eli: "we need to see what's actually going out — see a bug we
  // missed, info looks weird to client."
  //
  // Re-rendering the live work order instead would show what it says TODAY, and
  // the moment you go looking is precisely when something is wrong, which is the
  // worst possible time to be handed a reconstruction. The work order pane is
  // still there, and still editable — it is just no longer what "the package"
  // means once one exists.
  type View = 'pkg' | 'sent' | 'wo' | 'inv'
  const [view, setView] = useState<View>(approvalPending ? 'pkg' : row.hasPackage ? 'sent' : 'wo')
  const [urls, setUrls] = useState<{ pkg?: string | null; sent?: string | null; inv?: string | null }>({})

  // Signed on demand — the URLs are short-lived, and most visits open one pane.
  // 'pkg' is different: a LIVE B&W build fetched to a blob (previewPackageUrl),
  // revoked on unmount. Rebuilt fresh every time the modal opens, which is the
  // point — after a fix, reopening shows the corrected artifact.
  useEffect(() => {
    let alive = true
    if (view === 'pkg' && urls.pkg === undefined) {
      previewPackageUrl(row.workOrderId).then(u => { if (alive) setUrls(p => ({ ...p, pkg: u })) })
    }
    if (view === 'sent' && urls.sent === undefined) {
      signedPackageUrl(row.workOrderId).then(u => { if (alive) setUrls(p => ({ ...p, sent: u })) })
    }
    if (view === 'inv' && urls.inv === undefined) {
      signedInvoiceUrl(row.workOrderId).then(u => { if (alive) setUrls(p => ({ ...p, inv: u })) })
    }
    return () => { alive = false }
  }, [view, urls.pkg, urls.sent, urls.inv, row.workOrderId])
  useEffect(() => () => { if (urls.pkg) URL.revokeObjectURL(urls.pkg) }, [urls.pkg])

  const doc = view === 'pkg' ? urls.pkg : view === 'sent' ? urls.sent : urls.inv

  async function doApprove() {
    if (busy) return
    // Approving signs off the SAVED numbers. With unsaved edits on the work
    // order tab, the owner would approve a total they are no longer looking at.
    if (dirtyOnWo()) { setBlocked(true); return }
    setBusy(true)
    const ok = await approveInvoice(row, approverId, approverName || undefined)
    // Stays busy until the window has moved on, so a second click cannot land
    // on the row that was just approved.
    if (ok) { toast(`Approved — ${formatCurrency(String(row.total))}`, 'success'); await onDecided('ok') }
    setBusy(false)
  }
  async function doReject() {
    if (busy) return
    if (dirtyOnWo()) { setBlocked(true); return }
    setBusy(true)
    const ok = await rejectInvoice(row, approverId, approverName, rejectNote)
    if (ok) { toast('Returned to billing with your note', 'success'); await onDecided('ret') }
    setBusy(false)
  }

  return (
    <div className="c-bmodal-wrap" onClick={() => leave(onClose)}>
      <div className="c-bpkg" onClick={e => e.stopPropagation()}>
        {queue && <QueueBar queue={queue} current={row.workOrderId} go={r => leave(() => queue.onJump(r))} />}
        <div className="c-bpkghd" style={queue ? { borderTop: '1px solid var(--c-wash2)' } : undefined}>
          <div style={{ minWidth: 0 }}>
            <span className="c-label" style={{ display: 'block', marginBottom: 2 }}>
              {row.woNumber || 'Work order'}
              {row.poNumber ? ` · PO ${row.poNumber}` : row.noPoNeeded ? ' · no PO required' : ''}
            </span>
            <b style={{ fontSize: 14 }}>{row.client}</b>
            <span style={{ opacity: 0.5, fontSize: 12 }}> · {formatCurrency(String(row.total))}</span>
          </div>
          {/* THE TOGGLE SITS IN THE MIDDLE (Eli, 2026-08-13). It used to be
              pushed to the right by a spacer, so it crowded the Close button and
              left the whole left half of the bar empty. Equal flex on both sides
              centres it against the WINDOW rather than against whatever length
              the client's name happens to be. */}
          <div style={{ flex: 1 }} />
          <div className="c-seg">
            {/* The PACKAGE — the live B&W build, what the client would receive
                today. First when an approval is pending: it is the thing being
                signed. ('As sent' remains the frozen artifact for sent ones.) */}
            {approvalPending && (
              <button className={view === 'pkg' ? 'c-on' : ''} onClick={() => leave(() => setView('pkg'))}>Package</button>
            )}
            {row.hasPackage && (
              <button className={view === 'sent' ? 'c-on' : ''} onClick={() => leave(() => setView('sent'))}>
                {/* "Previously saved" (Eli 2026-09-07 — "As built" read as jargon
                    next to the live Package build). "As sent" stays: once sent,
                    that label is the whole meaning. */}
                {row.sentAt ? 'As sent' : 'Previously saved'}
              </button>
            )}
            <button className={view === 'wo' ? 'c-on' : ''} onClick={() => setView('wo')}>Work order</button>
            <button className={view === 'inv' ? 'c-on' : ''} onClick={() => leave(() => setView('inv'))}>Invoice</button>
          </div>
          <div style={{ flex: 1 }} />
          <button className="c-bact c-bmuted" onClick={() => leave(onClose)}>Close</button>
        </div>

        {/* Says plainly which of the two you are looking at, because the whole
            point is that they can differ. */}
        {view === 'wo' && row.hasPackage && (
          <div className="c-bnote" style={{ padding: '0 14px 6px' }}>
            This is the work order as it stands now — it may differ from the package
            that went out. {row.invoiceDrift ? 'It does: the total has changed since it was invoiced.' : ''}
          </div>
        )}

        {/* A standing rejection travels with the record — the note is the
            assignment, visible to whoever opens the window next. */}
        {row.rejectedAt && (
          <div className="c-bnote" style={{ padding: '0 14px 6px', color: 'var(--c-st-hot)' }}>
            Returned by the owner{row.rejectNote ? <> — “{row.rejectNote}”</> : ''}. Fix the work order, then drop the corrected invoice on the row — that puts it back in the approval queue.
          </div>
        )}

        <div className="c-bpkgbody">
          {view === 'wo'
            ? <WorkOrderPopup
                booking={booking}
                inline
                onClose={onClose}
                onDirtyChange={setWoDirty}
                // FIX → TOGGLE BACK → FRESH BUILD (Eli, 2026-09-01: "if you
                // change the digital version the bw version builds again").
                // A save drops the cached Package/As-built URLs, so returning
                // to the Package tab re-fetches a build that includes the fix.
                // (Sent packages are untouchable here — the Package tab only
                // exists pre-send.)
                onSaved={() => setUrls(p => {
                  if (p.pkg) URL.revokeObjectURL(p.pkg)
                  return { inv: p.inv }
                })}
              />
            : doc
              ? <iframe src={doc} title={view === 'pkg' ? 'Package preview' : view === 'sent' ? 'Package' : 'Invoice'} style={{ width: '100%', height: '100%', border: 'none', borderRadius: 12, background: '#fff' }} />
              : doc === null
                ? <div className="c-bempty">{view === 'pkg' ? 'The package could not be built.' : 'That file isn’t there any more.'}</div>
                : <div className="c-bempty">{view === 'pkg' ? 'Building the package…' : 'Loading…'}</div>}
        </div>

        {blocked && (
          <div className="c-bmodal-wrap" style={{ zIndex: 10060 }} onClick={() => setBlocked(false)}>
            <div className="c-bmodal" onClick={e => e.stopPropagation()}>
              <div className="c-lozenge"><b>You&rsquo;ve changed the work order</b></div>
              <div style={{ fontSize: 11.5, color: 'var(--c-fg-2)', lineHeight: 1.55, marginBottom: 12 }}>
                Those changes are not saved yet. Press <b style={{ color: 'var(--c-fg)' }}>Save</b> on the work order to keep them, or <b style={{ color: 'var(--c-fg)' }}>Cancel</b> on it to drop them. Either one closes this window.
              </div>
              <button className="c-bact c-bblock" onClick={() => setBlocked(false)}>Back to the work order</button>
            </div>
          </div>
        )}

        {/* ── THE OWNER'S CALL (owners only, while an approval is pending).
            Approve signs off the numbers as they stand; Don't approve REQUIRES
            a note and returns the row to billing with a hot RETURNED chip. */}
        {approvalPending && !rejecting && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderTop: '1px solid var(--c-wash2)' }}>
            <span style={{ fontSize: 10.5, opacity: 0.55 }}>
              {row.rejectedAt ? 'You returned this — approving accepts the fix.' : 'This is what the client receives.'}
            </span>
            <button
              className="c-bact"
              style={{ marginLeft: 'auto', opacity: busy ? 0.5 : 1 }}
              disabled={busy}
              onClick={() => setRejecting(true)}
            >Don&apos;t approve…</button>
            <button
              className="c-bact"
              // Not green (Eli, 2026-09-03): colour belongs to status — a
              // button is a verb. The approvals strip's Approve is plain too.
              style={{ opacity: busy ? 0.5 : 1 }}
              disabled={busy}
              onClick={doApprove}
            >{busy ? 'Working…' : `Approve ${formatCurrency(String(row.total))}`}</button>
          </div>
        )}
        {approvalPending && rejecting && (
          <div style={{ padding: '10px 14px', borderTop: '1px solid var(--c-wash2)' }}>
            <div style={{ fontSize: 10.5, opacity: 0.55, marginBottom: 6 }}>
              What needs fixing? Billing sees this note on the row.
            </div>
            <textarea
              className="c-input"
              value={rejectNote}
              onChange={e => setRejectNote(e.target.value)}
              autoFocus
              rows={2}
              placeholder="e.g. Aug 28 OT is missing — should be 2h at $195"
              style={{ width: '100%', resize: 'vertical', boxSizing: 'border-box' }}
            />
            <div style={{ display: 'flex', gap: 8, marginTop: 7, justifyContent: 'flex-end' }}>
              <button className="c-bact c-bmuted" disabled={busy} onClick={() => setRejecting(false)}>Back</button>
              <button
                className="c-bact"
                disabled={busy || !rejectNote.trim()}
                style={{ opacity: busy || !rejectNote.trim() ? 0.5 : 1 }}
                onClick={doReject}
              >{busy ? 'Working…' : 'Return to billing'}</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * Closing always asks WHY. Written off means money was owed and collection was
 * abandoned; voided means the invoice should never have existed. Same bucket,
 * different things at tax time — and the database refuses a close without one.
 */
function CloseModal({ row, onCancel, onConfirm }: {
  row: InvoiceRow
  onCancel: () => void
  onConfirm: (reason: ClosedReason, note: string) => void
}) {
  // A DROPDOWN AND A NOTE (Eli, 2026-09-10). This used to be two buttons —
  // written off / voided — which could not tell a cancelled session we chose
  // not to charge from a duplicate that should never have existed, and offered
  // nowhere to say so. Both still land in the same bucket; the difference is
  // whether anyone can reconstruct the decision a year later.
  const [reason, setReason] = useState<ClosedReason | ''>('')
  const [note, setNote] = useState('')
  // 'Other' without a note is a reason that explains nothing — the one case
  // where the sentence carries all the meaning, so it is required there only.
  const needsNote = reason === 'other'
  const ready = !!reason && (!needsNote || note.trim().length > 0)
  return (
    <div className="c-bmodal-wrap" onClick={onCancel}>
      <div className="c-bmodal" onClick={e => e.stopPropagation()}>
        <div className="c-lozenge"><b>Close this invoice</b></div>
        <div style={{ fontSize: 12.5, marginBottom: 4 }}>{row.client}</div>
        <div style={{ fontSize: 11.5, opacity: 0.6, marginBottom: 12 }}>
          {row.balance > 0 ? `${formatCurrency(String(row.balance))} outstanding` : 'Nothing outstanding'}
          {' · '}It leaves every pipeline and stops counting toward what you&apos;re owed. Still searchable.
        </div>

        <select
          value={reason}
          onChange={e => setReason(e.target.value as ClosedReason | '')}
          className="c-input c-inset2"
          style={{ width: '100%', marginBottom: 8, fontSize: 12 }}
        >
          <option value="">Why is it being closed?</option>
          {CLOSED_REASONS.map(r => <option key={r.key} value={r.key}>{r.label}</option>)}
        </select>

        <textarea
          value={note}
          onChange={e => setNote(e.target.value)}
          rows={3}
          placeholder={needsNote ? 'Required — what happened?' : 'Anything worth knowing later (optional)'}
          className="c-input c-inset2"
          style={{ width: '100%', marginBottom: 10, fontSize: 11.5, resize: 'vertical', fontFamily: 'inherit' }}
        />

        <button
          className="c-bact c-bblock"
          disabled={!ready}
          style={{ opacity: ready ? 1 : 0.4, cursor: ready ? 'pointer' : 'default' }}
          onClick={() => { if (ready) onConfirm(reason as ClosedReason, note) }}
        >
          {ready ? 'Close invoice' : needsNote ? 'Say why, then close' : 'Pick a reason'}
        </button>
        <button className="c-bact c-bmuted c-bblock" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}


// ── APPROVAL QUEUE CARDS (Eli, 2026-10-26; docs/design-refs/approval-queue-options.html)
// Small carved cards — client, artist, amount, place in line — used in two
// places: the hub's approval strip and the bar across the top of the package
// window. "not a fan of the small bubbles, but maybe make them small cards?"

/**
 * TOTAL and BALANCE DUE on an approval row (Eli, 2026-11-11: "two have been
 * paid and have a 0 balance, one has a small balance, but on the line you
 * see the total amount … how about even simpler. total and balance due").
 * The AR convention is Amount · Paid · Balance Due with Balance Due carrying
 * the weight; Eli's cut is the two that matter here, on every row, always —
 * no rules about when a line shows. Balance reads hot when anything is
 * owed and dims to $0.00 when it isn't. The ⚠ for a total that drifted
 * since the invoice went on stays on the total, as before.
 */
function TotalAndBalance({ row, compact }: { row: InvoiceRow; compact?: boolean }) {
  const owed = row.balance > 0
  const lab: React.CSSProperties = { fontSize: 8, fontWeight: 800, letterSpacing: '.08em', textTransform: 'uppercase', opacity: 0.4, lineHeight: 1 }
  const num: React.CSSProperties = { fontWeight: 800, fontSize: compact ? 11 : 12.5, whiteSpace: 'nowrap', lineHeight: 1.2, fontFamily: compact ? "'DM Mono', ui-monospace, monospace" : undefined }
  const money = (n: number) => compact ? formatCurrency(String(Math.round(n))).replace(/\.00$/, '') : formatCurrency(String(n))
  return (
    <span style={{ display: 'inline-flex', gap: compact ? 8 : 16, alignItems: 'flex-end' }}>
      <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
        <span style={lab}>Total</span>
        <span
          title={row.invoiceDrift ? `The work order changed after the invoice was attached — invoiced ${formatCurrency(String(row.invoicedTotal ?? 0))}, now ${formatCurrency(String(row.total))}. Approve to accept the new figure.` : undefined}
          style={{ ...num, color: row.invoiceDrift ? 'var(--c-st-hot)' : undefined }}
        >
          {money(row.total)}{row.invoiceDrift ? ' ⚠' : ''}
        </span>
      </span>
      <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
        <span style={lab}>{compact ? 'Due' : 'Balance due'}</span>
        {/* GREEN WHEN PAID (Eli, 2026-11-11: "need indication that it's
            paid"). A dim $0.00 read as nothing; green is the "money is in"
            colour everywhere else on the hub. Billing rows not yet sent
            have balance = total, so they never read green here. */}
        <span style={{ ...num, color: owed ? 'var(--c-st-hot)' : row.total > 0 ? 'var(--c-st-booked)' : undefined, opacity: owed || row.total > 0 ? 1 : 0.45 }}>{money(Math.max(0, row.balance))}</span>
      </span>
    </span>
  )
}

function QueueCard({ row, idx, on, decided, onClick, grow }: {
  row: InvoiceRow; idx: number | null; on?: boolean; decided?: 'ok' | 'ret'; onClick: () => void; grow?: boolean
}) {
  const status = decided === 'ok' ? <span style={{ color: 'var(--c-st-booked)' }}>Approved</span>
    : decided === 'ret' ? <span style={{ color: 'var(--c-st-hot)' }}>Returned</span>
    : row.invoiceDrift ? <span style={{ color: 'var(--c-st-hot)' }}>Changed ⚠</span>
    : row.rejectedAt ? <span style={{ opacity: 0.6 }}>Fixed</span>
    : row.isCod ? <span style={{ opacity: 0.6 }}>COD</span>
    : null
  return (
    <div onClick={onClick} className={on ? undefined : 'c-qcard'} data-on={on ? '1' : undefined}
      title={[row.client, row.artist, row.dateRange, row.rooms].filter(Boolean).join(' · ')}
      style={{
        // 156 → 176 wide, 66 → 72 tall (Eli, 2026-11-13: "some ui issue here")
        // — since v1.52.2 the foot carries Total + Due, and the status word
        // ("Approved", "COD") no longer fits beside them; it moved up next to
        // the card number, so the foot is money only.
        flex: grow ? '1 1 0' : '0 0 176px', minWidth: 0, height: 72, borderRadius: 12, padding: '8px 10px', cursor: 'pointer',
        position: 'relative', display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
        ...(on
          ? { background: 'var(--c-srf, var(--c-bg))', boxShadow: 'var(--c-softsh), inset 0 0 0 1.5px var(--c-fg)' }
          : { background: 'var(--c-bg)', opacity: decided ? 0.45 : grow ? 1 : 0.65 }),
      }}>
      <span style={{ position: 'absolute', top: 6, right: 9, display: 'inline-flex', alignItems: 'baseline', gap: 6 }}>
        {status && <span style={{ fontSize: 8.5, fontWeight: 800, letterSpacing: '.06em', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{status}</span>}
        {idx !== null && <span className="c-mono" style={{ fontSize: 9.5, opacity: 0.4 }}>{idx + 1}</span>}
      </span>
      <div style={{ minWidth: 0, paddingRight: idx !== null || status ? 70 : 0 }}>
        <div style={{ fontSize: 11.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1.25 }}>{row.client}</div>
        <div style={{ fontSize: 10, opacity: 0.55, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1.3 }}>{row.artist || row.dateRange || ' '}</div>
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline' }}>
        <TotalAndBalance row={row} compact />
      </div>
    </div>
  )
}

function QueueBar({ queue, current, go }: {
  queue: { rows: InvoiceRow[]; decided: Record<string, 'ok' | 'ret'> }
  current: string
  go: (r: InvoiceRow) => void
}) {
  const isMobile = useIsMobile()
  const i = queue.rows.findIndex(r => r.workOrderId === current)
  const left = queue.rows.filter(r => !queue.decided[r.workOrderId]).length
  const railRef = useRef<HTMLDivElement | null>(null)
  const prev = i > 0 ? queue.rows[i - 1] : null
  const next = i >= 0 && i < queue.rows.length - 1 ? queue.rows[i + 1] : null

  // Keep the current card in view.
  useEffect(() => {
    const el = railRef.current?.querySelector('[data-on="1"]') as HTMLElement | null
    el?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [current])

  // ← → step through, unless typing.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = (document.activeElement?.tagName || '').toLowerCase()
      if (t === 'input' || t === 'textarea' || t === 'select' || t === 'iframe') return
      if (e.key === 'ArrowLeft' && prev) { e.preventDefault(); go(prev) }
      if (e.key === 'ArrowRight' && next) { e.preventDefault(); go(next) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [prev, next, go])

  const arrows = (side: 'l' | 'r') => (
    <div style={{ flexShrink: 0, width: 58, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
      {side === 'l'
        ? <button className="c-bact" disabled={!prev} style={{ opacity: prev ? 0.8 : 0.2 }} onClick={() => prev && go(prev)}>‹ Prev</button>
        : <button className="c-bact" disabled={!next} style={{ opacity: next ? 0.8 : 0.2 }} onClick={() => next && go(next)}>Next ›</button>}
      <span className="c-mono" style={{ fontSize: 10.5, opacity: 0.6 }}>{side === 'l' ? `${i + 1} of ${queue.rows.length}` : left ? `${left} left` : 'done'}</span>
    </div>
  )

  if (isMobile) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, padding: '8px 12px', flexShrink: 0 }}>
        <button className="c-bact" disabled={!prev} onClick={() => prev && go(prev)}>‹</button>
        <span className="c-mono" style={{ fontSize: 11, opacity: 0.7 }}>{i + 1} of {queue.rows.length} · {left} left</span>
        <button className="c-bact" disabled={!next} onClick={() => next && go(next)}>›</button>
      </div>
    )
  }
  return (
    <div style={{ display: 'flex', alignItems: 'stretch', gap: 10, padding: '10px 14px 0', flexShrink: 0 }}>
      {arrows('l')}
      <div ref={railRef} className="c-qrail" style={{ flex: 1, minWidth: 0, display: 'flex', gap: 8, overflowX: 'auto', padding: '4px 2px 8px' }}>
        {queue.rows.map((r, j) => (
          <QueueCard key={r.workOrderId} row={r} idx={j} on={r.workOrderId === current} decided={queue.decided[r.workOrderId]}
            onClick={() => { if (r.workOrderId !== current) go(r) }} />
        ))}
      </div>
      {arrows('r')}
    </div>
  )
}
