// ─────────────────────────────────────────────────────────────────────────────
// lib/billing — the invoice lifecycle (docs/design-refs/billing-hub-v2.html).
//
// v2 SUPERSEDES billing-hub-final.html, which is stale. Do not port from it.
//
// Replaces the Dropbox folder system. Those folders — COD paid / COD with
// balance / needing approval / approved-awaiting-PO / sent & open / sent & paid
// — were a status field Eli maintained by hand. Here they are buckets derived
// from, or stored on, the work order.
//
// THE ONE RULE THAT SHAPES EVERYTHING: **PRSFlo owns the workflow and the
// documents; QuickBooks keeps owning the money.** That is what dissolves the
// two-sets-of-books problem — the two systems track different things. Nothing
// here claims to be the accounting.
//
// STORED vs DERIVED — the honest split:
//   · COD buckets are COMPUTED (charges vs payments, via lib/woTotals.ts — the
//     same function the WO screen displays). Nobody files a COD invoice, and
//     storing its state would create a second number that can disagree with the
//     one on screen.
//   · BILLING buckets are STORED, because nothing in PRSFlo can know that Eli
//     approved something or that a cheque cleared three weeks ago. Those are
//     human acts. Pretending to compute them would produce a confidently wrong
//     AR screen, which is worse than an honest manual one.
//
// AGING RUNS FROM `invoice_sent_at`, never from the session date. A session
// invoiced three weeks late is not three weeks overdue.
//
// APPROVAL IS OWNERS ONLY and is enforced by a Postgres trigger (migration
// 20260811120000), not by the check in this file. The check here exists to give
// a decent message before the round-trip; the database is what makes it true.
// ─────────────────────────────────────────────────────────────────────────────

import { unsubmittedDaysOf, studioSlugOf } from './unsubmitted'
import { supabase } from '@/lib/supabase'
import { dbResult } from '@/lib/db'
import { computeWoTotals } from '@/lib/woTotals'
import { getLocalToday } from '@/lib/time'
import { formatCurrency } from '@/lib/format'
import { bookingShouldHaveWorkOrder } from '@/lib/createWorkOrder'
import { logWoActivity } from '@/lib/woActivity'

// ─── Types ───────────────────────────────────────────────────────────────────

/**
 * Stored states. COD work orders carry NULL — their bucket is computed —
 * with ONE exception (2026-09-01): the owner's approval writes 'approved' on
 * COD too, because an approval is a human act and human acts are stored
 * (the STORED vs DERIVED doctrine above). COD buckets still never read it;
 * only the step ladder does.
 */
export type InvoiceState =
  | 'needs_invoice' | 'needs_approval' | 'approved' | 'awaiting_po' | 'sent' | 'paid' | 'closed'

/**
 * WHY an invoice was closed. Widened 2026-09-10 (Eli: "need a drop down + free
 * text for closed invoices so we can put a message in there") — two options
 * could not distinguish a cancelled session we chose not to charge from a
 * duplicate we should never have raised, and both live in the same bucket.
 *
 * 'written_off' | 'voided' are the ORIGINALS and stay legal: existing closed
 * rows carry them, and guessing which flavour an old row meant would be
 * inventing history rather than recording it.
 */
export type ClosedReason =
  | 'written_off' | 'voided'
  | 'written_off_bad_debt' | 'written_off_goodwill'
  | 'voided_cancelled' | 'voided_duplicate' | 'voided_error'
  | 'settled_adjusted' | 'other'

/** The dropdown, in order. Label is what a person picks and what the row shows. */
export const CLOSED_REASONS: { key: ClosedReason; label: string }[] = [
  { key: 'written_off_bad_debt',  label: 'Written off — bad debt' },
  { key: 'written_off_goodwill',  label: 'Written off — client goodwill' },
  { key: 'voided_cancelled',      label: 'Voided — session cancelled, no charge' },
  { key: 'voided_duplicate',      label: 'Voided — duplicate invoice' },
  { key: 'voided_error',          label: 'Voided — billing error' },
  { key: 'settled_adjusted',      label: 'Settled at an adjusted amount' },
  { key: 'other',                 label: 'Other — say why' },
]

/** Display for any reason INCLUDING the two legacy values. */
export function closedReasonLabel(r: ClosedReason | null): string {
  if (!r) return 'Closed'
  const hit = CLOSED_REASONS.find(x => x.key === r)
  if (hit) return hit.label
  return r === 'written_off' ? 'Written off' : 'Voided'
}

/**
 * TWO PIPELINES, NOT ONE (RULING 2026-08-11) — v2, superseding the nine-tab
 * single pipeline.
 *
 *   · BILLING: assemble → approve → send → chase → paid. Days to weeks.
 *   · COD:     money is already in → check it is accurate → done. Minutes.
 *
 * Eli: "the majority of COD do not go through a billing process, they are just
 * checked for accuracy, approved and then they are done." Forcing both through
 * one set of tabs is what made nine tabs feel necessary. They share a work order
 * and nothing else, so they get a toggle.
 */
export type Pipeline = 'billing' | 'cod'

/**
 * The tabs. Four for billing, four for COD.
 *
 * UPCOMING IS GONE (Eli, 2026-08-19, launch morning: "ditch the upcoming bin
 * and just organize all WO into in progress based on date"). It kept catching
 * real work — a session on its own day, after its start time, is not
 * "upcoming" to anyone standing in the building, and no derivation of
 * "has it started" from a date column can beat just showing the row where
 * the work lives. In progress now holds everything pre-send, sorted so
 * started work leads and not-yet-started sessions sit below it (sortBucket).
 *
 * The four steps v1 modelled as PLACES (open → needs invoice → needs approval →
 * approved) were never four places. They are one package being assembled, so
 * they collapse into `progress` and become three lights on the row. Every
 * serious AR tool separates by WHO IS WAITING, not by which rung of the ladder
 * something is on.
 */
export type BucketKey =
  // Shared
  | 'progress'   // being assembled
  | 'paid'
  | 'closed'     // written off / voided — the archive for BOTH pipelines
  // Billing
  | 'notstarted' // first day is in the future — parked out of the working list
  | 'po'         // approved, waiting on the CLIENT's PO — parked (2026-09-14)
  | 'awaiting'   // sent, waiting on the client's money
  // COD
  | 'balance'    // collection was missed. Rare, critical, leads its side.
  | 'review'     // money is in; check the WO and attach the invoice

export type Bucket = { key: BucketKey; label: string; pill: string; hot?: boolean }

export const BILLING_TABS: Bucket[] = [
  { key: 'progress',   label: 'In progress',      pill: 'c-fill-warm' },
  // NOT STARTED (Eli, 2026-09-03: "all my future sessions are clogging up the
  // top of the billing item list… a not started yet category that is a tab
  // that defaults to off"). This half-reverses his own Aug 19 "ditch the
  // upcoming bin" — but only half: the Aug 19 complaint was a session on its
  // OWN DAY, after its start time, being filed as not-work-yet. This bucket
  // catches only sessions whose FIRST day is in the future, so today's work
  // stays in In progress and the date-sorted list stops leading with next
  // month's lockouts. "Defaults to off" = In progress stays the landing tab.
  { key: 'notstarted', label: 'Not started',      pill: 'c-fill-uncon' },
  // AWAITING PO IS PARKED (Eli, 2026-09-14: "we have most invoices sitting in
  // awaiting PO… I don't want needs-review invoices sitting on 2nd+ pages").
  // Same move as Not started: a row waiting on SOMEONE ELSE leaves the working
  // list. In progress is then only rows that need a hand from us. The row's
  // button is still Add PO; nothing about the PO flow changes, only the tab.
  { key: 'po',         label: 'Awaiting PO',      pill: 'c-fill-uncon' },
  { key: 'awaiting',   label: 'Awaiting payment', pill: 'c-fill-uncon' },
  { key: 'paid',       label: 'Paid',             pill: 'c-fill-booked' },
  { key: 'closed',     label: 'Closed',           pill: 'c-fill-dead' },
]

export const COD_TABS: Bucket[] = [
  // BALANCE DUE LEADS ITS SIDE. Eli: "rare occasions that collection was not
  // made in error, so COD with balance exists — not a lot, but very important
  // these surface as the most important bin." Rare-but-critical sorted by
  // frequency ends up at the bottom, which is where you find it late.
  { key: 'balance',  label: 'Balance due',  pill: 'c-fill-hot', hot: true },
  // COD's In progress (2026-08-19, with the death of Upcoming): a session
  // that hasn't ended lives here; the moment it ends (or a runner submits)
  // it becomes Balance due / Needs review / Paid.
  { key: 'progress', label: 'In progress',  pill: 'c-fill-uncon' },
  { key: 'review',   label: 'Needs review', pill: 'c-fill-warm' },
  { key: 'paid',     label: 'Paid',         pill: 'c-fill-booked' },
  // The sweep (2026-09-07): future sessions park here, same as billing.
  { key: 'notstarted', label: 'Not started', pill: 'c-fill-uncon' },
]

export function tabsFor(pipeline: Pipeline): Bucket[] {
  return pipeline === 'cod' ? COD_TABS : BILLING_TABS
}

const ALL_BUCKETS: Bucket[] = [
  ...BILLING_TABS, ...COD_TABS,
]

export function bucketLabel(key: BucketKey): string {
  return ALL_BUCKETS.find(b => b.key === key)?.label ?? key
}

/**
 * THE ASSEMBLY LINE, as a number. This is what the three lights on the row read
 * from, and it is the answer to "how does billing spot last night's unreviewed
 * work orders in the morning" — anything at step 0–1 is theirs.
 *
 *   0  the work order is still open. Nobody has checked it.
 *   1  REVIEWED — billing completed it. Waiting on the QuickBooks invoice.
 *   2  INVOICED — the PDF is attached. Billing: waiting on an owner.
 *                 COD: that is the end of the line.
 *   3  APPROVED — an owner signed it off. Ready to send (or waiting on a PO).
 *   4  SENT      — out with the client, aging.
 *   5  PAID
 *
 * The labels name the STATE, not the artifact. An earlier version labelled the
 * first light "WO", which described a document and said nothing about whether
 * anyone had looked at it.
 */
export type Step = 0 | 1 | 2 | 3 | 4 | 5

export const BILLING_LIGHTS: Array<{ label: string; at: Step }> = [
  { label: 'Reviewed', at: 1 }, { label: 'Invoiced', at: 2 }, { label: 'Approved', at: 3 },
]
/**
 * COD shows three too (Eli, 2026-09-01: "owner still has to approve paid and
 * reviewed COD sessions"). This restores his own Aug 11 words — COD is
 * "checked for accuracy, APPROVED, and then they are done" — which v1 had
 * collapsed into billing's review. Nothing to send, so the ladder ends here.
 */
export const COD_LIGHTS: Array<{ label: string; at: Step }> = [
  { label: 'Reviewed', at: 1 }, { label: 'Invoiced', at: 2 }, { label: 'Approved', at: 3 },
]

/** One payment line as search sees it. `amount` is what was taken, card fee included. */
export type PaymentHit = { type: string | null; amount: number; memo: string | null; lastFour: string | null }

export type InvoiceRow = {
  workOrderId: string
  bookingId: string | null
  invoiceNumber: string | null
  woNumber: string | null
  client: string
  artist: string | null
  sessionDate: string | null
  /**
   * First dated row (or session_date) is after today — the session hasn't
   * begun. Drives the "Not started" chip and the In-progress sort, now that
   * these rows live in the same tab as real work (2026-08-19).
   */
  notStarted: boolean
  isCod: boolean
  pipeline: Pipeline
  bucket: BucketKey
  /** Position on the assembly line. Drives the lights and the next action. */
  step: Step
  state: InvoiceState | null
  closedReason: ClosedReason | null
  /** The sentence explaining the close, for someone who was not there. */
  closedNote: string | null
  /** Owed on this invoice. 0 once settled. */
  balance: number
  total: number
  paid: number
  /** Days since the invoice was SENT. Null when it hasn't been. */
  ageDays: number | null
  /** The package was built and downloaded. NOT the same as sent — see below. */
  downloadedAt: string | null
  /**
   * A stored copy of the merged package EXACTLY as it was last downloaded.
   * True once anything has actually left — and it is what the package window
   * shows from then on, so you review the artifact rather than a re-render of
   * today's work order.
   */
  hasPackage: boolean
  /**
   * Built, downloaded, and still not marked sent after DOWNLOAD_STALE_DAYS.
   * The reminder that makes the two-step send safe: without it, a package can
   * sit finished in someone's Downloads folder and never reach the client.
   */
  staleDownload: boolean
  sentAt: string | null
  /**
   * When the invoice was marked paid. Needed because a BILLING invoice's money
   * never touches `payment_rows` — a label pays by cheque or ACH and billing
   * presses Mark paid; nobody types a payment row. So this stamp is the only
   * record that money arrived, and the only honest basis for "received this
   * month".
   */
  paidAt: string | null
  /**
   * The payments typed on the work order (v1.69.0), for SEARCH only: the hub
   * search matches a memo, a card's last four or an amount, and the row says
   * which payment hit. Totals never read this; they come from computeWoTotals.
   */
  payments: PaymentHit[]
  poNumber: string | null
  /** PO REQUESTED (Lori, 2026-11-12): a manual mark on an Awaiting PO row —
   *  "I sent this out to the label to get the PO" — who and when. No rule
   *  reads it; it is the office's own chase marker. Cleared when the PO lands. */
  poRequestedAt: string | null
  poRequestedBy: string | null
  /** Set on the WORK ORDER — this package can go out without a PO. */
  noPoNeeded: boolean
  /**
   * The client's AP submission procedure, when one is linked. Drives the `AP`
   * chip on the row — resolved HERE rather than per-row on click so the chip
   * can render conditionally without 20 lookups a page. Null for COD and for
   * any label nobody has linked yet.
   */
  apProfileId: string | null
  /** clients.ap_notes — the per-client addendum shown under the procedure. */
  apNotes: string | null
  /** work_orders.ap_ticks — the shared checklist state (who ticked what). */
  apTicks: Record<string, { by?: string | null; at?: string | null }>
  /**
   * Approved, but it cannot be sent: the client wants a PO number on it and
   * none has been recorded. DERIVED, never stored (it was a state in v1) —
   * typing the PO on the work order clears it with no second act.
   */
  awaitingPo: boolean
  hasInvoiceDoc: boolean
  approvedAt: string | null
  /**
   * The owner looked at the package and DID NOT approve (2026-09-01). Stamped
   * with a required note; cleared by "Send for approval" after the fix, or by
   * approving. While set, the row leaves the owner's queue and wears the hot
   * RETURNED chip — the admin's flag for another review.
   */
  rejectedAt: string | null
  rejectNote: string | null
  /** The total at the moment the invoice was attached. Null = never invoiced. */
  invoicedTotal: number | null
  /**
   * The work order has been edited since it was invoiced, so what PRSFlo says
   * is owed no longer matches what the client was billed. The single most
   * expensive thing to find out from the client rather than from the app.
   */
  invoiceDrift: boolean
  /**
   * Days (< today) on which a studio row is still 'in_progress' — the runner
   * never turned that night in (Eli, 2026-09-17: "our only way to know what
   * to collect"). Same rule as lib/unsubmitted, from the rows already loaded.
   */
  unsubmittedDays: string[]
  /** Who closed that studio out on the night(s) nobody submitted — the runner to ask. Null = nobody closed in the app. */
  unsubmittedBy: string | null
  /** The admin who pressed Complete WO. The green end of the trail. */
  completedBy: string | null
  /** Stamped by the ONE reopen path (WorkOrderPopup.handleComplete), cleared
   *  on the next Complete. Drives the hub's "Reopened" chip (2026-10-21). */
  reopenedAt: string | null
  reopenedBy: string | null
  /** Work order is completed. Carries the pre-2026-09-22 rows, which were
   *  completed before completed_by_name existed and so have no name to show. */
  woCompleted: boolean
  /**
   * "Aug 5–8" — the REAL span, from the work order's own dated rows.
   * `sessionDate` alone made a four-day session look like a one-nighter, which
   * is the single most misleading thing a billing row can say.
   */
  dateRange: string | null
  /** Rooms actually used, e.g. "B" or "B, A" — again from the rows. */
  rooms: string | null
  /** True when the session's last date has passed — drives the Open sort. */
  ended: boolean
  /**
   * The work has ARRIVED for the office: the session's last day has passed OR a
   * runner submitted a day (the 2026-08-18 rule — submission is a signal to the
   * office). Same value the bucket gate uses; carried on the row so the stage
   * badge can tell "In progress" (still running) from "Needs review" (waiting
   * on billing) without re-deriving it.
   */
  arrived: boolean
  /**
   * Who submitted the latest day and when (v1.33.3 — Eli: "Fernando just
   * needs something on the WO row that says this WO was submitted by…").
   * From the studio rows' submitted_by_name / submitted_at (v1.33.2).
   */
  submittedBy: string | null
  submittedAt: string | null
  /** Distinct booked days on the work order (studio rows with a date). */
  daysTotal: number
  /** Days with at least one studio row submitted or approved. */
  daysSubmitted: number
  /**
   * MULTI-DAY (Eli, 2026-09-17: "each day multi-day sessions need the WO
   * reviewed for that day, but I want some indication that it needs review
   * and is also still in progress"). True when nights are still to come —
   * fewer days submitted than booked and the last day hasn't passed.
   */
  stillRunning: boolean
  /**
   * A submitted day the office hasn't reviewed (locked) yet, or a past day
   * nobody submitted. THIS is what puts a running multi-day in Needs review;
   * once everything that's in is reviewed it drops back to In progress until
   * the next night lands. Before v1.33.3 any submission parked the whole WO
   * in Needs review for its entire run.
   */
  needsReview: boolean
  /**
   * The latest night the office has reviewed (every submitted row of that
   * day admin-locked), as YYYY-MM-DD. Null until the first night is locked.
   * The green "Reviewed thru Sep 22" line reads it (Eli, 2026-09-23).
   */
  reviewedThru: string | null
}

/**
 * THE STAGE BADGE (Eli, 2026-09-03) — the COD bin badge, brought to the billing
 * side, REPLACING the three lights ("if you have the badges on the left in one
 * place, it just indicates where it is. You no longer need those"). The ladder
 * is strictly linear, so one word carries the whole position: a row that reads
 * NEEDS APPROVAL is by definition already reviewed and invoiced.
 *
 * Derived from exactly what the lights and nextAction read — step, rejection,
 * PO gate, bucket — so the badge can never disagree with the button.
 * BILLING ROWS ONLY: COD keeps its bins untouched.
 */
export type StageKey =
  | 'progress' | 'progress_reviewed' | 'not_started' | 'review' | 'invoice' | 'approval' | 'po'
  | 'approved' | 'not_approved' | 'sent' | 'paid' | 'closed' | 'balance'

/**
 * The two IN PROGRESS keys are one section on the tab. `progress_reviewed`
 * exists only so the badge can be GREEN (Eli, 2026-09-23: "I don't want grey
 * for in-progress-all-reviewed") — it is not a different place in the queue,
 * so dividers and ranks group them.
 */
export function stageGroup(key: StageKey): StageKey {
  return key === 'progress_reviewed' ? 'progress' : key
}

export function billingStage(row: InvoiceRow): { key: StageKey; label: string } {
  if (row.bucket === 'closed') return { key: 'closed', label: 'Closed' }
  // THE COD SWEEP (Eli, 2026-09-07) — COD rows get the stage badge too. The
  // bin said which tab a row lives in; the stage says where it is on COD's
  // ladder (reviewed → invoiced → APPROVED, the true end of the line) — so a
  // paid session that still owes review no longer looks finished. Balance due
  // stays its own hot stage: collection was missed, nothing else matters.
  if (row.isCod) {
    if (row.bucket === 'notstarted') return { key: 'not_started', label: 'Not started' }
    if (row.bucket === 'balance') return { key: 'balance', label: 'Balance due' }
    if (row.rejectedAt && row.step === 2) return { key: 'not_approved', label: 'Not approved' }
    // APPROVED + NOTHING OWED = PAID (Eli, 2026-09-18: "COD approved and
    // finished without a balance turns to paid"). The Sep 7 ladder ended at
    // Approved so a paid session still owing approval couldn't look finished
    // — that stays: step 2 in the Paid bin still reads Needs approval. But
    // once the owner has approved AND the money is in, the row is done, and
    // the badge should agree with the bin it sits in.
    if (row.step >= 3 && row.bucket === 'paid') return { key: 'paid', label: 'Paid' }
    if (row.step >= 3) return { key: 'approved', label: 'Approved' }
    if (row.step === 2) return { key: 'approval', label: 'Needs approval' }
    if (row.step === 1) return { key: 'invoice', label: 'Needs invoice' }
    return row.arrived
      ? { key: 'review', label: 'Needs review' }
      : { key: 'progress', label: 'In progress' }
  }
  if (row.step >= 5 || row.bucket === 'paid') return { key: 'paid', label: 'Paid' }
  if (row.bucket === 'awaiting') return { key: 'sent', label: 'Sent' }
  // Parked in its own tab (2026-09-03) — but a search result or an
  // invoiced-early row still needs the badge to say why nothing is happening.
  if (row.bucket === 'notstarted' && row.step === 0) {
    return { key: 'not_started', label: 'Not started' }
  }
  // The owner bounced it — hot until the corrected invoice is dropped on it.
  if (row.rejectedAt && row.step === 2) return { key: 'not_approved', label: 'Not approved' }
  if (row.step === 3) {
    // READY TO SEND, not "Approved" (Eli, 2026-09-22). Every other label in
    // this column names the state or the next act — Needs review, Needs
    // invoice, Needs approval, Awaiting PO, Sent, Paid. "Approved" was the odd
    // one out: it reported an act already finished and left the reader to work
    // out that the invoice was now sitting there waiting to go. The lights
    // above still read Reviewed · Invoiced · Approved, which is the record of
    // what HAPPENED; the badge says what the row NEEDS.
    //
    // COD keeps "Approved" (see the branch above). Its ladder ends at the
    // owner's sign-off — there is nothing to send — so the same words there
    // would promise an act that does not exist.
    //
    // The KEY stays 'approved' on purpose: STAGE_STYLE, QUEUE_RANK and the
    // stage dividers are all keyed on it, so only the words move.
    return row.awaitingPo
      ? { key: 'po', label: 'Awaiting PO' }
      : { key: 'approved', label: 'Ready to send' }
  }
  if (row.step === 2) return { key: 'approval', label: 'Needs approval' }
  if (row.step === 1) return { key: 'invoice', label: 'Needs invoice' }
  // Step 0: either the session is still running (nothing to do — COD's exact
  // "In progress" meaning) or it has arrived and is waiting on billing's eyes.
  if (row.arrived) return { key: 'review', label: 'Needs review' }
  // GREEN IN PROGRESS (Eli, 2026-09-23): a running multi-day whose submitted
  // nights are all reviewed. Same word, same place in the queue — the colour
  // is the point: amber = last night is in and you haven't looked; green =
  // you have, nothing more today; grey = nothing has come in yet.
  if (row.stillRunning && row.daysTotal > 1 && row.daysSubmitted > 0) {
    return { key: 'progress_reviewed', label: 'In progress' }
  }
  return { key: 'progress', label: 'In progress' }
}

/**
 * The four figures across the top. Each is a bucket you can click, so a number
 * is never a dead end — the numbers ARE the filters.
 */
export type SummaryStat = {
  value: string
  label: string
  alert?: boolean
  /** Clicking jumps here. Null when the figure has no single home. */
  goto: BucketKey | null
}

/** Aging threshold. 31+ days past SENT is the figure Eli's AR review uses. */
export const PAST_DUE_DAYS = 31

/**
 * 15 everywhere (Eli, 2026-09-03: "I think it should be 15"), unifying the old
 * 10/20 split — with future sessions parked in Not started, In progress no
 * longer needs the bigger page, and one number beats two.
 */
export const PAGE_SIZE = 15
export const PROGRESS_PAGE_SIZE = 15
/** COD pages at 15 (Eli, 2026-09-16) — the list is shorter and hotter. */
export const COD_PAGE_SIZE = 15
export function pageSizeFor(bucket: BucketKey, pipeline: 'billing' | 'cod' = 'billing'): number {
  if (pipeline === 'cod') return COD_PAGE_SIZE
  return bucket === 'progress' ? PROGRESS_PAGE_SIZE : PAGE_SIZE
}

/** Downloaded but still not sent after this long — the row goes hot. */
export const DOWNLOAD_STALE_DAYS = 2

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const INVOICES_BUCKET = 'invoices'
const SIGNED_URL_TTL = 60 * 60 // 1 hour

// ─── Loading ─────────────────────────────────────────────────────────────────

function daysSince(iso: string | null): number | null {
  if (!iso) return null
  const then = new Date(iso).getTime()
  if (isNaN(then)) return null
  return Math.max(0, Math.floor((Date.now() - then) / 86400000))
}

/** Whole days from one stamp to another — how long a paid invoice took. */
function daysBetween(fromIso: string | null, toIso: string | null): number | null {
  if (!fromIso || !toIso) return null
  const a = new Date(fromIso).getTime(), b = new Date(toIso).getTime()
  if (isNaN(a) || isNaN(b)) return null
  return Math.max(0, Math.floor((b - a) / 86400000))
}

/**
 * How far along the assembly line a work order is.
 *
 * Derived from the stored state plus whether the invoice document is actually
 * attached — because the document IS the evidence for step 2, and a state that
 * says "invoiced" with no file would be a lie the lights then repeated.
 */
export function deriveStep(
  state: InvoiceState | null,
  isCod: boolean,
  hasDoc: boolean,
  woStatus: string,
): Step {
  if (isCod) {
    // COD's ladder: reviewed → invoiced → APPROVED (the owner's sign-off,
    // 2026-09-01 — a stored human act, like every approval; the trigger
    // enforces owners-only here too). Whether the money arrived is still
    // answered by the payments, never by a stamp — approval asserts the
    // numbers are right, not that cash was collected.
    if (state === 'approved' && hasDoc) return 3
    if (hasDoc) return 2
    return woStatus === 'completed' || state !== null ? 1 : 0
  }
  if (state === 'paid') return 5
  if (state === 'sent') return 4
  if (state === 'approved' || state === 'awaiting_po') return 3
  if (state === 'needs_approval' || hasDoc) return 2
  if (state === 'needs_invoice' || woStatus === 'completed') return 1
  return 0
}

/**
 * Which bucket a work order belongs in — v2: two pipelines, four/three tabs.
 *
 * `closed` wins over everything: written-off and voided invoices leave every
 * pipeline entirely (see activeRows) and land in ONE archive regardless of
 * payment type. A voided COD invoice under a COD-only Closed tab would be an
 * archive nobody would ever think to open.
 *
 * NO MORE `upcoming` (Eli, 2026-08-19). Not-yet-started sessions are just
 * `progress` rows now, sorted below the started work. On the COD side a
 * session that hasn't ENDED (or been runner-submitted — `ended` here already
 * includes that, see fetchInvoices) is `progress` too: Balance due means
 * collection was MISSED, which cannot be true of a session still running.
 */
export function deriveBucket(args: {
  state: InvoiceState | null
  isCod: boolean
  step: Step
  balance: number
  grand: number
  ended: boolean
  /** Billing only: first day in the future → parked in Not started. */
  notStarted?: boolean
  /** Billing only: approved and no PO on the work order → parked in Awaiting PO. */
  awaitingPo?: boolean
  /** The owner pressed Don't approve and nobody has re-queued it yet. */
  rejected?: boolean
}): BucketKey {
  const { state, isCod, step, balance, grand, ended, notStarted, awaitingPo, rejected } = args
  if (state === 'closed') return 'closed'

  if (isCod) {
    // THE COD SWEEP (2026-09-07): COD gets the Not-started split too — a
    // session whose first day hasn't come is parked, exactly like billing's.
    if (notStarted) return 'notstarted'
    // Still running (and no runner submission yet) → In progress. This gate
    // comes FIRST: an unfinished session with an outstanding balance is not a
    // missed collection, it's a session that isn't over.
    if (!ended) return 'progress'
    // BALANCE DUE beats everything else on the COD side, at any step. Money
    // that was supposed to be collected at the top of the session and wasn't is
    // the only way COD goes wrong, and it must never be reachable only by
    // paging past settled sessions.
    //
    // A work order with nothing on it (grand <= 0) is NOT a balance — there is
    // nothing owed because nothing has been entered. It needs reviewing.
    if (grand > 0 && balance > 0) return 'balance'
    // AN INVOICE IS AN INVOICE (Eli, 2026-11-06): once a COD work order has
    // its invoice on it (step 2) it goes to Paid, whatever the total — and
    // Paid is where the approval bin looks. The old `grand > 0` gate sent a
    // $0 COD with an invoice to Needs review, where its badge read Needs
    // approval but nothing could approve it: not the strip, not the package
    // window (both read nextAction, which only hands out Approve from Paid).
    // "Every COD, even a zero balance COD, needs to be reviewed — the owners
    // getting eyes on it that it's correct and we don't need to charge more."
    // A $0 work order with NO invoice still needs reviewing (grand <= 0 is
    // not a balance, it is nothing entered), so that branch is unchanged.
    //
    // NOT APPROVED COMES BACK TO NEEDS REVIEW (Eli, 2026-11-17: a sent-back
    // COD invoice "was kept under the paid tab instead of populating"). The
    // owner bounced it, so it is billing's work again — and the COD hub opens
    // on Balance due + Needs review, not Paid. Left in Paid, a bounce was
    // invisible until someone thought to look there. Dropping the corrected
    // invoice clears the rejection and the row returns to Paid for approval.
    if (step === 2 && rejected) return 'review'
    return step >= 2 ? 'paid' : 'review'
  }

  if (step >= 5) return 'paid'
  if (step === 4) return 'awaiting'
  // A session whose first day hasn't come is parked (Eli, 2026-09-03) — it is
  // not being assembled, it just exists. Steps 0–3 with a started session are
  // one package being assembled; the rung shows on the stage badge.
  if (notStarted) return 'notstarted'
  // Approved and waiting on the client's PO: the package is done, the next
  // act is theirs. Parked so it cannot bury a Needs-review row (2026-09-14).
  // Step 2 with no PO is NOT parked — approval is still our act.
  if (step === 3 && awaitingPo) return 'po'
  return 'progress'
}

/**
 * `.in(column, ids)` WRITES EVERY ID INTO THE REQUEST ADDRESS (2026-12-29).
 * A work-order id is 36 characters, so the hub's "all line items for every
 * work order" reads grew with the business until, past about 430 work orders,
 * the address was longer than the server accepts and the read failed outright.
 * The nightly readable backup hit it first ("fetchInvoices returned nothing
 * but work_orders has 511 rows"); the billing hub runs the same code.
 * Ask in batches instead. 100 ids is ~4 KB of address, and it also keeps each
 * answer well under the server's 1,000-row cap, which would otherwise cut a
 * long list short WITHOUT an error. First error wins; the caller checks it.
 */
const IN_BATCH = 100
async function inBatches<T>(
  ids: string[],
  run: (part: string[]) => PromiseLike<{ data: T[] | null; error: { message?: string; details?: string; code?: string } | null }>,
): Promise<{ data: T[]; error: { message?: string; details?: string; code?: string } | null }> {
  const parts: string[][] = []
  for (let i = 0; i < ids.length; i += IN_BATCH) parts.push(ids.slice(i, i + IN_BATCH))
  const results = await Promise.all(parts.map(p => run(p)))
  const failed = results.find(r => r.error)
  if (failed) return { data: [], error: failed.error }
  return { data: results.flatMap(r => r.data ?? []), error: null }
}

/**
 * Every invoice, with its bucket resolved.
 *
 * Loads in bulk — one query per line-item table rather than per work order —
 * because this runs on every page load and the tab counts need the whole set,
 * not just the visible page.
 */
export async function fetchInvoices(): Promise<InvoiceRow[]> {
  const { data: wos, error } = await supabase
    .from('work_orders')
    // ONE unbroken string literal. supabase-js infers the row type by parsing
    // this at compile time, and a `+`-concatenated string is not a literal to
    // TypeScript — every column then types as an error object. Do not "tidy"
    // this onto several lines with concatenation.
    .select('id, booking_id, client_id, invoice_number, wo_number, client, label, artist, session_date, session_status, payment_status, po_number, po_requested_at, po_requested_by, no_po_needed, status, invoice_state, invoice_closed_reason, invoice_sent_at, invoice_paid_at, invoice_approved_at, invoice_doc_path, invoice_total, invoice_downloaded_at, invoice_package_path, invoice_rejected_at, invoice_reject_note, ap_ticks, discount_kind, discount_value, discount_label, food_fee_pct, invoice_closed_note, completed_by_name, reopened_at, reopened_by_name')
    .order('session_date', { ascending: false })
    // Secondary order = id: without it Postgres returns equal-date rows in
    // ARBITRARY order that can differ per refetch (the page-2 churn bug —
    // sortBucket/sortByColumn carry the same tiebreaker client-side).
    .order('id', { ascending: true })
  if (!dbResult('Loading invoices', error)) return []
  if (!wos || wos.length === 0) return []

  // Everything billing touches, INCLUDING work orders still open — the "To
  // review" tab is their morning queue, and the whole point of the hub is that
  // the job happens on one screen.
  //
  // BLOCKS ARE EXCLUDED (Eli, 2026-08-11). Tour, Tech and Open Hours are
  // calendar events, not sessions: nothing is charged, so nothing is ever
  // invoiced. An earlier comment here claimed they "never get a work order in
  // the first place" — wrong. bookingShouldHaveWorkOrder stops them being
  // CREATED, but flipping a session to a block leaves its WO row behind
  // (dormant, by design — see handleBlockSave), and pre-gate rows exist too.
  // So they must be filtered on read.
  //
  // Filtered through the SAME gate the WO creator uses rather than a second
  // status list, so the two can never drift apart.
  //
  // BUT ONLY BEFORE THE PIPELINE (ruling 2026-08-11). That gate also excludes
  // CANCELLED, and blanket-applying it would mean cancelling a session made an
  // already-sent invoice VANISH from AR while the client still owed the money.
  // Once a work order has an invoice_state it stays visible whatever happens to
  // the booking, so it can be voided properly through the Closed bucket, with a
  // reason on the record. Tentative is the same story in reverse: invisible
  // until it matters, never disappearing once it does.
  const relevant = wos.filter(w =>
    w.invoice_state !== null
    || bookingShouldHaveWorkOrder({ status: (w.session_status ?? '') as any }),
  )
  if (relevant.length === 0) return []

  const ids = relevant.map(w => w.id)
  // NO `fallbackEngRate` HERE, DELIBERATELY (2026-08-13). `bookings.engineer_rate`
  // is VESTIGIAL: the booking form is deleted, `buildBookingProjection` does not
  // write the column, and staffing lives ONLY in the Studio Time table
  // (CLAUDE.md). The only thing still writing it is the calendar's legacy create
  // path, from the old form-data shape.
  //
  // A fallback was briefly added here on the theory that the hub was under-
  // counting engineering versus the work order screen. It was the wrong fix in
  // the wrong direction — reading a dead column would let a stale pre-rebuild
  // rate ADD engineering cost to an invoice that correctly had none. The rows
  // are the truth; if a row has no eng_rate, there is no engineer charge.
  const [st, rent, pay, exp] = await Promise.all([
    // All four in batches of ids — see inBatches above. Same columns as before.
    inBatches(ids, part => supabase
      .from('studio_time_rows')
      .select('work_order_id, date, charge, ot_charge, from_time, to_time, eng_from_time, eng_to_time, eng_hours, eng_rate, status, studio, admin_locked, submitted_by_name, submitted_at, day_status')
      .in('work_order_id', part)),
    inBatches(ids, part => supabase.from('rental_rows').select('work_order_id, charge').in('work_order_id', part)),
    // fee_amount IS REQUIRED (WO-1121, 2026-09-10). Without it computeWoTotals
    // sums cardFees to 0, so the hub's grand total came out short by every card
    // surcharge on the work order and the balance under-reported: WO-1121 read
    // $136.80 here against $180.00 on the work order — exactly the $43.20 fee.
    // An under-stated balance is money quietly dropped from AR.
    inBatches(ids, part => supabase.from('payment_rows').select('work_order_id, amount, fee_amount, payment_type, memo, last_four').in('work_order_id', part)),
    // Food joins the total (2026-09-28) — without this the hub bills short.
    inBatches(ids, part => supabase.from('wo_expenses').select('work_order_id, amount').in('work_order_id', part)),
  ])
  // Food is checked too now (2026-12-29): a failed expense read used to pass
  // silently and bill every invoice short by its food.
  if (!dbResult('Loading invoice line items', st.error || rent.error || pay.error || exp.error)) return []

  // AP procedure per client — one query for the whole page, not one per row.
  // Silent: a missing AP link costs a chip, never the invoice list, and this
  // list is the billing team's morning queue.
  const clientIds = Array.from(new Set(relevant.map(w => w.client_id).filter(Boolean))) as string[]
  const apByClient = new Map<string, { profileId: string | null; notes: string | null }>()
  if (clientIds.length > 0) {
    const { data: cl, error: clErr } = await inBatches(clientIds, part => supabase
      .from('clients').select('id, ap_profile_id, ap_notes').in('id', part))
    dbResult('Loading AP procedures', clErr, { silent: true })
    for (const c of cl ?? []) {
      apByClient.set(c.id, { profileId: c.ap_profile_id ?? null, notes: c.ap_notes ?? null })
    }
  }

  const group = <T extends { work_order_id: string }>(rows: T[] | null) => {
    const m = new Map<string, T[]>()
    for (const r of rows ?? []) {
      const arr = m.get(r.work_order_id)
      if (arr) arr.push(r)
      else m.set(r.work_order_id, [r])
    }
    return m
  }
  const stBy = group(st.data as any[])
  const rentBy = group(rent.data as any[])
  const payBy = group(pay.data as any[])
  const expBy = group(exp.data as any[])

  const today = getLocalToday()

  const built: InvoiceRow[] = relevant.map(w => {
    const stRows = stBy.get(w.id) ?? []
    const totals = computeWoTotals({
      studioRows: stRows,
      rentalRows: rentBy.get(w.id) ?? [],
      paymentRows: payBy.get(w.id) ?? [],
      expenseRows: expBy.get(w.id) ?? [],
      foodFeePct: (w as any).food_fee_pct,
      // WITHOUT THIS the hub bills the undiscounted amount: a 50% kill fee
      // would show the client owing the full session in AR, on the ladder and
      // on the invoice total. Every computeWoTotals caller has to pass it.
      discount: { kind: (w as any).discount_kind ?? null, value: (w as any).discount_value ?? null },
    })

    // THE SESSION'S LAST DAY comes from the work order's own dated rows, not
    // from the booking. The rows are what actually happened: a session that
    // ended early has its unused row deleted, one that ran long has a row
    // added, and either way this follows without anyone updating a second
    // field. Undated rows are ignored rather than treated as today.
    const dates = stRows.map((r: any) => r.date).filter(Boolean).sort()
    const lastDate: string | null = dates.length ? dates[dates.length - 1] : null
    const ended = lastDate !== null && lastDate < today

    // A RUNNER SUBMISSION ENDS "UPCOMING" (Eli, 2026-08-18, launch testing).
    // Upcoming used to be purely calendar + office acts: an untouched WO whose
    // last day hadn't PASSED was "not work yet" — which filed a session the
    // runner had already submitted TODAY under Upcoming, invisible to review
    // until midnight. Submitted is a signal to the office (the standing rule);
    // any submitted/approved day makes this work NOW. `ended` on the row stays
    // honest (it drives sorting); only the bucket gate treats submission as
    // arrival.
    // Per-day facts for the multi-day rule (v1.33.3). Studio rows only —
    // staff sub-rows follow their day.
    const studioDated = stRows.filter((r: any) => (r.studio ?? '').trim() && r.date)
    const byDay = new Map<string, any[]>()
    for (const r of studioDated) (byDay.get(r.date) ?? byDay.set(r.date, []).get(r.date)!).push(r)
    const daysTotal = byDay.size
    let daysSubmitted = 0
    let unreviewedSubmitted = false
    let reviewedThru: string | null = null
    for (const [day, rows] of byDay.entries()) {
      const sub = rows.some(r => r.status === 'submitted' || r.status === 'approved')
      // OFFICE REVIEW SETTLES A DAY (Eli, 2026-10-13: "a runner submittal and
      // office submittal is the same thing"). A day the office marked Reviewed
      // (admin_locked) counts as settled even with no runner submission — the
      // cases a runner will never submit: a no-show on the final day (WO-1326,
      // invoiced same-day, hid its Invoiced badge until midnight) and a session
      // billing closes out before the runner gets to it. The unsubmitted-days
      // alarm (unsubmittedDaysOf) deliberately does NOT learn this rule — the
      // office closing a day is not the runner having turned it in.
      const settled = sub || rows.some(r => r.admin_locked)
      if (settled) daysSubmitted++
      if (sub && rows.some(r => (r.status === 'submitted' || r.status === 'approved') && !r.admin_locked)) unreviewedSubmitted = true
      // A reviewed night: every submitted row locked — or office-reviewed with
      // no submission at all (no-show / early close-out).
      else if (settled && (!reviewedThru || day > reviewedThru)) reviewedThru = day
    }
    const unsubmittedDays = unsubmittedDaysOf(stRows, today)
    const stillRunning = !ended && daysSubmitted < daysTotal
    const needsReview = unreviewedSubmitted || unsubmittedDays.length > 0
    const latestSub = studioDated
      .filter((r: any) => r.submitted_at)
      .sort((a: any, b: any) => String(b.submitted_at).localeCompare(String(a.submitted_at)))[0]
    // ARRIVED, refined (v1.33.3): a submission still ends In progress — but
    // only while there is something for the office to look at. A running
    // multi-day whose submitted nights are all reviewed is back In progress.
    const arrived = ended || needsReview || (daysTotal > 0 && daysSubmitted >= daysTotal)

    // METADATA ON THE LINE (Eli, 2026-08-11). Free: these rows are already
    // loaded for the totals, so no extra query. Derived from the ROWS, not the
    // booking, for the same reason `ended` is — the rows are what actually
    // happened once a session ran long or finished early.
    const fmt = (d: string) => {
      const [y, m, day] = d.split('-').map(Number)
      if (!y || !m || !day) return d
      return `${MONTHS[m - 1]} ${day}`
    }
    const firstDate: string | null = dates.length ? dates[0] : null
    const dateRange = firstDate
      ? (firstDate === lastDate ? fmt(firstDate) : `${fmt(firstDate)}–${fmt(lastDate!)}`)
      : (w.session_date ? fmt(w.session_date) : null)
    const roomList = Array.from(new Set(
      stRows.map((r: any) => (r.studio || '').trim()).filter(Boolean),
    ))
    const rooms = roomList.length ? roomList.join(', ') : null

    // DRIFT: the work order has been edited since the invoice was raised, so
    // what PRSFlo says is owed no longer matches what the client was billed.
    // Rounded to the cent before comparing — floating-point noise is not drift.
    const invoicedTotal = w.invoice_total != null ? Number(w.invoice_total) : null
    const invoiceDrift = invoicedTotal !== null
      && Math.round(totals.grand * 100) !== Math.round(invoicedTotal * 100)
    const isCod = (w.payment_status ?? '').toUpperCase() === 'COD'
    const state = (w.invoice_state ?? null) as InvoiceState | null
    const hasDoc = !!w.invoice_doc_path
    let step = deriveStep(state, isCod, hasDoc, w.status ?? '')

    // EDITING AN APPROVED PACKAGE VOIDS THE APPROVAL (ruling 2026-08-11).
    // An owner approved $1,680 — not "this work order". Change the numbers and
    // the thing they signed off no longer exists, so it goes back to Needs
    // approval on its own.
    //
    // DERIVED, not written: nothing has to notice the edit and issue an update,
    // so it cannot be missed by a save path that forgot to call it.
    //
    // NOT applied once SENT. That invoice is already with the client, and
    // silently un-approving it would rewrite history rather than describe it —
    // the drift flag says what happened, and Pull it back is the deliberate act
    // that restarts the cycle.
    if (invoiceDrift && step === 3) step = 2
    // THE CLIENT EXTENDED (Eli, 2026-09-28: "we added new days but it's
    // still in approval"). An invoice raised for a session that then grew
    // is for a session that no longer exists: new day cards are waiting on
    // runners, and there is nothing for the owner to approve yet. So an
    // invoiced-but-unsent work order that is STILL RUNNING goes back to In
    // progress on its own — same shape as drift, derived, never written.
    // The attached package stays on file; once the new nights are in and
    // reviewed the row returns to step 2 and drift says the package is
    // stale until a corrected one is dropped. Not applied once SENT (step 4+)
    // — that invoice is with the client; Pull it back is the deliberate act.
    if (stillRunning && (step === 2 || step === 3)) step = 1
    // A REOPENED WORK ORDER IS IN PROGRESS (Eli, 2026-10-21: "a reopened WO
    // should be in progress"). Needs approval and Approved mean "the office is
    // done and the owner is looking"; a work order someone pressed Reopen on
    // is not done, so it drops to In progress until Complete is pressed
    // again. Derived, never written, like drift and "the client extended";
    // not applied once SENT (that invoice is with the client; Pull it back is
    // the deliberate act). The v1.45.1 Reopened chip rides along.
    //
    // SCOPED TO THE REOPENED STAMP — v1.45.4, same afternoon. v1.45.2 keyed
    // this on `status !== 'completed'` alone, on the belief that attaching an
    // invoice before Complete was a rare path. It is Lori's NORMAL path: a
    // very large number of invoiced, sent and COD-paid work orders carry
    // status 'open', and the rule yanked every one of them to In progress /
    // "Needs invoice" the moment it deployed (Eli: "a million WOs"). Nothing
    // was written — it is a derivation — and keying on reopened_at (written
    // only by the one Reopen path, cleared by Complete) says exactly what the
    // ruling meant. Do not widen this to bare status again.
    //
    // REOPENED = IN PROGRESS, FULL STOP (Eli, 2026-11-12, WO-1510 — Lori: "I
    // reopened this WO but it still says needs invoice even though it's not
    // ready yet"). The Oct 21 rule above dropped a reopened row to step 1,
    // whose badge reads "Needs invoice" — the wrong word: the session is not
    // over; finish it, re-complete, then re-issue. A reopened, not-completed
    // row now reads step 0 (Needs review / In progress) whatever its state,
    // as long as it has not been SENT. The Reopened chip rides along; since
    // today a reopen also detaches the invoice (WorkOrderPopup.detachOnReopen),
    // so re-completing lands at Needs invoice the ordinary way.
    if (w.reopened_at && (w.status ?? '') !== 'completed' && step >= 1 && step <= 3) step = 0
    const poNumber = (w.po_number ?? '').trim() || null
    const noPoNeeded = !!(w as any).no_po_needed
    const poRequestedAt = ((w as any).po_requested_at as string | null) ?? null
    const poRequestedBy = ((w as any).po_requested_by as string | null) ?? null
    const notStarted = ((firstDate ?? w.session_date) ?? '') > today

    return {
      workOrderId: w.id,
      bookingId: w.booking_id ?? null,
      invoiceNumber: w.invoice_number ?? null,
      woNumber: (w as any).wo_number ?? null,
      client: (w as any).label || w.client || 'Unknown',
      artist: w.artist ?? null,
      sessionDate: w.session_date ?? null,
      notStarted,
      isCod,
      pipeline: (isCod ? 'cod' : 'billing') as Pipeline,
      bucket: deriveBucket({
        state, isCod, step, balance: totals.balance, grand: totals.grand,
        ended: arrived,
        notStarted,
        awaitingPo: !isCod && step >= 2 && !poNumber && !noPoNeeded,
        rejected: !!(w as any).invoice_rejected_at,
      }),
      step,
      state,
      closedReason: (w.invoice_closed_reason ?? null) as ClosedReason | null,
      closedNote: (w as any).invoice_closed_note ?? null,
      balance: totals.balance,
      total: totals.grand,
      paid: totals.paid,
      payments: (payBy.get(w.id) ?? []).map((p: any) => ({
        type: p.payment_type ?? null,
        amount: Number(p.amount) || 0,
        memo: (p.memo ?? '').trim() || null,
        lastFour: (p.last_four ?? '').trim() || null,
      })),
      // A PAID INVOICE STOPS AGING (2026-10-08). Age is "days since sent",
      // and it kept counting after Mark paid — a row paid in 12 days read
      // 40d a month later. Once paid, Age is frozen at how long it took.
      ageDays: state === 'paid' && w.invoice_paid_at
        ? daysBetween(w.invoice_sent_at ?? null, w.invoice_paid_at) ?? daysSince(w.invoice_sent_at ?? null)
        : daysSince(w.invoice_sent_at ?? null),
      downloadedAt: w.invoice_downloaded_at ?? null,
      hasPackage: !!(w as any).invoice_package_path,
      // BILLING ONLY (2026-10-06). The flag means "you built it and never
      // pressed Mark sent" — and COD has no Mark sent. An approved COD row
      // that had been downloaded once wore "Built, not sent" for ever and held
      // the In progress count red with nothing anyone could press to clear it.
      staleDownload:
        !isCod && step === 3 && !!w.invoice_downloaded_at
        && (daysSince(w.invoice_downloaded_at) ?? 0) >= DOWNLOAD_STALE_DAYS,
      sentAt: w.invoice_sent_at ?? null,
      paidAt: w.invoice_paid_at ?? null,
      poNumber,
      noPoNeeded,
      apProfileId: apByClient.get((w as any).client_id ?? '')?.profileId ?? null,
      apNotes: apByClient.get((w as any).client_id ?? '')?.notes ?? null,
      apTicks: ((w as any).ap_ticks ?? {}) as InvoiceRow['apTicks'],
      // AWAITING PO, entirely from the work order (ruling 2026-08-11). Only
      // billing, only once approved — before that the PO is not what is holding
      // anything up, and flagging it early would make it noise on every row.
      // PO IS A PRECONDITION OF APPROVAL, not of sending (ruling 2026-08-11).
      // Eli: "I want no-PO added to block approval so we get in the habit of
      // noting PO or none needed on the WO." Right — approval is the moment
      // someone asserts the package is complete, so the chip is visible from
      // step 2 — an owner should SEE the gap while approving.
      //
      // But it only DISABLES from step 3 (2026-08-31). The Aug 11 version
      // blocked approval itself, on the reasoning that a package which cannot
      // legally be sent is not complete. True of the package; not true of the
      // approval, which is an internal statement about the numbers. The hub
      // decides what the flag disables — see `blocked` in app/(main)/billing.
      awaitingPo: !isCod && step >= 2 && !poNumber && !noPoNeeded,
      hasInvoiceDoc: hasDoc,
      approvedAt: w.invoice_approved_at ?? null,
      poRequestedAt, poRequestedBy,
      rejectedAt: (w as any).invoice_rejected_at ?? null,
      rejectNote: (w as any).invoice_reject_note ?? null,
      invoicedTotal,
      unsubmittedDays,
      unsubmittedBy: null as string | null,
      completedBy: (w as any).completed_by_name ?? null,
      reopenedAt: (w as any).reopened_at ?? null,
      reopenedBy: (w as any).reopened_by_name ?? null,
      woCompleted: w.status === 'completed',
      invoiceDrift,
      dateRange,
      rooms,
      ended,
      arrived,
      submittedBy: latestSub?.submitted_by_name ?? null,
      submittedAt: latestSub?.submitted_at ?? null,
      daysTotal,
      daysSubmitted,
      stillRunning,
      needsReview,
      reviewedThru,
    }
  })

  // ─── Who was on that night ────────────────────────────────────────────────
  // Eli, 2026-09-22: "it shows 'runner never submitted' — I want that to show
  // the runner name… this way we have the trail."
  //
  // There is no submitter to name (that is the whole point), so the name comes
  // from the OTHER thing the runner did that night: the closing checklist.
  // daily_ops_submissions is keyed studio-slug + calendar date, so we need the
  // work order's VENUE, which only the booking card carries — one extra read,
  // and only when something is actually unsubmitted.
  const needWho = built.filter(r => r.unsubmittedDays.length > 0)
  if (needWho.length > 0) {
    const woIds = needWho.map(r => r.workOrderId)
    const dates = Array.from(new Set(needWho.flatMap(r => r.unsubmittedDays)))
    const [bk, ops] = await Promise.all([
      supabase.from('bookings').select('work_order_id, location').in('work_order_id', woIds),
      supabase.from('daily_ops_submissions').select('studio, date, category, staff_name').in('date', dates).in('category', ['closing_checklist', 'closing']),
    ])
    const slugByWo = new Map<string, string>()
    for (const b of bk.data ?? []) {
      if (!b.work_order_id) continue
      const slug = studioSlugOf(b.location)
      if (slug && !slugByWo.has(b.work_order_id)) slugByWo.set(b.work_order_id, slug)
    }
    const closer = new Map<string, string>()
    for (const o of ops.data ?? []) if (o.staff_name) closer.set(`${o.studio}|${o.date}`, o.staff_name)
    for (const r of needWho) {
      const slug = slugByWo.get(r.workOrderId)
      if (!slug) continue
      // Most recent unsubmitted night wins — that is the one still owed.
      for (const d of [...r.unsubmittedDays].reverse()) {
        const who = closer.get(`${slug}|${d}`)
        if (who) { r.unsubmittedBy = who; break }
      }
    }
  }

  return built
}

// ─── Filtering, search, pagination ───────────────────────────────────────────

/**
 * Everything still in play.
 *
 * Closed invoices are excluded from the summary figures, from aging and from
 * the "All" view. Leaving them in would mean written-off debt kept counting as
 * outstanding forever — which is exactly what "move them out of the normal
 * pipelines" was asking for. They stay fully searchable.
 */
export function activeRows(rows: InvoiceRow[]): InvoiceRow[] {
  return rows.filter(r => r.bucket !== 'closed')
}

/**
 * Search spans EVERY bucket, including closed, and deliberately ignores the
 * open tab (RULING 2026-08-11).
 *
 * Searching within the current bucket would mean guessing the right folder
 * before you can find anything — the exact Dropbox problem this page removes.
 * You look for a client, not for a client-in-a-folder.
 */
export function searchRows(rows: InvoiceRow[], query: string): InvoiceRow[] {
  const q = query.trim().toLowerCase()
  if (!q) return rows
  const amt = amountQuery(q)
  return rows.filter(r =>
    [
      r.client, r.artist ?? '', r.invoiceNumber ?? '', r.woNumber ?? '',
      r.sessionDate ?? '', bucketLabel(r.bucket), r.poNumber ?? '',
    ].join(' ').toLowerCase().includes(q)
    || !!paymentHit(r, query)
    // The invoice's own total, so "1250" finds the $1,250 invoice as well as
    // the $1,250 payment. No label for this one: the Amount column shows it.
    || (amt !== null && amountIs(r.total, amt)),
  )
}

// ── Search by payment (v1.69.0) ─────────────────────────────────────────────
// Lori's note, Dec 30: "it could be helpful to search by Zelle number/card
// memo digits all from the payment memos or money amounts on app like in QB."
// The memo and last-four boxes were already on every payment line; the hub
// search just never read them.
//
// A typed AMOUNT: "$1,250", "1250" and "1250.00" are the same search. With no
// cents typed it matches the whole dollars (1250 finds 1250.00 and 1250.50),
// because the person is usually reading a bank line and typing the dollars;
// with cents typed it must match to the cent.

type AmountQuery = { dollars: number; cents: number | null }

function amountQuery(q: string): AmountQuery | null {
  const t = q.replace(/[$,\s]/g, '')
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(t)
  if (!m) return null
  return { dollars: Number(m[1]), cents: m[2] === undefined ? null : Number(m[2].padEnd(2, '0')) }
}

function amountIs(value: number, a: AmountQuery): boolean {
  if (!(value > 0)) return false
  const c = Math.round(value * 100)
  return a.cents === null ? Math.floor(c / 100) === a.dollars : c === a.dollars * 100 + a.cents
}

/** The first payment on this row that the search text matches, or null. */
export function paymentHit(row: InvoiceRow, query: string): PaymentHit | null {
  const q = query.trim().toLowerCase()
  if (!q) return null
  const amt = amountQuery(q)
  for (const p of row.payments) {
    if (p.memo && p.memo.toLowerCase().includes(q)) return p
    if (p.lastFour && p.lastFour.toLowerCase().includes(q)) return p
    if (amt !== null && amountIs(p.amount, amt)) return p
  }
  return null
}

/** "Zelle $1,250.00 · memo 8842 · card 4417" — why a searched row is on the list. */
export function paymentHitLabel(row: InvoiceRow, query: string): string | null {
  const p = paymentHit(row, query)
  if (!p) return null
  const money = `$${p.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const memo = p.memo ? (p.memo.length > 40 ? `${p.memo.slice(0, 40)}…` : p.memo) : null
  return [`${p.type || 'Payment'} ${money}`, memo ? `memo ${memo}` : null, p.lastFour ? `card ${p.lastFour}` : null].filter(Boolean).join(' · ')
}

/**
 * The rows in one tab of one pipeline, sorted as a queue.
 *
 * The pipeline filter is what lets `paid` be a tab on both sides without the
 * two lists bleeding into each other. `closed` is the exception — one archive
 * for both, so it ignores the pipeline.
 */
export function rowsInBucket(
  rows: InvoiceRow[], bucket: BucketKey, pipeline: Pipeline,
): InvoiceRow[] {
  const inBucket = rows.filter(r =>
    r.bucket === bucket && (bucket === 'closed' || r.pipeline === pipeline),
  )
  return sortBucket(inBucket, bucket)
}

/**
 * Ordered so each tab reads as a queue rather than a list.
 *
 *   In progress → STARTED WORK FIRST, most recent on top (last night is the
 *              work). Not-yet-started sessions sit BELOW it, soonest first —
 *              the old Upcoming order, kept inside the one tab (Eli,
 *              2026-08-19: "organize all WO into in progress based on date").
 *   Awaiting → OLDEST sent first. The chase list is led by the debt that has
 *              been out longest, which is the one about to become a problem.
 *   Everything else → most recent session first.
 */
export function sortBucket(rows: InvoiceRow[], bucket: BucketKey): InvoiceRow[] {
  // See sortByColumn: every comparator ends on the workOrderId tiebreaker so
  // equal-ranked rows can't permute between refetches (the page-2 churn bug).
  const stable = (a: InvoiceRow, b: InvoiceRow) => a.workOrderId.localeCompare(b.workOrderId)
  return [...rows].sort((a, b) => {
    if (bucket === 'awaiting') {
      return (b.ageDays ?? 0) - (a.ageDays ?? 0) || stable(a, b)
    }
    if (bucket === 'po') {
      // OLDEST approval first — the PO chase list, same logic as Awaiting
      // payment: the one out longest is the one about to become a problem.
      return (a.approvedAt ?? '9999').localeCompare(b.approvedAt ?? '9999') || stable(a, b)
    }
    if (bucket === 'notstarted') {
      // Soonest first — the old Upcoming order: the next session to happen
      // leads the parked list.
      return (a.sessionDate ?? '9999').localeCompare(b.sessionDate ?? '9999') || stable(a, b)
    }
    if (bucket === 'progress') {
      const fa = a.notStarted ? 1 : 0
      const fb = b.notStarted ? 1 : 0
      if (fa !== fb) return fa - fb // started work above not-yet-started
      return (fa
        ? (a.sessionDate ?? '').localeCompare(b.sessionDate ?? '')  // future: soonest first
        : (b.sessionDate ?? '').localeCompare(a.sessionDate ?? '')  // started: most recent first
      ) || stable(a, b)
    }
    return (b.sessionDate ?? '').localeCompare(a.sessionDate ?? '') || stable(a, b)
  })
}

/**
 * COLUMN SORT — billing list only (Eli, 2026-09-03: header click sorts, SORT
 * ONLY, no filter menus — the buckets already ARE the filters). 'date' is the
 * default and the only order that carries day dividers; the others are plain
 * comparators over the rows the tab already produced. Sorting by date desc
 * DOES put a not-yet-run session above last night's work — accepted, because
 * the divider and the In-progress badge both say so (supersedes the Aug 19
 * started-work-first sub-order for the default view; approved on the mock).
 */
export type SortCol = 'date' | 'wo' | 'client' | 'status' | 'balance' | 'age' | 'queue'

/**
 * THE QUEUE ORDER (Eli, 2026-09-14) — In progress's default. Rows order by
 * what they need from US, review first, then by date inside each stage. A
 * Needs-review row can never sink under newer rows at a later stage. This is
 * the "billing page is always sorted with needs review at the top" ruling; it
 * supersedes the Sep 3 date-desc default FOR IN PROGRESS ONLY. Clicking Date
 * still gives the dated list with its day dividers.
 */
export const QUEUE_RANK: Partial<Record<StageKey, number>> = {
  // balance (COD's hot stage) outranks everything — collection was missed.
  balance: -1, review: 0, invoice: 1, approval: 2, not_approved: 3, approved: 4, po: 5, progress: 6, progress_reviewed: 6,
}
export function queueRank(row: InvoiceRow): number {
  return QUEUE_RANK[billingStage(row).key] ?? 9
}

export function sortByColumn(rows: InvoiceRow[], col: SortCol, dir: 'asc' | 'desc'): InvoiceRow[] {
  const flip = dir === 'asc' ? -1 : 1
  const cmp = (a: InvoiceRow, b: InvoiceRow): number => {
    switch (col) {
      case 'wo':      return (b.woNumber ?? '').localeCompare(a.woNumber ?? '')
      case 'client':  return (b.client ?? '').localeCompare(a.client ?? '')
      // Status sorts by position on the ladder — step already IS that number.
      case 'status':  return b.step - a.step
      // The column is the session AMOUNT now (2026-10-26) — sort by it.
      case 'balance': return b.total - a.total || b.balance - a.balance
      case 'age':     return (b.ageDays ?? -1) - (a.ageDays ?? -1)
      // Queue: lower rank first (desc is the default direction, so the sign
      // is flipped here rather than in every caller), date desc inside.
      case 'queue':   return queueRank(a) - queueRank(b) || (b.sessionDate ?? '').localeCompare(a.sessionDate ?? '')
      default:        return (b.sessionDate ?? '').localeCompare(a.sessionDate ?? '')
    }
  }
  // FINAL TIEBREAKER = workOrderId (2026-09-07, the page-2 churn bug). The
  // fetch orders by session_date alone and sessions cluster on the same days,
  // so Postgres returned equal-date rows in ARBITRARY order — and every
  // realtime refetch (each action causes one) could permute them. With 16+
  // rows in a bucket, the row occupying slot 16 changed on every refetch:
  // page 2 looked like it dealt one WO at a time. A total order makes page
  // membership stable across refetches; without it Array.sort has nothing to
  // hold equal rows in place with.
  return [...rows].sort((a, b) =>
    flip * cmp(a, b)
    || (b.sessionDate ?? '').localeCompare(a.sessionDate ?? '')
    || a.workOrderId.localeCompare(b.workOrderId))
}

export function bucketCounts(rows: InvoiceRow[], pipeline: Pipeline): Record<string, number> {
  const out: Record<string, number> = {}
  for (const b of tabsFor(pipeline)) out[b.key] = 0
  for (const r of rows) {
    if (r.bucket !== 'closed' && r.pipeline !== pipeline) continue
    out[r.bucket] = (out[r.bucket] ?? 0) + 1
  }
  return out
}

/**
 * Does the COD side need looking at right now? Drives the hot dot on the
 * toggle, so a missed collection is visible from the Billing side without going
 * to look. A rare problem you have to go looking for is one you find late.
 */
/**
 * Work outstanding in a pipeline — the number beside its name in the heading
 * (spec §17). Everything not paid and not closed, because that is what "is
 * there anything for me over there?" means.
 *
 * Deliberately NOT the total row count: a pipeline whose work is all finished
 * should read 0, not 400. A count that only ever grows is wallpaper.
 */
export function pipelineCount(rows: InvoiceRow[], pipeline: Pipeline): number {
  // Not started is excluded too (2026-09-03): a parked future session is not
  // "anything for me over there" — counting it would make the heading number
  // grow with the booking calendar rather than with the work.
  return activeRows(rows).filter(r =>
    r.pipeline === pipeline && r.bucket !== 'paid' && r.bucket !== 'notstarted',
  ).length
}

export function hasCodAlert(rows: InvoiceRow[]): boolean {
  return rows.some(r => r.bucket === 'balance')
}

/**
 * Packages built but never sent. This is the safety net that makes the two-step
 * send safe rather than merely honest — it is counted on the tab, so a forgotten
 * package is visible from anywhere on the page instead of only to someone who
 * happens to scroll past its row.
 */
export function staleDownloads(rows: InvoiceRow[]): InvoiceRow[] {
  return rows.filter(r => r.staleDownload)
}

/**
 * THE DROPBOX FOLDER THAT FILLED UP (Eli, 2026-09-01). The old system's
 * "billing invoices need approvals" folder was the owner's queue: it filled,
 * he green-dotted, billing sent. This is its one derivation — the rows whose
 * button already says Approve (billing pipeline, step 2, still in play) — read
 * by the Rail badge, the owner dashboard banner, and the hub's approvals strip,
 * so the three can never disagree about the count.
 *
 * Membership is `step === 2`, which deliberately INCLUDES drifted-approved
 * work orders (deriveStep demotes them) — an invoice whose numbers changed
 * after sign-off is back in the queue, exactly as the hub's Approve button
 * treats it. Closed rows are out; a voided invoice is nobody's to approve.
 *
 * Oldest first (by the session's first day): the sweep should start with what
 * has waited longest, the way the folder's oldest files sat at the top.
 */
export function approvalQueue(rows: InvoiceRow[]): InvoiceRow[] {
  // Membership IS "the row's button says Approve" — derived through the same
  // nextAction the list renders, so the badge, the banner, the strip and the
  // row can never disagree. Covers billing (step 2, In progress) AND, since
  // 2026-09-01, paid+reviewed COD sessions awaiting the owner's sign-off.
  return rows
    .filter(r => nextAction(r) === 'Approve')
    .sort((a, b) => (a.sessionDate ?? '9999').localeCompare(b.sessionDate ?? '9999'))
}

/**
 * The badge/banner fetch. Full `fetchInvoices` on purpose — a slimmer SQL
 * count could not see drift demotion (it needs the line-item totals), and a
 * badge that says 3 over a strip that shows 4 would be worse than no badge.
 * Callers gate on OWNER before calling: the count is an owner's to-do, and
 * for everyone else it would be a fetch for someone else's queue.
 */
export async function fetchApprovalsQueue(): Promise<InvoiceRow[]> {
  return approvalQueue(await fetchInvoices())
}

export function paginate<T>(rows: T[], page: number, size = PAGE_SIZE): T[] {
  const start = (page - 1) * size
  return rows.slice(start, start + size)
}

export function pageCount(total: number, size = PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / size))
}

// ─── Summary ─────────────────────────────────────────────────────────────────

/**
 * Computed from the same rows the tabs use, so a figure up there can never
 * disagree with the list below it — and computed PER PIPELINE, because the two
 * sides are asking different questions. Billing wants to know what is owed and
 * what is late. COD wants to know what was missed and what still needs a look.
 */
export function summarise(rows: InvoiceRow[], pipeline: Pipeline): SummaryStat[] {
  const live = activeRows(rows).filter(r => r.pipeline === pipeline)
  const month = getLocalToday().slice(0, 7) // YYYY-MM
  const money = (n: number) => formatCurrency(String(n))

  // Payments PRSFlo can see. Anything zeroed straight into QuickBooks never
  // touches payment_rows, so this is a floor, not the books — hence the label.
  //
  // COD only. Money at the desk really does arrive as payment_rows, and it
  // lands on the day of the session, so the session date is the right month.
  const collected = live
    .filter(r => (r.sentAt ?? r.sessionDate ?? '').slice(0, 7) === month)
    .reduce((s, r) => s + r.paid, 0)

  // BILLING IS A DIFFERENT QUESTION (fix, 2026-08-13). Eli: "making paid did not
  // add money to the paid this month? did remove money from outstanding tho."
  //
  // Both were true, and they came from two calculations that disagreed about
  // what "paid" means. Outstanding excludes the paid bucket, so Mark paid moved
  // it immediately. Received summed `payment_rows` — which a label invoice never
  // has, because the money arrives by cheque or ACH and billing presses Mark
  // paid rather than typing a payment. So the figure could only ever move for
  // COD, and pressing the button appeared to lose the money.
  //
  // Counted from `paidAt` instead, in the month it was MARKED paid — not the
  // month it was sent, which for anything invoiced across a month boundary put
  // the receipt in the wrong month anyway. Recorded payments still win when
  // they exist, so a part-paid invoice reports what actually came in.
  const received = live
    .filter(r => (r.paidAt ?? '').slice(0, 7) === month)
    .reduce((s, r) => s + (r.paid > 0 ? r.paid : r.total), 0)

  if (pipeline === 'cod') {
    const balances = live.filter(r => r.bucket === 'balance')
    return [
      {
        value: money(balances.reduce((s, r) => s + Math.max(0, r.balance), 0)),
        label: 'Balance due', alert: balances.length > 0, goto: 'balance',
      },
      { value: money(collected), label: 'Collected this month', goto: null },
      {
        value: String(live.filter(r => r.bucket === 'review').length),
        label: 'Needs review', goto: 'review',
      },
      { value: String(balances.length), label: 'Balances open', alert: balances.length > 0, goto: 'balance' },
    ]
  }

  const overdue = live.filter(r => isPastDue(r))
  return [
    {
      value: money(live.filter(r => r.bucket !== 'paid').reduce((s, r) => s + Math.max(0, r.balance), 0)),
      label: 'Outstanding', goto: null,
    },
    { value: money(received), label: 'Received this month', goto: 'paid' },
    {
      // Invoiced, waiting on an owner — the SAME predicate as approvalQueue
      // (`nextAction === 'Approve'`), so this figure can never disagree with
      // the strip. The old `step === 2 && bucket === 'progress'` copy would
      // have missed an invoiced-early session parked in Not started.
      value: String(live.filter(r => nextAction(r) === 'Approve').length),
      label: 'Waiting on approval', goto: 'progress',
    },
    {
      value: String(overdue.length), label: `Over ${PAST_DUE_DAYS} days`,
      alert: overdue.length > 0, goto: 'awaiting',
    },
  ]
}

/** True when a sent invoice has aged past the review threshold. */
export function isPastDue(row: InvoiceRow): boolean {
  return row.bucket === 'awaiting' && (row.ageDays ?? 0) >= PAST_DUE_DAYS
}

/**
 * What the button on the row should say — one action, always the next one.
 *
 * Same law as the lights: PRSFlo works out where the package is, so the person
 * never has to decide which of six things to do.
 *
 * NULL MEANS "GO LOOK AT IT" (ruling 2026-08-11). There is no Open-WO button
 * any more — DOUBLE-CLICKING THE ROW opens the work order, and once an invoice
 * is attached it opens the package: both documents in one window. Eli: "you
 * double click a work order to review it… once the invoice is attached, when
 * you double click the row you get to see both combined."
 *
 * That is the right split. Opening a record to read it is navigation, not an
 * action, and giving it a button put a control on nearly every row that did the
 * same thing as clicking the row — which then crowded out the one control that
 * actually advanced anything.
 */
export function nextAction(row: InvoiceRow): string | null {
  if (row.bucket === 'closed') return 'Reopen'
  // A REJECTED package's next act belongs to billing: fix the work order and
  // attach the corrected invoice. SINCE 2026-09-03 THE DROP IS THE RE-QUEUE
  // (softening the Sep 1 "explicit press" ruling — a drop is not a save
  // side-effect, it is aimed at the invoice): uploadInvoiceDoc clears the
  // rejection on a replacement attach, so there is no button here. Returning
  // null ALSO keeps the row out of approvalQueue, which is the point — the
  // owner already looked.
  if (row.rejectedAt && row.step === 2 && (row.bucket === 'progress' || row.bucket === 'notstarted' || (row.isCod && (row.bucket === 'paid' || row.bucket === 'review')))) {
    return null
  }
  // A PAID COD session that is reviewed + invoiced still owes the owner's
  // sign-off (Eli, 2026-09-01) — Paid is where the money is settled, not
  // where the checking ends. Step 3 (approved) is the true end of COD's line.
  if (row.bucket === 'paid') return row.isCod && row.step === 2 ? 'Approve' : null
  if (row.bucket === 'awaiting') return 'Mark paid'
  // A COD balance is collected and recorded ON the work order, so the row's job
  // is to surface it — double-click does the rest. Approval waits for Paid.
  if (row.bucket === 'balance') return null
  if (row.step === 0) return null
  // ATTACHING IS THE DROP (Eli, 2026-09-03 — the button column stops
  // narrating). The row's flag cell says "Drop invoice here · or click", and
  // the click opens the same picker the button used to. No button.
  if (row.step === 1) return null
  // THE COD SWEEP (2026-09-07): COD gets the big button too. After the
  // owner's approval the one real act left is downloading the package —
  // everything else on COD is derived (paid) or a drop (attach). Approve
  // stays in the strip, same as billing.
  if (row.isCod) return row.step >= 3 ? 'Download' : null
  // Approve is the gate everything queues behind: reviewed and invoiced.
  // NOT the PO (Eli, 2026-08-31 — reversing Aug 11): owner approval asserts
  // that the work order is complete and the invoice is right, which is knowable
  // the day the session ends. A label's PO can take weeks, and holding the
  // internal sign-off for it meant approving from memory a month later. The PO
  // now blocks DOWNLOAD/SEND instead, so nothing leaves without one.
  //
  // NOTE FOR THE ROW: 'Approve' stays here because approvalQueue's membership
  // IS `nextAction(r) === 'Approve'` (the badge/banner/strip derivation), but
  // the LIST renders no Approve button since 2026-09-03 — owners approve from
  // the strip (or the package window). The row hides this one label.
  if (row.step === 2) return 'Approve'
  // THE PO ARRIVED LATE (Eli, 2026-09-03). An approved package that cannot go
  // out for want of a PO used to show a greyed Download pointing at the work
  // order. Now the button is the thing you actually came to do: Add PO opens
  // the inline strip — PO number, the re-issued invoice, Save & download —
  // and the approval is untouched throughout, because the money never moved
  // and the money is the only thing an owner signed. (Reverses the Aug 11
  // "PO is edited on the WO only" ruling for the post-approval case: a late
  // PO now drags a new PDF and a send with it, which are hub acts.)
  if (row.awaitingPo) return 'Add PO'
  // TWO ACTS, NOT ONE (ruling 2026-08-11). PRSFlo builds the file; a person
  // emails it. So the button asks for what only they know, in order:
  //   Download  → build the package
  //   Mark sent → confirm it actually left
  // The row stays In progress in between, which is the state that never existed
  // before and is exactly where a forgotten package used to disappear.
  return row.downloadedAt ? 'Mark sent' : 'Download'
}

// ─── Transitions ─────────────────────────────────────────────────────────────

/**
 * Approve — OWNERS ONLY (Eli + Adam-Mike). Always lands on `approved`.
 *
 * v1 branched here into an `awaiting_po` STATE by looking up
 * `clients.requires_po`. Both are gone (ruling 2026-08-11): awaiting-PO is now
 * DERIVED from the work order's own PO number and its No-PO-needed flag, which
 * means typing the PO clears the block with no second act, and no client-level
 * setting has to be kept true for the hub to be right.
 *
 * The trigger `enforce_invoice_approver` is what makes owners-only true; this
 * function just performs the write.
 */
export async function approveInvoice(row: InvoiceRow, approverId: string | null, approverName?: string): Promise<boolean> {
  const { error } = await supabase
    .from('work_orders')
    .update({
      invoice_state: 'approved',
      invoice_approved_at: new Date().toISOString(),
      invoice_approved_by: approverId,
      // RE-SNAPSHOT THE TOTAL (fix, 2026-08-13). Without this an invoice that
      // had drifted could NEVER be approved: approving set the state to
      // `approved` (step 3), and deriveStep immediately knocked it back to 2
      // because `invoice_total` still held the old figure — so the row kept
      // showing Approve, pressing it appeared to do nothing, and the only exits
      // were Pull it back or editing the database. Eli hit exactly this.
      //
      // Re-snapshotting is also what approval MEANS: an owner is signing off on
      // the numbers as they stand right now, not on what they were when the
      // invoice was first attached. The drift flag exists to make them look
      // before they sign, and it has done its job by the time they press this.
      invoice_total: row.total,
      // Approving IS accepting the fix — a standing rejection clears.
      invoice_rejected_at: null,
      invoice_rejected_by: null,
      invoice_reject_note: null,
    })
    .eq('id', row.workOrderId)

  const ok = dbResult('Approving invoice', error)
  if (ok) {
    // WO history (2026-09-01): the top rung of the ladder — runner submits,
    // admin reviews, owner APPROVES. The amount recorded is the total being
    // signed off (the re-snapshot above), so the feed shows what was approved
    // even if the numbers move again later.
    void logWoActivity({
      workOrderId: row.workOrderId,
      actorId: approverId,
      actorName: approverName ?? '',
      source: 'office',
      kind: 'approved',
      afterInvoice: true,
      changes: [{ what: 'Invoice approved', to: formatCurrency(String(row.total)) }],
    })
  }
  return ok
}

/**
 * DON'T APPROVE (Eli, 2026-09-01) — the owner looked at the package and it is
 * not right. The note is REQUIRED: a bounce with no reason is a mystery the
 * admin has to chase. Stamps the rejection; the row leaves the owner's queue,
 * wears the RETURNED chip with the note, and its button becomes billing's
 * "Send for approval" once fixed. Logged to WO history.
 */
export async function rejectInvoice(
  row: InvoiceRow, byId: string | null, byName: string, note: string,
): Promise<boolean> {
  const trimmed = note.trim()
  if (!trimmed) return dbResult('Declining approval', { message: 'A note is required — say what needs fixing.' })
  const { error } = await supabase
    .from('work_orders')
    .update({
      invoice_rejected_at: new Date().toISOString(),
      invoice_rejected_by: byId,
      invoice_reject_note: trimmed,
    })
    .eq('id', row.workOrderId)
  const ok = dbResult('Declining approval', error)
  if (ok) {
    void logWoActivity({
      workOrderId: row.workOrderId,
      actorId: byId,
      actorName: byName,
      source: 'office',
      kind: 'rejected',
      afterInvoice: true,
      changes: [{ what: 'Approval declined', to: trimmed }],
    })
  }
  return ok
}

/**
 * SEND FOR APPROVAL — billing's half of the loop: the work order is fixed,
 * clear the rejection and put it back in the owner's queue. An explicit press,
 * never a side effect of saving.
 */
export async function resubmitForApproval(row: InvoiceRow, byId: string | null, byName: string): Promise<boolean> {
  const { error } = await supabase
    .from('work_orders')
    .update({ invoice_rejected_at: null, invoice_rejected_by: null, invoice_reject_note: null })
    .eq('id', row.workOrderId)
  const ok = dbResult('Sending for approval', error)
  if (ok) {
    void logWoActivity({
      workOrderId: row.workOrderId,
      actorId: byId,
      actorName: byName,
      source: 'office',
      kind: 'resubmitted',
      afterInvoice: true,
      changes: null,
    })
  }
  return ok
}

/**
 * The live B&W package for REVIEW (2026-09-01) — same generator, same route,
 * fetched to a blob URL for an iframe instead of a download, so the owner
 * approves exactly what would go out. Caller must revoke the URL when done.
 * Note the route stores the bytes it serves (the package snapshot) — for an
 * unsent WO that is fine and honest: the artifact reviewed IS the artifact.
 */
export async function previewPackageUrl(workOrderId: string): Promise<string | null> {
  const { data: sess } = await supabase.auth.getSession()
  const token = sess?.session?.access_token
  if (!token) { dbResult('Building the package preview', { message: 'Your session expired — sign in again.' }); return null }
  const res = await fetch(`/api/wo-package?id=${encodeURIComponent(workOrderId)}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    dbResult('Building the package preview', { message: body?.error || `Could not build the PDF (${res.status}).` })
    return null
  }
  return URL.createObjectURL(await res.blob())
}

/**
 * Record the PO. No state change — `awaitingPo` is derived, so writing the
 * number is the whole act and the flag clears itself on reload. Same
 * `work_orders.po_number` field the WO screen writes: the hub's Add PO strip
 * is a second door to ONE field, not a second field.
 */
export async function recordPoNumber(
  row: InvoiceRow, poNumber: string,
  actor?: { id: string | null; name: string },
): Promise<boolean> {
  const { error } = await supabase
    .from('work_orders')
    // The PO landing ends the chase — the "PO requested" mark comes off.
    .update({ po_number: poNumber, po_requested_at: null, po_requested_by: null })
    .eq('id', row.workOrderId)
  const ok = dbResult('Saving PO number', error)
  if (ok) {
    // This write bypasses the WO popup's save diff, so it logs its own history
    // line — a late PO on an approved package is exactly the kind of change
    // the feed exists to explain.
    void logWoActivity({
      workOrderId: row.workOrderId,
      actorId: actor?.id ?? null,
      actorName: actor?.name ?? '',
      source: 'office',
      kind: 'saved',
      afterInvoice: row.hasInvoiceDoc,
      changes: [{ what: 'PO number', from: row.poNumber ?? undefined, to: poNumber }],
    })
  }
  return ok
}

/** This package can go out without a PO. Same field the WO screen writes. */
/** PO requested (Lori, 2026-11-12): mark / unmark that the invoice went out
 *  to the label to get its PO. Who and when; undo clears both. */
export async function setPoRequested(row: InvoiceRow, on: boolean, who: string): Promise<boolean> {
  const { error } = await supabase
    .from('work_orders')
    .update(on
      ? { po_requested_at: new Date().toISOString(), po_requested_by: who || null }
      : { po_requested_at: null, po_requested_by: null })
    .eq('id', row.workOrderId)
  return dbResult('Saving PO requested', error)
}

export async function setNoPoNeeded(row: InvoiceRow, value: boolean): Promise<boolean> {
  const { error } = await supabase
    .from('work_orders')
    .update({ no_po_needed: value })
    .eq('id', row.workOrderId)
  return dbResult('Saving PO requirement', error)
}

/** Mark as sent. This STARTS THE AGING CLOCK — every past-due figure keys off it. */
export async function markSent(row: InvoiceRow): Promise<boolean> {
  const { error } = await supabase
    .from('work_orders')
    .update({ invoice_state: 'sent', invoice_sent_at: new Date().toISOString() })
    .eq('id', row.workOrderId)
  return dbResult('Marking invoice sent', error)
}

/**
 * Undo a send. Exists because Send is ONE PRESS with no confirmation (Eli's
 * call, 2026-08-11) — which is right for the common case, since you have just
 * looked at the package to get there. But one press that moves a row out of
 * your queue and starts a 31-day clock needs a way back, or the first misclick
 * becomes a permanent lie about when the client was billed. Clearing sent_at
 * matters as much as the state: a stale timestamp would age an invoice that was
 * never actually sent.
 */
/**
 * UNDO MARK SENT / UNDO MARK PAID (Eli, 2026-10-08).
 *
 * Mark sent and Mark paid are one press with no question, and their only undo
 * was Pull it back — which also strips the invoice AND the owner's approval,
 * and so is refused for everyone but an owner (enforce_invoice_approver: any
 * change to the approval stamps is owners-only). The person who presses Mark
 * sent is billing. So a slip on the commonest button in the hub could only be
 * fixed by an owner, by throwing away an approval nobody had questioned.
 *
 * These are the light undo: they take back ONLY the stamp that was pressed.
 * The invoice, the saved package and the approval are not touched, so no
 * owner is needed and nothing has to be re-approved.
 *   · undoSent → back to Ready to send (the row's button is Mark sent again;
 *     the package was already built). Clears sent_at, so it stops aging.
 *   · undoPaid → back to Awaiting payment with its ORIGINAL sent date, and
 *     out of "Received this month".
 * Both only act on a row that is still in the state being undone (the
 * conditional update), so two people pressing at once cannot step it twice.
 * Pull it back remains the full reset, and is the owner's.
 */
export async function undoSent(row: InvoiceRow): Promise<boolean> {
  const { data, error } = await supabase
    .from('work_orders')
    .update({ invoice_state: 'approved', invoice_sent_at: null })
    .eq('id', row.workOrderId)
    .eq('invoice_state', 'sent')
    .select('id')
  if (!error && (data ?? []).length === 0) {
    return dbResult('Undoing Mark sent', { message: 'This invoice is no longer marked sent — refresh and look again.' })
  }
  return dbResult('Undoing Mark sent', error)
}

export async function undoPaid(row: InvoiceRow): Promise<boolean> {
  if (row.isCod) {
    return dbResult('Undoing Mark paid', { message: 'COD settles from its payments — remove the payment on the work order instead.' })
  }
  const { data, error } = await supabase
    .from('work_orders')
    .update({ invoice_state: 'sent', invoice_paid_at: null })
    .eq('id', row.workOrderId)
    .eq('invoice_state', 'paid')
    .select('id')
  if (!error && (data ?? []).length === 0) {
    return dbResult('Undoing Mark paid', { message: 'This invoice is no longer marked paid — refresh and look again.' })
  }
  return dbResult('Undoing Mark paid', error)
}

/** Record that the package was built. Not a claim that anyone sent it. */
export async function markDownloaded(row: InvoiceRow): Promise<boolean> {
  const { error } = await supabase
    .from('work_orders')
    .update({ invoice_downloaded_at: new Date().toISOString() })
    .eq('id', row.workOrderId)
  return dbResult('Recording the download', error)
}

export async function pullBack(row: InvoiceRow): Promise<boolean> {
  // STRIP THE INVOICE TOO (ruling 2026-08-11). Eli: "we should strip it and
  // make it so you can't approve without uploading an invoice — that way they
  // don't accidentally forget to add the new one."
  //
  // Exactly the right instinct, and it reverses my own earlier call. Leaving
  // the old PDF attached would let a corrected work order sail back through
  // approval carrying the invoice that was wrong in the first place — and it
  // would look complete the whole way, because the Invoiced light would be
  // green. Removing it forces the one act that fixes the actual problem.
  //
  // THE ROW FIRST, THE FILES AFTER (2026-10-06). The files used to be removed
  // before the update — and the update can be refused: this clears the
  // approval stamps, and enforce_invoice_approver lets only an owner change
  // those. A refused pull-back must leave the row AND its documents exactly as
  // they were, not an approved row pointing at nothing.
  const { data: woFiles } = await supabase
    .from('work_orders')
    .select('invoice_doc_path, invoice_package_path').eq('id', row.workOrderId).limit(1)
  const path = [woFiles?.[0]?.invoice_doc_path, woFiles?.[0]?.invoice_package_path].filter(Boolean) as string[]

  const { error } = await supabase
    .from('work_orders')
    .update({
      invoice_state: 'needs_invoice',
      invoice_doc_path: null,
      invoice_package_path: null,
      invoice_total: null,
      invoice_sent_at: null,
      invoice_downloaded_at: null,
      invoice_approved_at: null,
      invoice_approved_by: null,
      // THE PAID STAMP GOES TOO (2026-10-06). Pull it back is the only undo
      // for a mistaken Mark paid, and it left `invoice_paid_at` behind — so
      // "Received this month" (summarise counts by paidAt) kept the money that
      // had just been un-received, for the rest of the month.
      invoice_paid_at: null,
    })
    .eq('id', row.workOrderId)
  // Say it in words when it is the owners-only rule and not a fault.
  const ownerOnly = !!error && /only an owner/i.test(error.message ?? '')
  const ok = dbResult('Pulling the invoice back', ownerOnly
    ? { message: 'It carries an owner\u2019s approval, and only an owner can take that off. Ask Eli or Adam-Mike to pull it back' }
    : error)
  // Best effort: a file that fails to delete is orphaned storage, which is
  // untidy. A row still pointing at a stale invoice is wrong. Clearing the
  // pointer matters more than the bytes.
  if (ok && path.length) await supabase.storage.from(INVOICES_BUCKET).remove(path)
  return ok
}

/**
 * TAKE THE INVOICE OFF A ROW (2026-10-06).
 *
 * A PDF dropped on the wrong row attached at once and could not be removed:
 * Pull it back only exists from Ready to send onward, so a wrong drop on a row
 * that had no invoice left it sitting in the owner's approval queue carrying
 * somebody else's invoice, with no exit short of asking Eli.
 *
 * ONLY WHILE NO APPROVAL IS STORED — and that is judged on the stored state,
 * NOT the derived step. An approved row that drifted (a rate edited after
 * sign-off) or grew (the client extended) is DERIVED back to step 2 or 1 while
 * `invoice_state` still says approved. Detaching there would null the invoiced
 * total, so the drift vanishes; the row would read Ready to send with no
 * invoice on it; and the next PDF dropped would be "approved" at the new
 * numbers with no owner involved — the hole the 2026-09-03 snapshot fix
 * closed. From approval onward the tool is Pull it back, which strips the
 * approval with the invoice.
 *
 * The row returns to where it was before the drop: a completed work order to
 * Needs invoice, an open one to its derived step. A standing rejection is left
 * alone — "Not approved, drop the corrected invoice" is still true of a
 * returned row with its PDF removed. The stored preview goes too: it has the
 * wrong invoice stapled into it.
 */
export function canDetachInvoice(row: InvoiceRow): boolean {
  return row.hasInvoiceDoc
    && row.bucket !== 'closed'
    && row.state !== 'approved' && row.state !== 'awaiting_po'
    && row.state !== 'sent' && row.state !== 'paid'
}
export async function detachInvoice(
  row: InvoiceRow,
  actor?: { id: string | null; name: string },
): Promise<boolean> {
  if (!canDetachInvoice(row)) {
    return dbResult('Removing the invoice', { message: 'This invoice can no longer be removed here — use Pull it back.' })
  }
  const { data: wo } = await supabase
    .from('work_orders').select('invoice_doc_path, invoice_package_path').eq('id', row.workOrderId).limit(1)
  const paths = [wo?.[0]?.invoice_doc_path, wo?.[0]?.invoice_package_path].filter(Boolean) as string[]
  // GUARDED IN THE DATABASE TOO: `row` is what the screen had when the menu
  // opened. If an owner approved it a second ago, this must change nothing —
  // the filter refuses any row whose stored state has moved past approval,
  // and an update that matched no row is reported, not assumed.
  const { data: hit, error } = await supabase
    .from('work_orders')
    .update({
      invoice_doc_path: null,
      invoice_package_path: null,
      invoice_total: null,
      invoice_downloaded_at: null,
      ...(row.state === 'needs_approval' ? { invoice_state: 'needs_invoice' as InvoiceState } : {}),
    })
    .eq('id', row.workOrderId)
    .or('invoice_state.is.null,invoice_state.in.(needs_invoice,needs_approval)')
    .select('id')
  const ok = dbResult('Removing the invoice', error ?? ((hit ?? []).length === 0
    ? { message: 'It was approved or sent in the meantime — nothing was removed' }
    : null))
  // Files only once the row has let go of them (same order as pullBack).
  if (ok && paths.length) await supabase.storage.from(INVOICES_BUCKET).remove(paths)
  if (ok) {
    void logWoActivity({
      workOrderId: row.workOrderId,
      actorId: actor?.id ?? null,
      actorName: actor?.name ?? '',
      source: 'office',
      kind: 'saved',
      afterInvoice: false,
      changes: [{ what: 'Attached invoice removed' }],
    })
  }
  return ok
}

/**
 * Mark as paid. BILLING INVOICES ONLY — a COD invoice settles itself when a
 * payment row is added, and stamping a state on it would create the second
 * source of truth this whole design avoids.
 */
export async function markPaid(row: InvoiceRow): Promise<boolean> {
  if (row.isCod) {
    return dbResult('Marking invoice paid', {
      message: 'COD invoices settle from their payments — add the payment on the work order instead.',
    })
  }
  const { error } = await supabase
    .from('work_orders')
    .update({ invoice_state: 'paid', invoice_paid_at: new Date().toISOString() })
    .eq('id', row.workOrderId)
  return dbResult('Marking invoice paid', error)
}

/**
 * Close — written off or voided. Out of every pipeline, still searchable.
 *
 * The reason is required by the database too (a CHECK constraint), because the
 * distinction is the entire reason one bucket can hold both: written off means
 * money was owed and collection was abandoned; voided means the invoice should
 * never have existed.
 */
export async function closeInvoice(
  row: InvoiceRow,
  reason: ClosedReason,
  closedBy: string | null,
  note?: string | null,
): Promise<boolean> {
  const { error } = await supabase
    .from('work_orders')
    .update({
      invoice_state: 'closed',
      invoice_closed_note: (note ?? '').trim() || null,
      invoice_closed_reason: reason,
      invoice_closed_at: new Date().toISOString(),
      invoice_closed_by: closedBy,
    })
    .eq('id', row.workOrderId)
  return dbResult('Closing invoice', error)
}

/**
 * Take an invoice back out of Closed.
 *
 * Returns it to `sent` when it had been sent (the aging clock is still on the
 * row and resumes from the original date — reopening a debt does not make it
 * young again).
 *
 * OTHERWISE IT GOES BACK TO WHERE THE EVIDENCE SAYS IT WAS (2026-10-06). It
 * used to go to `needs_approval` unconditionally — so a duplicate closed at
 * Needs review came back in the OWNER'S approval queue with no invoice on it.
 * Close overwrites the state, so the previous one is rebuilt from what
 * survives it:
 *   invoice on file → needs approval (COD: no stored state; its ladder derives
 *                     "invoiced, awaiting the owner" from the document)
 *   no invoice      → Needs invoice if the work order was completed, otherwise
 *                     no state at all, so the step derives from the work order
 *                     exactly as it did before it was closed.
 * It NEVER restores an approval, even when the approved stamp is still on the
 * row: approving is an owner's act (enforce_invoice_approver guards those
 * columns), a stale stamp is not evidence of a current one, and a row closed
 * at Ready to send coming back for one more sign-off is the safe direction.
 */
export async function reopenInvoice(row: InvoiceRow): Promise<boolean> {
  const back: InvoiceState | null = row.sentAt ? 'sent'
    : row.hasInvoiceDoc ? (row.isCod ? null : 'needs_approval')
    : row.woCompleted ? 'needs_invoice'
    : null
  const { error } = await supabase
    .from('work_orders')
    .update({
      invoice_state: back,
      // An unsent row starts its send again: without this a re-approved row
      // would offer "Mark sent" for a package nobody has rebuilt.
      ...(row.sentAt ? {} : { invoice_downloaded_at: null }),
      // The note goes with the reason. A reopened invoice carrying the
      // explanation for a close that no longer applies is worse than no note.
      invoice_closed_note: null,
      invoice_closed_reason: null,
      invoice_closed_at: null,
      invoice_closed_by: null,
    })
    .eq('id', row.workOrderId)
  return dbResult('Reopening invoice', error)
}

/**
 * Completing a work order starts the billing process.
 *
 * It lands in `needs_invoice` — NOT `needs_approval`. Eli's workflow: billing
 * reviews the runner's work order and completes it, THEN goes to QuickBooks,
 * updates the invoice and exports a PDF. Only once that PDF is attached does
 * anything reach an owner's queue. An earlier version skipped this stage and
 * would have put unreviewed, un-invoiced sessions straight in front of Eli.
 *
 * COD goes through it too — "this starts the billing process regardless of COD
 * or billing." COD returns to a computed bucket on attach, not here.
 *
 * `.is('invoice_state', null)` means re-completing a work order cannot drag an
 * invoice already in flight back to the start.
 */
export async function enterInvoicePipeline(workOrderId: string): Promise<boolean> {
  const { error } = await supabase
    .from('work_orders')
    .update({ invoice_state: 'needs_invoice' })
    .eq('id', workOrderId)
    .is('invoice_state', null)
  return dbResult('Sending work order to billing', error)
}

// ─── The invoice document ────────────────────────────────────────────────────

/**
 * Upload the QuickBooks invoice PDF.
 *
 * ONE upload. PRSFlo already renders the work order itself, so the scan-and-
 * combine step is deleted rather than digitised — that step only ever existed
 * because the work order used to be paper.
 */
export async function uploadInvoiceDoc(
  row: InvoiceRow, file: File,
  actor?: { id: string | null; name: string },
): Promise<boolean> {
  const ext = file.name.split('.').pop() || 'pdf'
  const path = `${row.workOrderId}/${Date.now()}.${ext}`

  const { error: upErr } = await supabase.storage
    .from(INVOICES_BUCKET)
    .upload(path, file, { upsert: false, contentType: file.type || undefined })
  if (!dbResult('Uploading invoice', upErr)) return false

  // THE DROP IS THE TRIGGER (RULING 2026-08-11). Attaching the invoice both
  // staples the document and routes the work order — one gesture instead of
  // upload-then-remember-to-file, which is the step that used to go missing in
  // Dropbox. Only advances a work order that was waiting on its invoice;
  // replacing the PDF on an already-approved invoice must not reset it.
  const advance = row.state === 'needs_invoice'
  // SNAPSHOT WHAT THE CLIENT WAS BILLED — ON THE FIRST ATTACH ONLY (fix,
  // 2026-09-03). This used to re-snapshot on EVERY attach, which was a hole
  // straight through the approval rule: edit a rate after approval (drift →
  // demoted back to Needs approval), drop a replacement PDF, and the snapshot
  // updated to today's total — drift vanished and the row read Approved again
  // with no owner involved. Now a replacement never touches the snapshot: a
  // pure PDF swap keeps the approval (nothing moved, so no drift either way),
  // and a swap after a money change correctly still needs the owner —
  // approving is what re-snapshots (see approveInvoice).
  const snapshot = row.hasInvoiceDoc ? {} : { invoice_total: row.total }
  // THE DROP IS ALSO THE RE-QUEUE (Eli, 2026-09-03 — softening the Sep 1
  // "explicit press" ruling, which killed the Send-for-approval button). A
  // real fix always ends with a corrected invoice, so dropping the new PDF on
  // a Not-approved row is the deliberate act that clears the rejection and
  // puts it back in the owner's queue. A drop is not a save side-effect — it
  // is aimed at the invoice.
  const requeue = row.rejectedAt
    ? { invoice_rejected_at: null, invoice_rejected_by: null, invoice_reject_note: null }
    : {}
  const next = row.isCod
    // COD returns to a COMPUTED bucket — balance owed or paid — because whether
    // COD money arrived is answered by the payments, never by a stamp.
    ? { invoice_state: null }
    : { invoice_state: 'needs_approval' as InvoiceState }

  const { error } = await supabase
    .from('work_orders')
    .update({ invoice_doc_path: path, ...snapshot, ...requeue, ...(advance ? next : {}) })
    .eq('id', row.workOrderId)
  const ok = dbResult('Attaching invoice', error)
  if (ok && row.rejectedAt) {
    void logWoActivity({
      workOrderId: row.workOrderId,
      actorId: actor?.id ?? null,
      actorName: actor?.name ?? '',
      source: 'office',
      kind: 'resubmitted',
      afterInvoice: true,
      changes: [{ what: 'Corrected invoice attached — back in the approval queue' }],
    })
  }
  return ok
}

/**
 * Short-lived URL for the stored PACKAGE — the merged file as it was sent.
 * This is what the package window opens once anything has gone out.
 */
export async function signedPackageUrl(workOrderId: string): Promise<string | null> {
  const { data: wo } = await supabase
    .from('work_orders').select('invoice_package_path').eq('id', workOrderId).limit(1)
  const path = wo?.[0]?.invoice_package_path
  if (!path) return null
  const { data, error } = await supabase.storage
    .from(INVOICES_BUCKET).createSignedUrl(path, SIGNED_URL_TTL)
  if (error || !data) return null
  return data.signedUrl
}

/**
 * Short-lived URL for a stored invoice. Signed client-side (like lib/photos.ts)
 * rather than through a service route — the bucket's RLS already limits reads
 * to owner/manager/billing, so a privileged server route would add nothing but
 * another place for the rule to drift.
 */
export async function signedInvoiceUrl(
  workOrderId: string, download = false,
): Promise<string | null> {
  const { data: wo } = await supabase
    .from('work_orders').select('invoice_doc_path').eq('id', workOrderId).limit(1)
  const path = wo?.[0]?.invoice_doc_path
  if (!path) return null

  const { data, error } = await supabase.storage
    .from(INVOICES_BUCKET).createSignedUrl(path, SIGNED_URL_TTL, { download })
  if (error || !data) return null
  return data.signedUrl
}

/**
 * DOWNLOAD THE PACKAGE — ONE merged PDF (ruling 2026-08-11, superseding the
 * two-file compromise).
 *
 * The work order is drawn server-side in black and white and the invoice's
 * pages are stapled onto the end, so what lands in Downloads is the single file
 * billing emails to the label. Built fresh on every call from the live record,
 * which is why there is no stored work-order PDF to go stale: Eli — "if you
 * needed to make changes… you hit save and download where it regenerates
 * another updated one."
 *
 * `woOnly` gets the work order by itself, for the export button on the work
 * order screen (a session that hasn't reached billing has no invoice yet).
 */
export async function downloadPackage(workOrderId: string, woOnly = false): Promise<boolean> {
  return fetchPdf(
    `?id=${encodeURIComponent(workOrderId)}${woOnly ? '&wo=1' : ''}`,
    'Downloading the package',
  )
}

/**
 * THE BLANK WORK ORDER (ruling 2026-08-12).
 *
 * The paper form, replaced. Eli: "just in case we need to create one for a
 * client… I just want to avoid having to create a fake session, go through the
 * whole process to make the work order, and then remember to delete it from the
 * calendar."
 *
 * Nothing is created and nothing is stored — this is a download, not a record.
 * It is drawn by the SAME generator as a real work order, which is what stops
 * the printed form drifting away from the screen.
 */
export async function downloadBlankWorkOrder(): Promise<boolean> {
  return fetchPdf('?blank=1', 'Building the blank work order')
}

/** Shared plumbing: ask the route for a PDF, hand it to the browser. */
async function fetchPdf(query: string, label: string): Promise<boolean> {
  // The route verifies this token and the caller's role before reading
  // anything — a work order id on its own must never be enough.
  const { data: sess } = await supabase.auth.getSession()
  const token = sess?.session?.access_token
  if (!token) return dbResult(label, { message: 'Your session expired — sign in again.' })

  const res = await fetch(`/api/wo-package${query}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    return dbResult(label, { message: body?.error || `Could not build the PDF (${res.status}).` })
  }

  // Filename comes from the server so it is decided in one place.
  const disp = res.headers.get('content-disposition') || ''
  const named = /filename="([^"]+)"/.exec(disp)?.[1] || 'work-order.pdf'
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = named
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Revoked on the next tick — revoking synchronously races the download in
  // Safari and produces a zero-byte file.
  setTimeout(() => URL.revokeObjectURL(url), 10000)
  return true
}
