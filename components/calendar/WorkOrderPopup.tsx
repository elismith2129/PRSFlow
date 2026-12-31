'use client'
import { useState, useEffect, useRef, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import type { Booking } from '@/lib/supabase'
import { createWorkOrderForBooking, bookingShouldHaveWorkOrder } from '@/lib/createWorkOrder'
import TimeInput from '@/components/shared/TimeInput'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { SectionHeader } from '@/components/ui/SectionHeader'
import { statusFillClass } from '@/components/carved'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useUserProfile } from '@/hooks/useUserProfile'
import { SignedImage } from '@/components/shared/SignedImage'
import { ClientPanel, type ClientPanelValue } from '@/components/shared/ClientPanel'
import { seedStudioTimeRows } from '@/lib/seedStudioTimeRows'
import { timeToMins, calcHours, calcCharge, calcRentalCharge, dateRange, isNextDay, toStudioLetter, getLocalToday, opsToday } from '@/lib/time'
import { formatCurrency, stripCurrency, longDate, oneLine } from '@/lib/format'
import { computeWoTotals, engChargeForRow, cardTotalForBase, CARD_FEE_RATE, DAY_HOUR_RATIO, FOOD_SERVICE_FEE_PCT, foodFeePct, foodServiceFee } from '@/lib/woTotals'
import {
  findMissingTimes, missingTimesMessage, woNeedsTimes, problemsDetail, confirmStartProblem,
  findMissingEngRates, missingEngRatesMessage,
  findDuplicateStaffLines, duplicateStaffMessage,
} from '@/lib/woValidation'
import { enterInvoicePipeline, downloadPackage } from '@/lib/billing'
import { dbResult } from '@/lib/db'
import { toast } from '@/components/ui/Toaster'
import { normaliseReceipt, isPdfPath } from '@/lib/receiptFile'
import { signedPhotoUrl } from '@/lib/photos'
import { STUDIO_LOCATIONS, STUDIO_SHORT, roomCode } from '@/lib/studios'
import { PAYMENT_METHODS, CARD_PAYMENT_METHODS } from '@/lib/payments'
import { allocateBundleShares, bundleReadout, bundleOt, proRataShares, BLANKET_COVERED_DEFAULT, type WoRateBundle } from '@/lib/woBundles'
import { fetchRoomRates, dayRateFor, hourlyFromDay, type RoomRate } from '@/lib/roomRates'
import { WoHistoryModal } from '@/components/calendar/WoHistoryModal'
import { RemoveHoldModal, type HoldDay } from '@/components/calendar/RemoveHoldModal'
import { removeHold, deleteBlock } from '@/lib/deleteSession'
import { woAuditView, diffWoForSave, buildWoSnapshot, logWoActivity } from '@/lib/woActivity'
import { fetchOpenLeadsForClient, isClearMatch, mergeLeadNotes, leadShortDate, type OpenLead } from '@/lib/leadPull'
import { LeadPickModal } from '@/components/calendar/LeadPickModal'

// Convert a studio_time_rows studio value (bare letter 'X', or 'North'/'South')
// into the full room label the calendar filters on ('Studio X', 'North'), within
// a given venue. Falls back to the raw value if no match. (The table stores bare
// letters; the calendar grid matches full room labels — see docs/WO-SPEC.md §4.)
// ⚠ A VALUE THAT DOESN'T RESOLVE BECOMES AN INVISIBLE BOOKING CARD. The calendar
// grid matches `bookings.studio` against the venue's room labels exactly; a card
// whose studio is anything else is written, saved and returned by every query,
// but paints in NO room column. WO-1140 (2026-09-08) lost 12 of 14 days that
// way: someone typed "PRS-A" into the Seed panel's studio box, three perfectly
// good cards were created, and only the "Studio C" one appeared on the wall.
//
// So this resolver is deliberately generous about input and strict about output.
// It accepts the room letter ('A'), the full label ('Studio A'), a venue-prefixed
// code in any separator ('PRS-A', 'PRS A', 'PRSA'), and any casing.
function roomLabelForVenue(venue: string, rawStudio: string): string {
  const raw = (rawStudio ?? '').trim()
  if (!raw) return raw
  const loc = STUDIO_LOCATIONS.find(l => l.name === venue)
  if (!loc) return raw

  const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
  const hit = (cand: string) => loc.rooms.find(r => eq(r, cand))

  // Exact label, or the bare room with 'Studio ' prefixed.
  const direct = hit(raw) || hit(`Studio ${raw}`)
  if (direct) return direct

  // Strip a venue short code ('PRS-A' / 'PRS A' / 'PRSA' → 'A'), then retry.
  // Every venue's code is tried, not just this venue's: a row mislabelled with
  // another venue's prefix should still resolve to a real room here rather than
  // silently becoming an unmatchable string.
  for (const short of Object.values(STUDIO_SHORT)) {
    const m = new RegExp(`^${short}[\\s\\-_]*`, 'i').exec(raw)
    if (!m) continue
    const rest = raw.slice(m[0].length).trim()
    if (!rest) continue
    const viaCode = hit(rest) || hit(`Studio ${rest}`)
    if (viaCode) return viaCode
  }

  // Unresolvable: hand back the raw value (never invent a room) — but say so,
  // because this is the shape that produces a card nobody can see.
  console.warn(
    `[WO] Room "${raw}" is not a room at ${venue}. Its booking card will not ` +
    `appear on the calendar. Valid rooms: ${loc.rooms.join(', ')}`
  )
  return raw
}

// STUDIO_SHORT moved to lib/studios.ts (2026-08-13) — the PDF needs the same
// map, and a venue code that prints on a client's paperwork may not have two
// definitions. Imported below with the other studio helpers.

// Session status bar (calendar status) + session type — session-level, shown in
// the WO top. Order/labels mirror the old booking form.
const SESSION_STATUSES: [string, string][] = [
  ['confirmed', 'Confirmed'], ['tentative', 'Tentative'], ['cancelled', 'Cancelled'],
  // 'Open Hrs' not 'Open Hours' (2026-08-26): seven pills have to share one
  // line — Lockout's arrival wrapped the seg to a second row.
  //
  // OPEN HRS *IS* THE STAFF SESSION (Eli, 2026-09-23: "open hours is staff
  // sessions, they are the same thing"). Renaming the pill to 'Staff' was
  // proposed and REJECTED by him the same day — the label stays. Noted here
  // so the next person reading a staff booking tagged open_hours knows the
  // two words mean one thing, and does not re-propose the rename.
  ['tour', 'Tour'], ['tech', 'Tech'], ['open_hours', 'Open Hrs'],
  // Rent-only monthly lockout — full WO (rent is invoiced) but invisible to
  // every daily-ops surface because they all select status='confirmed'.
  ['lockout', 'Lockout'],
  // Unstaffed lease (2026-09-28) — a block, no WO; rent is on the Tenants tab.
  ['tenant', 'Tenant'],
]
// Mirror the booking-form status colors (STATUS_TOP_COLORS). Active pill fills
// with its status color; inactive stays neutral.
const SESSION_STATUS_COLORS: Record<string, string> = {
  confirmed: 'var(--c-st-booked)', tentative: 'var(--c-st-warm)', cancelled: 'var(--c-st-hot)',
  tour: 'var(--c-st-uncon)', tech: 'var(--c-fg-3)', open_hours: 'var(--c-fg-2)',
  lockout: 'var(--c-st-booked)', tenant: 'var(--c-st-tenant)',
}
const SESSION_TYPES: [string, string][] = [
  ['recording', 'Recording'], ['filming', 'Filming'], ['event_playback', 'Event / Playback'],
]

// ─── REMOVED: per-studio accent colours on the mobile WO header ──────────────
// This map used to tint the mobile header's bottom border by venue:
//   paramount → --accent, ameraycan → --hot, encore → --accent2, track → --warm
//
// Two problems. `--hot` is the LEAD TEMPERATURE colour (#EF4444) and is used
// everywhere else for danger, errors and cancelled sessions — so every
// Ameraycan work order opened with a 3px red bar under its header and read as
// though something had gone wrong. And per-studio colour coding was already
// deliberately removed across the runner pages, admin sections, LocationStrip
// and dashboard; this survived only because its comment claimed to mirror the
// Runner Hub header, which had itself moved to a neutral 1px border in that
// same pass. The comment was stale, not the design.
//
// The header now uses var(--c-wash2), matching the runner. Don't reintroduce
// venue colours here without reintroducing them everywhere — and if you do,
// don't borrow a colour that already carries meaning.

// ─── Local types (editable UI state, strings for all inputs) ─────────────────

type WO = {
  id: string
  wo_number: string
  invoice_number: string
  session_date: string
  studios: string[]
  from_time: string
  to_time: string
  engineer: string
  second_engineer: string
  producer: string
  payment_status: string
  food_budget: boolean
  food_amount: string
  /** Service fee percent on food receipts; '' = default (lib/woTotals). */
  food_fee_pct: string
  client: string
  artist: string
  label: string
  ordered_by: string
  /**
   * WORK-ORDER DISCOUNT (2026-09-10) — built for cancellation kill fees.
   * `discount_value` is held as a STRING here like every other money field on
   * this screen, so a half-typed "5" on the way to "50" doesn't momentarily
   * apply a 5% discount and repaint every total.
   */
  discount_kind: 'pct' | 'amt' | null
  discount_value: string
  discount_label: string
  po_number: string
  /**
   * This billing package can be sent WITHOUT a PO (migration 20260811150000).
   *
   * Lives on the work order, not the client (ruling 2026-08-11) — a client who
   * normally requires a PO can waive it on one job, and the exception belongs on
   * the job. Read by lib/billing's Awaiting-PO derivation, nowhere else.
   */
  no_po_needed: boolean
  phone: string
  email: string
  status: string
  // Session-level fields now owned by the WO (see migration
  // 20260721130000_work_orders_session_fields). session_status is the calendar
  // status bar (Confirmed/Tentative/…); status above is the WO lifecycle
  // (open/completed).
  session_status: string
  session_type: string
  client_id: string | null
  /** The CRM lead behind this session (migration 20260918120000) — from Start
   *  Booking, or written by the WO itself for a calendar-first booking. */
  lead_id: number | null
  is_srs: boolean
  cod_method: string
  anr_contact_id: string | null
  anr_admin_contact_id: string | null
  session_notes: string
  booking_notes: string
  print_name: string
  signature_data: string
  needs_attention_notes: string
  needs_attention_photos: string[]
}

type StRow = {
  id: string
  studio: string
  location: string
  eng_name: string
  date: string
  session_info: string
  from_time: string
  to_time: string
  total_hours: number | null
  rate: string
  rate_daily: string
  row_rate_type: 'hour' | 'day'
  charge: number | null
  sort_order: number
  day_count: number | null
  ot_rate: string
  ot_hours: string
  /** Day rows: hours the day rate buys before OT starts. '' = the 12h default. */
  included_hours: string
  /** Whole-building blanket rate member (lib/woBundles). When set, `charge`
   *  is the allocated SHARE of the day's bundle, and rate_daily is RACK. */
  bundle_id: string | null
  ot_charge: number | null
  eng_hours: number | null
  eng_rate: string
  eng_charge: number | null
  eng_from_time: string
  eng_to_time: string
  /**
   * ACTUAL vs BILLED (Eli, 2026-09-01): when the client really arrived/left.
   * Read by NOTHING that computes money — billed is always the booked times,
   * so these cannot move an invoice. Stored for utilization reporting.
   */
  actual_from_time: string
  actual_to_time: string
  /**
   * NO SHOW (Eli, 2026-10-05): the client never came. The chip beside
   * Arrived / Left sets it and clears both times; typing a time clears it.
   * Counts as an answer for the runner's Arrived/Left submit gate. Like the
   * times it sits beside, NO money math reads it — billed stays as booked.
   */
  no_show: boolean
  admin_checked: boolean
  admin_locked: boolean
  eng_visible: boolean
  eng_role: 'engineer' | 'assistant' // 1ST vs 2ND — every session has one or the other
  // Runner submit state: 'in_progress' | 'submitted' | 'approved'. Carried in
  // state for the status dots + the Submit/Update-submission button label, but
  // deliberately NOT part of the save payload (stPayloads) — a save must never
  // clobber a status the runner or admin set through their own act.
  status: string
  /** Who submitted the day and when (migration 20260917150000). Written by
   *  handleRunnerSubmit with status; NOT in the save payload, same as status. */
  submitted_by_name: string | null
  submitted_at: string | null
  /** True when the OFFICE submitted this row for a runner who never did (the
   *  review rescue, migration 20261006120000). Status says the night is dealt
   *  with; this says the runner was not the one who dealt with it - Daily Ops
   *  reads it so the miss stays on the record. Not in the save payload. */
  submitted_for_runner: boolean
  /** The TBD button on the day's times (migration 20260919120000) — an explicit
   *  "not decided yet", cleared when a time is typed. Part of the save payload. */
  times_tbd: boolean
  /** STATUS PER DAY (migration 20260919130000). null = same as the session's
   *  session_status. Set by the day card / day sheet pill; cleared on every
   *  row when the WO's own status bar is tapped. In the save payload. */
  day_status: 'confirmed' | 'tentative' | 'cancelled' | null
}

type EquipRow = {
  id: string
  equipment: string
  date: string
  condition: 'ok' | 'not_ok' | null
}

type RentRow = {
  id: string
  qty: string
  item: string
  supplier: string
  dates_used: string
  rate: string
  charge: string
}

type PayRow = {
  id: string
  payment_type: string
  amount: string
  memo: string
  last_four: string
  /** 3% card surcharge slice of `amount` (COD + Credit/Debit only; migration
   *  20260826160000). `amount` is what hit the card, fee_amount is the fee
   *  inside it. Cleared = waived. */
  fee_amount: string
  /** UI ONLY (Eli, 2026-09-24): what the client is paying TOWARD THE BALANCE
   *  — the number staff types. On a COD card row the 3% goes ON TOP of this
   *  (amount = base × 1.03, fee = the difference); on any other row amount =
   *  base. Derived on load as amount − fee, never stored. This flips the
   *  Aug 26 direction (type what the terminal charged, carve the fee out),
   *  which had staff typing the deposit as the base and the studio eating
   *  the fee: "we need to input the payment amount independently of the
   *  total, and that payment amount should calculate the 3% and add that to
   *  the amount we are going to charge, period." */
  base: string
  /** When the row was first recorded (payment_rows.recorded_at). Read-only;
   *  shown on the row (Lori, 2026-10-21: "add payment date on WO payment
   *  memo lines"). Empty on a row not yet saved. */
  recorded_at?: string
}

/** The base of a stored payment: what hit the card minus the fee inside it. */
function payBaseOf(amount: number | string | null | undefined, fee: number | string | null | undefined): string {
  const a = stripCurrency(String(amount ?? '')) ?? 0
  const f = stripCurrency(String(fee ?? '')) ?? 0
  const b = a - f
  return b > 0 ? formatCurrency(String(parseFloat(b.toFixed(2)))) : ''
}

/* Payment methods live in lib/payments.ts — one list for the WO's payment rows
   AND the client's COD method (they used to disagree). Aliased to the existing
   local names so every call site below is untouched. */
const PAY_TYPES = PAYMENT_METHODS
const CARD_PAY_TYPES = CARD_PAYMENT_METHODS

/** Food-budget expense report row (wo_expenses, 2026-08-24) — the paper
    sheet's Date · Place of Business · Amount (incl. tip) + receipt photo. */
type WoExpense = {
  id: string
  work_order_id: string
  date: string
  place: string
  amount: string
  receipt_path: string | null
  sort_order: number
}

// ─── Constants ────────────────────────────────────────────────────────────────

const EQUIPMENT_ITEMS = ['Speakers', 'Microphone', 'Console']

// The studio-time table's 14 columns at their minimum widths:
// 58+58+150+66+66+38+48+68+44+62+60+74+34+22. Kept as a named constant because
// the header grid and the row scroller must agree on it — see the note at the
// header. Every cell in this table stays typeable (the standing rule for the
// admin view), and that is what costs the width.
const ST_MINW = 848

// Height of the studio-time bin on admin desktop — the ONE number to change if
// the days bin should show more or fewer days at rest.
//
// There is a real tension recorded here. The old single-column table capped at
// 420px (~5 day blocks at ~86px) and Eli wanted ~8, which is ~690px. The
// two-column layout cannot spend 690px on the bin: the pinned itemized total,
// the rentals bin and payments/totals all sit UNDER it in the same column and
// the ruling is that they never scroll away. 322 keeps all four on screen on a
// 900px-tall display and shows ~3–4 days at rest.
//
// This is why the scroll indicator is not optional. A capped bin that doesn't
// announce what's below it is how a billable day gets missed — see ScrollHints.
const ST_BIN_H = 322

// Half-hour presets for the day sheet's time-well dropdown (type OR pick —
// Eli, 2026-08-16; the well still smart-parses typed input via TimeInput).
const TIME_OPTS: string[] = (() => {
  const out: string[] = []
  for (let h = 0; h < 24; h++) for (const m of [0, 30]) {
    const hr12 = h % 12 === 0 ? 12 : h % 12
    out.push(`${hr12}:${m === 0 ? '00' : '30'} ${h < 12 ? 'AM' : 'PM'}`)
  }
  return out
})()

// ─── Scroll indicators (RULING 2026-08-18, admin desktop) ────────────────────
// A bin that scrolls MUST announce it. The two bins on the numbers column (days
// and rentals) scroll independently, so a day can sit below the fold with
// nothing on screen saying so — which is how a billable day gets missed.
//
// Both hints are LIVE, not decorative: the fade and the "↓ N more" pill render
// only while content actually remains below, and disappear at the bottom. N is
// counted from the DOM (children whose bottom edge is past the visible edge),
// so it can't drift from what is really there.
//
// Layout only — it reads scroll positions and renders two absolutely-positioned
// overlays. It never touches rows, totals or saves.
function ScrollHints({ targetRef, unit }: {
  targetRef: React.RefObject<HTMLDivElement | null>
  unit: string
}) {
  const [more, setMore] = useState(0)
  useEffect(() => {
    const el = targetRef.current
    if (!el) return
    const measure = () => {
      const bottom = el.scrollTop + el.clientHeight
      // Nothing left below → no fade, no pill (the ruling: hide at the bottom).
      if (el.scrollHeight - bottom <= 2) { setMore(0); return }
      let n = 0
      for (const c of Array.from(el.children) as HTMLElement[]) {
        if (c.offsetTop + c.offsetHeight > bottom + 2) n++
      }
      setMore(Math.max(n, 1))
    }
    measure()
    el.addEventListener('scroll', measure, { passive: true })
    // Rows are added, deleted and resized while the WO is open, so the hint has
    // to re-measure on content change as well as on scroll.
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    ro?.observe(el)
    const mo = typeof MutationObserver !== 'undefined' ? new MutationObserver(measure) : null
    mo?.observe(el, { childList: true, subtree: true, characterData: true, attributes: true })
    return () => { el.removeEventListener('scroll', measure); ro?.disconnect(); mo?.disconnect() }
  }, [targetRef])
  if (more <= 0) return null
  return (
    <>
      <div aria-hidden style={{
        position: 'absolute', left: 0, right: 6, bottom: 0, height: 34,
        background: 'linear-gradient(transparent, var(--c-bg))',
        pointerEvents: 'none', borderRadius: '0 0 12px 12px',
      }} />
      <div style={{
        position: 'absolute', bottom: 4, left: '50%', transform: 'translateX(-50%)',
        pointerEvents: 'none', background: 'var(--c-wash2)', color: 'var(--c-fg-2)',
        borderRadius: 99, padding: '3px 11px', whiteSpace: 'nowrap',
        fontSize: 8.5, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.07em', textTransform: 'uppercase',
      }}>
        ↓ {more} more {unit}{more === 1 ? '' : 's'}
      </div>
    </>
  )
}

// ─── Helpers ─────────────────────────────────────────────────────────────────


function normalizeWO(d: any): WO {
  return {
    id: d.id,
    wo_number: d.wo_number ?? '',
    invoice_number: d.invoice_number ?? '',
    session_date: d.session_date ?? '',
    studios: d.studios ?? [],
    from_time: d.from_time ?? '',
    to_time: d.to_time ?? '',
    engineer: d.engineer ?? '',
    second_engineer: d.second_engineer ?? '',
    producer: d.producer ?? '',
    payment_status: d.payment_status ?? 'COD',
    food_budget: d.food_budget ?? false,
    food_amount: d.food_amount != null ? String(d.food_amount) : '',
    food_fee_pct: d.food_fee_pct != null ? String(d.food_fee_pct) : '',
    client: d.client ?? '',
    artist: d.artist ?? '',
    label: d.label ?? '',
    ordered_by: d.ordered_by ?? '',
    discount_kind: d.discount_kind ?? null,
    discount_value: d.discount_value != null ? String(d.discount_value) : '',
    discount_label: d.discount_label ?? '',
    po_number: d.po_number ?? '',
    no_po_needed: d.no_po_needed ?? false,
    phone: d.phone ?? '',
    email: d.email ?? '',
    status: d.status ?? 'open',
    session_status: d.session_status ?? '',
    lead_id: d.lead_id ?? null,
    session_type: d.session_type ?? '',
    client_id: d.client_id ?? null,
    is_srs: d.is_srs ?? false,
    cod_method: d.cod_method ?? '',
    anr_contact_id: d.anr_contact_id ?? null,
    anr_admin_contact_id: d.anr_admin_contact_id ?? null,
    session_notes: d.session_notes ?? '',
    booking_notes: d.booking_notes ?? '',
    print_name: d.print_name ?? '',
    signature_data: d.signature_data ?? '',
    needs_attention_notes: d.needs_attention_notes ?? '',
    needs_attention_photos: d.needs_attention_photos ?? [],
  }
}

const DEFAULT_INCLUDED_HOURS = 12
/**
 * Hours THIS day's rate includes before overtime starts (WO-1076). THE single
 * source for the OT derivation, the "agreed with client" line and the day
 * sheet. Module-level (2026-09-14, second pass): the first fix put it inside
 * the component, so normalizeStRow (the LOAD path), applyMonthlySplit and
 * toggleRowRateType kept a literal 12 — a 9-hour day loaded with its OT
 * computed against twelve until someone touched a time.
 */
function includedHoursFor(r: Pick<StRow, 'included_hours'>): number {
  const n = parseFloat((r.included_hours ?? '').replace(/[^0-9.]/g, ''))
  return !isNaN(n) && n > 0 ? n : DEFAULT_INCLUDED_HOURS
}

/** DB → screen. amount numeric → "$6,670.00" display string. */
function normalizeBundle(d: any): WoRateBundle {
  return {
    id: d.id, work_order_id: d.work_order_id, date: d.date ?? '',
    amount: d.amount != null ? formatCurrency(String(d.amount)) : '',
    ot_amount: d.ot_amount != null && Number(d.ot_amount) > 0 ? formatCurrency(String(d.ot_amount)) : '',
    label: d.label ?? '',
    ot_rate: d.ot_rate != null && Number(d.ot_rate) > 0 ? formatCurrency(String(d.ot_rate)) : '',
    covered_hours: d.covered_hours != null ? String(Number(d.covered_hours)) : '',
    ot_hours: d.ot_hours_override != null ? String(Number(d.ot_hours_override)) : '',
  }
}

function normalizeStRow(d: any): StRow {
  const dayCount = d.day_count != null ? Number(d.day_count) : null
  const rowRateType: 'hour' | 'day' = d.row_rate_type === 'day' ? 'day' : 'hour'
  const rate = d.rate ?? ''
  const rateDailyRaw = d.rate_daily != null ? String(d.rate_daily) : ''
  const totalHours = d.total_hours != null ? Number(d.total_hours) : null
  const otRateStr = d.ot_rate != null ? String(d.ot_rate) : ''

  let charge: number | null
  let otHoursStr: string
  let otCharge: number | null

  if (rowRateType === 'day') {
    const rateNum = parseFloat(String(rateDailyRaw || rate).replace(/[^0-9.]/g, ''))
    // A BUNDLED row's charge is its stored allocated SHARE, not rate_daily
    // (which is rack) — lib/woBundles. Deriving from rack here would flip the
    // charge on load and the allocation effect would flip it back, leaving the
    // work order "dirty" the moment it opened.
    charge = d.bundle_id
      ? (d.charge != null ? Number(d.charge) : null)
      : (!isNaN(rateNum) && rateNum > 0 ? rateNum : (d.charge != null ? Number(d.charge) : null))
    // OT hours auto-derived from session times: past what the day INCLUDES
    // (included_hours, NULL = 12). Was a literal 12 here until 2026-09-14.
    const actualHours = calcHours(d.from_time ?? '', d.to_time ?? '') ?? 0
    const autoOt = Math.max(0, parseFloat((actualHours - includedHoursFor({ included_hours: d.included_hours != null ? String(d.included_hours) : '' })).toFixed(2)))
    const otRateNum = parseFloat(otRateStr.replace(/[^0-9.]/g, '')) || 0
    otHoursStr = String(autoOt)
    otCharge = autoOt > 0 && otRateNum > 0 ? parseFloat((autoOt * otRateNum).toFixed(2)) : null
  } else {
    const rateNum = parseFloat(String(rate).replace(/[^0-9.]/g, ''))
    charge = (totalHours != null && totalHours > 0 && !isNaN(rateNum) && rateNum > 0)
      ? parseFloat((totalHours * rateNum).toFixed(2))
      : (d.charge != null ? Number(d.charge) : null)
    // LEGACY OT ON AN HOURLY ROW IS LOADED AS-IS, NOT ZEROED (Eli, 2026-09-10:
    // "we shouldnt clear anyhting. lets just fix that logic?").
    //
    // I had this self-healing to '0' on load, matching how legacy studio names
    // repair themselves. Wrong instinct here: a studio name is a typo, but an OT
    // charge is MONEY THAT WAS INVOICED. Silently rewriting it the moment
    // someone opens an old work order would change totals on invoices already
    // sent and possibly paid — a correction nobody asked for, made invisibly, on
    // a document that has already left the building.
    //
    // So the fix is forward-only: nothing new derives OT on an hourly row (see
    // updateStRow), and anything already there stays exactly as it was billed.
    // The row cell flags it rather than hiding it.
    otHoursStr = d.ot_hours != null ? String(d.ot_hours) : '0'
    otCharge = d.ot_charge != null ? Number(d.ot_charge) : null
  }

  const engFromTime = d.eng_from_time ?? d.from_time ?? ''
  const engToTime   = d.eng_to_time   ?? d.to_time   ?? ''
  const engRate = d.eng_rate != null ? String(d.eng_rate) : ''
  const engHours = calcHours(engFromTime, engToTime) ?? (d.eng_hours != null ? Number(d.eng_hours) : null)
  let engCharge = null as number | null
  if (engHours != null && engHours > 0 && engRate) {
    const erNum = parseFloat(engRate.replace(/[^0-9.]/g, ''))
    engCharge = !isNaN(erNum) && erNum > 0 ? parseFloat((engHours * erNum).toFixed(2)) : null
  }
  return {
    // studio is normalized ON LOAD (2026-09-08): rows written before the Seed
    // field became a picker can hold a venue-coded room like 'PRS-A', which
    // renders as "Studio PRS-A" and matches no option in the row dropdown.
    // toStudioLetter reduces it to 'A' here, so the sheet reads correctly and
    // the clean value is written back on the next save — legacy rows repair
    // themselves by being opened. Staff rows keep studio '' (toStudioLetter
    // returns '' unchanged), which is the encoding that marks them.
    id: d.id, studio: toStudioLetter(d.studio ?? ''), location: d.location ?? '', eng_name: d.eng_name ?? '', date: d.date ?? '', session_info: d.session_info ?? '',
    from_time: d.from_time ?? '', to_time: d.to_time ?? '',
    total_hours: totalHours,
    rate, rate_daily: rateDailyRaw, row_rate_type: rowRateType,
    charge, sort_order: d.sort_order ?? 0, day_count: dayCount,
    ot_rate: rowRateType === 'hour' ? (otRateStr || rate) : otRateStr,
    ot_hours: otHoursStr,
    included_hours: d.included_hours != null ? String(d.included_hours) : '',
    bundle_id: d.bundle_id ?? null,
    ot_charge: otCharge,
    eng_hours: engHours,
    eng_rate: engRate,
    eng_charge: engCharge,
    eng_from_time: engFromTime,
    eng_to_time: engToTime,
    actual_from_time: d.actual_from_time ?? '',
    actual_to_time: d.actual_to_time ?? '',
    no_show: d.no_show === true,
    admin_checked: d.admin_checked ?? false,
    admin_locked: d.admin_locked ?? false,
    eng_visible: d.eng_visible ?? true,
    status: d.status ?? 'in_progress',
    submitted_by_name: d.submitted_by_name ?? null,
    submitted_at: d.submitted_at ?? null,
    submitted_for_runner: d.submitted_for_runner === true,
    times_tbd: d.times_tbd === true,
    day_status: d.day_status === 'confirmed' || d.day_status === 'tentative' || d.day_status === 'cancelled' ? d.day_status : null,
    // Assistant is the default role everywhere — an engineer is the exception.
    // Stored rows keep whatever they were saved with; this only decides the
    // fallback for a row with no role recorded.
    eng_role: d.eng_role === 'engineer' ? 'engineer' : 'assistant',
  }
}

type EquipNote = { id: string; note: string; photo_urls: string[] }

// ─── Component ────────────────────────────────────────────────────────────────

// Shared fields that sync between booking form and WO
export type WOFormSync = {
  client_name: string; artist: string; label: string; ordered_by: string
  po: string; phone: string; email: string; from_time: string; to_time: string
  producer: string; engineer_name: string; assistant_name: string
  payment_type: string; food_budget: boolean; food_amount: string
  invoice_num: string; start_date: string; end_date: string; studio: string; location: string
  rate: string; rate_daily: string; rate_type?: 'hourly' | 'daily'
  notes?: string; engineer_status?: string; engineer_rate?: string
}

/** A day already turned in — by the runner, or by the office on their behalf. */
const SENT_STATUSES = new Set(['submitted', 'approved'])

/** "2026-10-03" → "Sat, Oct 3" — the day a runner is about to turn in. */
function fmtSubmitDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return iso
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

// ── THE SIGNATURE'S INK (fix, 2026-10-05) ──────────────────────────────────
// Eli: "writing for signature on assistant WO is black and unseeable."
// The pen was set with `ctx.strokeStyle = 'var(--c-fg)'`. A canvas does not
// read CSS variables — it rejects the string and keeps its default, black, on
// a near-black pad. So: draw in the screen's REAL foreground colour (resolved
// here), and keep the STORED copy in one fixed dark ink, so a signature made
// on a dark screen is not ivory-on-white wherever else it is shown. Loading
// re-inks the stored copy for the screen it lands on; old black signatures
// become readable the same way.
const SIG_STORED_INK = '#111111'
function sigInk(canvas: HTMLCanvasElement): string {
  try { return getComputedStyle(canvas).getPropertyValue('--c-fg').trim() || SIG_STORED_INK } catch { return SIG_STORED_INK }
}
/** Flood every inked pixel with one colour, keeping the strokes' own alpha. */
function sigReink(ctx: CanvasRenderingContext2D, w: number, h: number, color: string) {
  ctx.globalCompositeOperation = 'source-in'
  ctx.fillStyle = color
  ctx.fillRect(0, 0, w, h)
  ctx.globalCompositeOperation = 'source-over'
}
/** The copy that goes on the record: the pad's strokes, in the stored ink. */
function sigDataUrl(canvas: HTMLCanvasElement): string {
  const off = document.createElement('canvas')
  off.width = canvas.width; off.height = canvas.height
  const o = off.getContext('2d')
  if (!o) return canvas.toDataURL('image/png')
  o.drawImage(canvas, 0, 0)
  sigReink(o, off.width, off.height, SIG_STORED_INK)
  return off.toDataURL('image/png')
}

export function WorkOrderPopup({
  booking,
  liveForm,
  onClose,
  onStatusChange,
  onFormSync,
  onSaved,
  onDelete,
  onDirtyChange,
  leadId,
  newDraft = false,
  inline,
  mode = 'admin',
  runnerStudio,
  runnerStudioLabel,
}: {
  booking: Booking
  liveForm?: WOFormSync
  onClose: () => void
  onStatusChange?: (status: string) => void
  onFormSync?: (updates: Partial<WOFormSync>) => void
  onSaved?: () => void
  onDelete?: () => void
  /** Told whenever "has unsaved edits" flips. For a host that can close this
   *  work order from OUTSIDE it — the billing hub's package window renders it
   *  inline and has its own Close, backdrop and tabs, none of which go through
   *  handleCloseButton, so edits made there were dropped without a word
   *  (2026-10-06). The host asks before leaving; see PackageModal. */
  onDirtyChange?: (dirty: boolean) => void
  // Set only when this WO was opened from a CRM lead's "Start Booking". The lead
  // is marked booked once the session is actually SAVED — not when the WO opens —
  // so backing out of a Work Order leaves the lead in the pipeline.
  leadId?: number | null
  /**
   * A HOLD ONLY EXISTS ONCE YOU HIT SAVE (Eli, 2026-12-21: "if we click to add
   * a calendar event on phone or desktop and then hit cancel, no hold. holds
   * only exist once you hit save. that prevents accidental holds.")
   * True when the host created this session by opening this form (calendar
   * add, dashboard empty room, Start Booking) and nobody has saved it yet.
   * The row has to exist for the form to work — it writes as you go — so the
   * rule is kept the other way round: backing out of an unsaved one removes
   * it (see discardDraft). Save, in any form, ends the draft.
   */
  newDraft?: boolean
  inline?: boolean
  /**
   * RUNNER MODE (spec §15, Eli 2026-08-14/15): the runner work order IS this
   * component — there is no second work order. Runner mode is FIELD-LEVEL
   * locking, not read-only: the office's fields (client block, rates, any day
   * admin has locked) go read-only; times, staff, OT hours, equipment
   * condition, song titles, payments (COD at the desk) and notes stay live.
   * Hide nothing — runners keep totals and payments. The terminal act is
   * SUBMIT (today's rows → 'submitted'), never Complete WO.
   */
  mode?: 'admin' | 'runner'
  /** Studio key ('paramount'…) — required in runner mode for the wo_flag rows. */
  runnerStudio?: string
  /** Studio display label ('Paramount'…) — used in the flag's source label. */
  runnerStudioLabel?: string
}) {
  const runner = mode === 'runner'
  // Mobile gets a full-screen sheet; never applies when rendered inline (USF embed).
  // Runner mode is phone-first by definition — it always takes the mobile layout
  // (full-screen sheet, read-only Session Info card, no META/branding), even on
  // a tablet or desktop, because the locked-top presentation IS the runner UI.
  const isMobileRaw = useIsMobile()
  const isMobile = (isMobileRaw || runner) && !inline
  const { profile } = useUserProfile()
  // Tech is read-only on WOs everywhere (calendar, wo-hub, LocationStrip): hide
  // all write controls. RLS also blocks tech writes, so this is a UX guard.
  //
  // Imported WordPress history (migration 20260826150000): a booking stamped
  // imported_at whose start date is past is read-only history for EVERY role —
  // viewable, never editable, and it must never grow a work order or invoice
  // number. Imported rows dated today or later stay writable so the existing
  // promote-on-touch path (open → WO created → real session) keeps working.
  // "Past" means FULLY past: a multi-day import still running today (started
  // yesterday, ends tomorrow) is a live session that needs promoting, not
  // history — so the lock keys on end_date, falling back to start_date.
  //
  // ⚠ A PROMOTED IMPORT IS NOT HISTORY (WO-1068, Eli 2026-09-09). An import
  // dated in the FUTURE is writable by the rule above, so it gets promoted and
  // grows a real work order and invoice. Then the date passes — and this lock
  // closed over live, billable work. WO-1068 sat in the Billing Hub with an
  // invoice and could not be opened.
  //
  // Worse than a lock: the importedPast branch in initWO does not load the real
  // WO at all, it fabricates a blank one from the booking row. So the "read-only
  // work order" being shown was not the work order.
  //
  // `bookings.work_order_id` is the test because it is a STORED fact written
  // only by create_work_order_atomic. It cannot self-unlock: the read-only path
  // writes nothing, so a past import with no WO stays locked exactly as before.
  const importedPast =
    !!(booking as any).imported_at &&
    !!booking.start_date &&
    ((booking.end_date || booking.start_date) < getLocalToday()) &&
    !(booking as any).work_order_id
  const readOnly = profile?.role === 'tech' || importedPast
  const [wo, setWo] = useState<WO | null>(null)
  const [stRows, setStRows] = useState<StRow[]>([])
  const [equipRows, setEquipRows] = useState<EquipRow[]>([])
  const [rentRows, setRentRows] = useState<RentRow[]>([
    { id: crypto.randomUUID(), qty: '', item: '', supplier: '', dates_used: '', rate: '', charge: '' },
    { id: crypto.randomUUID(), qty: '', item: '', supplier: '', dates_used: '', rate: '', charge: '' },
  ])
  const [payRows, setPayRows] = useState<PayRow[]>([
    { id: crypto.randomUUID(), payment_type: '', amount: '', memo: '', last_four: '', fee_amount: '', base: '' },
  ])
  // Food-budget expense report (2026-08-24 — the paper sheet, live). Rows write
  // IMMEDIATELY (equip-note pattern), not through the WO's batched save: the
  // runner logs receipts mid-session and a failed batched save must never take
  // the receipt log down with it.
  const [expenses, setExpenses] = useState<WoExpense[]>([])
  const [showExpenses, setShowExpenses] = useState(false)
  // The receipt viewer carries which expense it belongs to, so it can offer
  // Replace / Remove (Lori, 2026-10-26: "have a function where receipt can be
  // deleted or changed out easily … instead of having to delete the whole line").
  const [receiptPreview, setReceiptPreview] = useState<{ url: string; path: string; expenseId: string; pdf: boolean } | null>(null)
  const [rcptBroken, setRcptBroken] = useState<Record<string, boolean>>({})
  const [rcptUploading, setRcptUploading] = useState<string | null>(null)
  // The Rcpt button IS the thumbnail once a photo exists (Eli, 2026-09-02):
  // signed URLs per attached receipt, resolved only while the panel is open.
  // Keyed by expense id; a re-upload re-signs because the path changes.
  const [rcptThumbs, setRcptThumbs] = useState<Record<string, string>>({})
  const expenseFileRef = useRef<HTMLInputElement | null>(null)
  const pendingExpenseId = useRef<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)
  const [completing, setCompleting] = useState(false)
  // Rows blocking Complete because they're missing times (RULING 2026-08-10).
  // Cleared on the next Complete attempt, not on edit — the banner should stay
  // put while you go and fix the rows it just named.
  const [timeErrorRows, setTimeErrorRows] = useState<Set<string>>(new Set())
  const [timeErrorMsg, setTimeErrorMsg] = useState<string | null>(null)
  // PRE-SAVE MERGE (Eli / Lori, 2026-11-11): "if mgmt updates client actual
  // times on their computer it looks like it is not updated on my end." A
  // desktop tab's live feed can quietly drop (Chrome throttles a tab you
  // haven't looked at; missed events are never replayed), so a long-open
  // work order can be stale — and its Save wrote every field back, stale
  // ones included, over the other person's work. Now Save re-pulls first and
  // merges exactly as the live feed does (your edited fields win, everything
  // else is the database's), then saves. This line tells you it happened.
  const [mergeNotice, setMergeNotice] = useState<string | null>(null)
  const presaveResolveRef = useRef<(() => void) | null>(null)
  const lastWoUpdatedAtRef = useRef<string | null>(null)
  const [showEngRows, setShowEngRows] = useState(false)
  // Seed panel (bulk row generation — see docs/WO-SPEC.md §6)
  const [seedOpen, setSeedOpen] = useState(false)
  const [seedBusy, setSeedBusy] = useState(false)
  // Engineers roster for per-row engineer datalist (reference data; fetched once
  // per modal open — modal lifetime is minutes, realtime not needed here).
  const [engRoster, setEngRoster] = useState<string[]>([])
  /**
   * SEED IS A LIST OF GROUPS (Eli, 2026-09-04). One seed used to describe one
   * shape, so a WO needing "Studio B Sep 10–23 day rate" AND "Studio A Sep
   * 12–14 hourly" meant seeding, waiting, re-opening and seeding again. Each
   * group is an independent set of rows; Add rows applies them in order.
   *
   * The studio PREFILLS from the room this work order is for — the seed panel
   * is opened from a WO that already knows its room, so asking again was a
   * blank field with exactly one right answer.
   */
  /** A room key is `Venue|Letter` — the one vocabulary (CLAUDE.md studio rule). */
  type SeedGroup = {
    id: string
    // ROOMS, PLURAL (2026-09-14, docs/design-refs/wo-seed-rooms-and-rates-
    // options.html §2). A group is a set of rooms × a date range. Each room's
    // rate is filled from room_rates when it is picked and stays editable.
    rooms: string[]
    rateByRoom: Record<string, string>
    start: string; end: string; from: string; to: string
    rateType: 'day' | 'hour'
    // Optional BLANKET RATE / DAY (+ OT): every day of the range becomes a
    // bundle over these rooms. Blank = ordinary rows at their own rates.
    blanket: string; blanketOt: string
    engOn: boolean; engName: string; engRate: string; engRole: 'engineer' | 'assistant'
  }
  const bookingRoomKey = booking.location && booking.studio ? `${booking.location}|${toStudioLetter(booking.studio)}` : ''
  const newSeedGroup = useCallback((from?: SeedGroup): SeedGroup => ({
    id: crypto.randomUUID(),
    // A second group usually varies ONE thing (the rooms, or the dates), so it
    // inherits the previous group rather than starting blank.
    rooms: from?.rooms ?? (bookingRoomKey ? [bookingRoomKey] : []),
    rateByRoom: from?.rateByRoom ?? {},
    start: '', end: '',
    from: from?.from ?? '', to: from?.to ?? '',
    rateType: from?.rateType ?? 'day',
    blanket: '', blanketOt: '',
    engOn: from?.engOn ?? false, engName: from?.engName ?? '',
    engRate: from?.engRate ?? '', engRole: from?.engRole ?? 'assistant',
  }), [bookingRoomKey])
  const [seedGroups, setSeedGroups] = useState<SeedGroup[]>(() => [{
    id: crypto.randomUUID(),
    rooms: bookingRoomKey ? [bookingRoomKey] : [],
    rateByRoom: {},
    start: '', end: '', from: '', to: '',
    rateType: 'day',
    blanket: '', blanketOt: '',
    engOn: false, engName: '', engRate: '', engRole: 'assistant',
  }])
  // ── Room rates (lib/roomRates) — read in exactly three places: Add-dates,
  // the Seed panel, a blank row's room pick. Fills, never overrides. ─────────
  const [roomRates, setRoomRates] = useState<RoomRate[]>([])
  useEffect(() => {
    if (runner) return
    let live = true
    fetchRoomRates().then(r => { if (live) setRoomRates(r) })
    return () => { live = false }
  }, [runner])
  /** Toggle a room in a seed group; a newly picked room gets its table rate. */
  const toggleSeedRoom = useCallback((id: string, key: string) => {
    setSeedGroups(prev => prev.map(g => {
      if (g.id !== id) return g
      if (g.rooms.includes(key)) return { ...g, rooms: g.rooms.filter(k => k !== key) }
      const [venue, letter] = key.split('|')
      const table = dayRateFor(roomRates, venue, letter)
      const rateByRoom = { ...g.rateByRoom }
      if (!rateByRoom[key] && table) rateByRoom[key] = formatCurrency(String(table))
      return { ...g, rooms: [...g.rooms, key], rateByRoom }
    }))
  }, [roomRates])
  // The booking's own room is pre-picked before the rates load; fill it once
  // they do (never overwriting a typed one).
  useEffect(() => {
    if (!roomRates.length) return
    setSeedGroups(prev => prev.map(g => {
      const rateByRoom = { ...g.rateByRoom }
      let changed = false
      for (const key of g.rooms) {
        if (rateByRoom[key]) continue
        const [venue, letter] = key.split('|')
        const t = dayRateFor(roomRates, venue, letter)
        if (t) { rateByRoom[key] = formatCurrency(String(t)); changed = true }
      }
      return changed ? { ...g, rateByRoom } : g
    }))
  }, [roomRates])
  const patchSeed = useCallback((id: string, patch: Partial<SeedGroup>) => {
    setSeedGroups(prev => prev.map(g => g.id === id ? { ...g, ...patch } : g))
  }, [])
  /** What the last Add rows actually did — a skipped date must not be silent. */
  const [seedMsg, setSeedMsg] = useState<string | null>(null)
  // ── Batch edit (admin only) ──────────────────────────────────────────────
  // Replaced per-cell fill-down arrows. Bulk changes are a deliberate act on a
  // deliberate surface: pick a scope, tick the fields you mean, apply once.
  // The runner has no equivalent — a runner records their own shift.
  type BatchField = 'room' | 'from' | 'to' | 'rate' | 'ot_hours' | 'ot_rate' | 'staff' | 'notes'
  const [batchOpen, setBatchOpen] = useState(false)
  // ── Monthly split (Eli, 2026-08-26) ────────────────────────────────────────
  // Monthly lockouts ($19.5k / $29.5k deals) are ONE flat number for the month
  // — no clean day rate exists (19,500 ÷ 31 repeats). The office types the
  // monthly amount here and it is allocated across the dated studio rows to
  // the cent (largest-remainder: some days get one cent more) so the rows sum
  // to EXACTLY the monthly figure and daily financial numbers stay real. Rows
  // become ordinary day-rate rows — 12h agreed window, OT beyond it, runner
  // flow, PDF and projections all unchanged. OT rate stays typed per deal
  // (deliberately NOT the 10%-of-day-rate autofill). Re-run after adding or
  // removing days; it re-splits idempotently.
  const [monthlyOpen, setMonthlyOpen] = useState(false)
  const [monthlyAmt, setMonthlyAmt] = useState('')
  // The deal's OT rate (per hour, typed per deal — monthlies include 12h/day
  // and everything beyond is OT at this rate). Applied to every dated studio
  // row alongside the split so OT has a home the moment the month is set up.
  const [monthlyOt, setMonthlyOt] = useState('')
  // Default daily session window, stamped onto every day row (runners edit
  // each day as it's worked). N/A is for 24-hour rent-only lockouts where
  // clocks are meaningless — it blanks the times and zeroes OT instead.
  const [monthlyFrom, setMonthlyFrom] = useState('')
  const [monthlyTo, setMonthlyTo] = useState('')
  const [monthlyNA, setMonthlyNA] = useState(false)
  /**
   * STAFF IS ITS OWN QUESTION (Eli, 2026-09-03). It used to be welded to the
   * N/A times toggle — `eng_visible: !monthlyNA` — which made two unrelated
   * facts one switch. A monthly lockout normally has NO staff (Camper: 24/7,
   * rent only), so that is the default; Mustard is the exception that proves
   * the split, because he has real daily times AND an assistant. Without the
   * separation his thirty rows each carried an empty staff line nobody wanted,
   * and a no-times lockout could never have staff at all.
   * Per-day exceptions already have a home: the day card's × clears a staff
   * line and + Add Engineer / + Add Assistant puts one back. So this is one
   * control in one modal rather than a new button on every work order.
   */
  const [monthlyStaff, setMonthlyStaff] = useState(false)
  // The month's date range. A lockout booked from one calendar click has ONE
  // day row — the modal takes start/end dates and CREATES the missing day rows
  // for the whole range before splitting, so "monthly" never silently means
  // "one day" (Eli, 2026-08-26).
  const [monthlyStart, setMonthlyStart] = useState('')
  const [monthlyEnd, setMonthlyEnd] = useState('')

  function openMonthly() {
    // Seed the range from what exists: dated rows first, booking dates second.
    const dated = stRows.filter(r => (r.studio || '').trim() && r.date).map(r => r.date).sort()
    setMonthlyStart(dated[0] || booking.start_date || '')
    setMonthlyEnd(dated[dated.length - 1] || booking.end_date || booking.start_date || '')
    setMonthlyOpen(true)
  }

  function closeMonthly() {
    setMonthlyOpen(false)
    setMonthlyAmt(''); setMonthlyOt(''); setMonthlyFrom(''); setMonthlyTo(''); setMonthlyNA(false)
    setMonthlyStart(''); setMonthlyEnd(''); setMonthlyStaff(false)
  }

  function applyMonthlySplit() {
    const total = stripCurrency(monthlyAmt) ?? 0
    const otRate = stripCurrency(monthlyOt) ?? 0
    const start = monthlyStart
    const end = monthlyEnd || monthlyStart
    if (!(total > 0) || !start) return
    // The OTHER place a typed date reaches dateRange, which now throws on an
    // absurd span (see MAX_DATE_RANGE_DAYS). Caught here so a mistyped year says
    // so instead of taking the popup down with it. The remaining callers read
    // dates already stored on the booking — those cannot be absurd, or they
    // would have hung long before this.
    let dates: string[]
    try {
      dates = dateRange(start, end)
    } catch (e: any) {
      // setTimeErrorMsg is this file's existing channel for a user-facing
      // validation message — no toast is imported here.
      setTimeErrorMsg(e?.message || 'That date range is not valid.')
      return
    }
    if (dates.length === 0) return
    const dateSet = new Set(dates)

    // Create any missing day rows for the range (same shape addStRow builds).
    const lastStudioRow = [...stRows].reverse().find(r => !!r.studio)
    const rowStudio = lastStudioRow?.studio || (booking.studio ? toStudioLetter(booking.studio) : 'A')
    const rowLocation = lastStudioRow?.location || booking.location || ''
    let maxOrder = stRows.reduce((m, r) => Math.max(m, r.sort_order ?? -1), -1)
    const haveDate = new Set(stRows.filter(r => (r.studio || '').trim()).map(r => r.date))
    const from = monthlyNA ? '' : monthlyFrom
    const to = monthlyNA ? '' : monthlyTo
    const created: StRow[] = dates.filter(d => !haveDate.has(d)).map((d): StRow => {
      maxOrder += 1
      return {
        id: crypto.randomUUID(),
        studio: rowStudio, location: rowLocation,
        eng_name: '', date: d, session_info: '',
        from_time: from, to_time: to,
        total_hours: monthlyNA ? null : calcHours(from, to),
        rate: '', rate_daily: '', row_rate_type: 'day' as const,
        ot_rate: otRate > 0 ? String(otRate) : '',
        ot_hours: '0', ot_charge: null, included_hours: '', charge: null,
        sort_order: maxOrder, day_count: null,
        eng_hours: null, eng_rate: '', eng_charge: null,
        eng_from_time: from, eng_to_time: to,
        actual_from_time: '', actual_to_time: '', no_show: false,
        admin_checked: false, admin_locked: false,
        // Staff is the modal's own answer now (monthlyStaff), not a side
        // effect of the times toggle — see the state declaration.
        eng_visible: monthlyStaff,
        eng_role: 'assistant' as const,
        bundle_id: null,
        status: 'in_progress' as const, submitted_by_name: null, submitted_at: null, submitted_for_runner: false, times_tbd: false, day_status: null,
      }
    })

    const all = [...stRows, ...created]
    const targets = all
      .filter(r => (r.studio || '').trim() !== '' && r.date && dateSet.has(r.date))
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
    if (targets.length === 0) return
    const totalCents = Math.round(total * 100)
    const base = Math.floor(totalCents / targets.length)
    const rem = totalCents - base * targets.length
    const shareById = new Map<string, number>()
    targets.forEach((r, i) => shareById.set(r.id, (base + (i < rem ? 1 : 0)) / 100))

    setStRows(all.map(r => {
      const share = shareById.get(r.id)
      if (share === undefined) return r
      const u = { ...r, row_rate_type: 'day' as const, rate_daily: formatCurrency(share.toFixed(2)), charge: share }
      if (monthlyNA) {
        // 24-hour lockout: no clocks, no OT. The flat share is the whole story.
        u.from_time = ''; u.to_time = ''
        u.total_hours = null
        u.ot_hours = '0'; u.ot_charge = null
      } else if (monthlyFrom || monthlyTo) {
        u.from_time = monthlyFrom
        u.to_time = monthlyTo
        const hrs = calcHours(monthlyFrom, monthlyTo)
        u.total_hours = hrs
        // Same OT derivation as the day-rate updateRow path: beyond what the
        // day includes = OT (was a literal 12 until 2026-09-14).
        u.ot_hours = String(Math.max(0, parseFloat(((hrs ?? 0) - includedHoursFor(u)).toFixed(2))))
      }
      if (otRate > 0) u.ot_rate = String(otRate)
      const rn = parseFloat((u.ot_rate ?? '').replace(/[^0-9.]/g, '')) || 0
      const h = parseFloat(u.ot_hours ?? '0') || 0
      u.ot_charge = h > 0 && rn > 0 ? parseFloat((h * rn).toFixed(2)) : null
      return u
    }))
    closeMonthly()
  }
  const [batchScope, setBatchScope] = useState<'all' | 'range'>('all')
  const [batchFrom, setBatchFrom] = useState('')
  const [batchTo, setBatchTo] = useState('')
  const [batchOn, setBatchOn] = useState<Record<BatchField, boolean>>({
    room: false, from: false, to: false, rate: false, ot_hours: false, ot_rate: false, staff: false, notes: false,
  })
  const [batchVals, setBatchVals] = useState({
    location: '', studio: '',
    from_time: '', to_time: '',
    rateType: 'hour' as 'hour' | 'day', rate: '',
    ot_hours: '', ot_rate: '',
    staffRole: 'engineer' as 'engineer' | 'assistant', staffName: '',
    session_info: '',
  })
  const [confirmDeleteRowId, setConfirmDeleteRowId] = useState<string | null>(null)
  const [confirmDeleteSession, setConfirmDeleteSession] = useState(false)
  // REMOVE HOLD (2026-10-07) — the pop-up, its in-flight flags, and the
  // "re-draw the calendar cards once the days are gone" latch. See
  // openRemoveHold / doRemoveHold.
  // `holdDayList` is the pop-up's list, FROZEN when it opens: the live-merge
  // keeps running underneath, and a list that shifted under someone's ticks
  // is how "these two days" becomes "every day". Non-null = the pop-up is up.
  const [holdDayList, setHoldDayList] = useState<HoldDay[] | null>(null)
  const [holdBusy, setHoldBusy] = useState(false)
  const holdBusyRef = useRef(false)
  const [holdOpening, setHoldOpening] = useState(false)
  const reprojectAfterHoldRef = useRef(false)
  // Bumped around remove_hold so a refreshFromDb whose read started BEFORE
  // the removal landed is thrown away instead of putting the days back.
  const refreshGenRef = useRef(0)
  // Non-session block (Tour/Tech/Open Hours) simple date fields
  const [blockStart, setBlockStart] = useState(booking.start_date || '')
  const [blockEnd, setBlockEnd] = useState(booking.end_date || booking.start_date || '')
  const [confirmClearEngId, setConfirmClearEngId] = useState<string | null>(null)
  // Day-card × (Eli, 2026-08-18: "no way to delete a day card on the WO").
  // Holds the date of the card awaiting its yes/no. Admin only.
  const [confirmDeleteDay, setConfirmDeleteDay] = useState<string | null>(null)
  const [pendingLockedEdits, setPendingLockedEdits] = useState<Record<string, StRow>>({})
  const [dirtyFields, setDirtyFields] = useState<Set<string>>(new Set())
  const [equipNotes, setEquipNotes] = useState<Record<string, EquipNote>>({})
  const [openNoteKey, setOpenNoteKey] = useState<string | null>(null)
  const [noteUploading, setNoteUploading] = useState(false)
  const woIdRef = useRef<string | null>(null)
  // The WO's canonical primary booking (work_orders.booking_id). The card that
  // opened the WO may be a secondary room-card; the projection must always write
  // the primary here, not whichever card was clicked.
  const primaryBookingIdRef = useRef<string>(booking.id)
  const [resolvedWoId, setResolvedWoId] = useState<string | null>(null)
  const [woMissing, setWoMissing] = useState<string | null>(null)
  // ── Studio Time view toggle (Eli, 2026-08-15 — mock docs/design-refs/runner-wo-views.html)
  // 'list' = the §16/§18 day blocks; 'cards' = one day, one card, tap → day sheet.
  // Available to everyone (same component, gating it off would be extra code);
  // only the DEFAULT differs: desktop admin defaults to list (the table is the
  // working surface), phones default to cards for 1–3 day sessions and list for
  // longer ones. null = not yet decided (rows not loaded).
  const [stView, setStView] = useState<'list' | 'cards' | null>(null)
  // The day sheet: which date's card is open for editing (card view only).
  const [daySheetDate, setDaySheetDate] = useState<string | null>(null)
  // The sheet header's status DROPDOWN (Eli, 2026-09-24): open/closed.
  const [sheetStatusOpen, setSheetStatusOpen] = useState(false)
  /**
   * THE ADD-DATES PROMPT (Eli, 2026-09-09: "we just need to be able to add
   * dates to a session. one day multidays whatever… a simple interface through
   * the ones we already have, and it adds it to the cal via a continuous
   * block, if its apart of a block").
   *
   * `+ Add Studio Time` used to append a row with an EMPTY date, and picking a
   * date already in the table — the ordinary way to "add a day" — put two rows
   * on one date, which the projection read as a second segment and drew as a
   * second overlapping calendar bar. Asking for the dates and the room BEFORE
   * the rows exist means an undated, roomless row never exists at all.
   *
   * Non-null = the prompt is open. `letter` is a LETTER and `venue` a venue
   * name, the one vocabulary the CLAUDE.md studio rule allows — same
   * `venue|letter` select as the Seed panel and the row cell. `end` equal to
   * `date` is one day; that is the default, so multi-day costs one extra field
   * and single-day costs nothing.
   */
  const [newDay, setNewDay] = useState<
    { date: string; end: string; venue: string; letter: string; err: string } | null>(null)
  // Snapshot of the open day's rows, taken when the sheet opens (and again on
  // ‹ › day changes) — the baseline the sheet's Cancel reverts to (Eli,
  // 2026-08-18: "need save/cancel on the day pop up for runner and admin").
  // Save keeps the edits in state (persisting stays with the top-bar Save /
  // the runner's Submit); Cancel restores exactly this day's rows.
  const sheetSnapRef = useRef<StRow[]>([])
  useEffect(() => {
    if (daySheetDate !== null) {
      sheetSnapRef.current = stRows
        .filter(r => (r.date || '') === daySheetDate)
        .map(r => ({ ...r }))
      // A DAY ALWAYS HAS A STAFF LINE (Eli, 2026-08-20) — and it needs NO code.
      // `studio_time_rows.eng_visible` defaults to TRUE, so every room row
      // already carries a visible staff slot; the old filters were hiding it
      // by also demanding a name or a rate, which is what made a fresh session
      // look unstaffed. The filters now ask only `eng_visible !== false`.
      //
      // Nothing is auto-created or auto-revealed here on purpose: an earlier
      // version seeded a standalone row (broke time inheritance, left junk
      // rows), and a later one flipped hidden slots back to visible — which
      // would have silently undone the × that means "no staff on this day".
      // false is a deliberate state and this code must never overturn it.
    }
    // Deliberately NOT depending on stRows: the baseline is the moment the
    // sheet opened, not every keystroke since.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [daySheetDate])
  // Which time well's preset dropdown is open (key = rowId|field).
  const [timeDDKey, setTimeDDKey] = useState<string | null>(null)
  // Swipe-between-days (Eli, 2026-08-16): touch start X, for the day sheet.
  const sheetTouchX = useRef<number | null>(null)
  // Runner submit (the day's rows → 'submitted'; see runnerSubmittable).
  const [submittingRun, setSubmittingRun] = useState(false)
  /** Row ids missing Arrived/Left when the runner pressed Submit — the gate below. */
  const [needTimes, setNeedTimes] = useState<string[] | null>(null)
  // Needs-attention photo upload (ported from the deleted runner WO page —
  // writes immediately, like the equipment note photos).
  const [naUploading, setNaUploading] = useState(false)
  const naFileRef = useRef<HTMLInputElement>(null)
  // Needs-attention strip: open/closed on admin desktop only (2026-08-18). It
  // is a single strip pinned to the bottom of the words column and it GROWS
  // ONLY WHEN IT HAS CONTENT — this flag is the manual override for adding the
  // first note. Pure UI state; mobile ignores it and always renders the field.
  const [naOpen, setNaOpen] = useState(false)
  // The two independent scroll bins on the admin-desktop numbers column
  // (2026-08-18). Days and rentals scroll separately — a multi-day session with
  // no rentals must not spend height on an empty rentals scroller, and vice
  // versa. Each ref feeds its own <ScrollHints>. Only one studio-time view
  // (list or cards) is mounted at a time, so they share stBinRef.
  const stBinRef = useRef<HTMLDivElement | null>(null)
  const rentBinRef = useRef<HTMLDivElement | null>(null)
  // Live-merge bookkeeping (Eli, 2026-08-16 — "I want EVERYTHING live").
  // Snapshots of payments/rentals as loaded; if the local state still matches
  // its snapshot the user hasn't touched that table and remote changes adopt.
  const paySnapRef = useRef<string>('')
  const rentSnapRef = useRef<string>('')
  // ── WHOLE-BUILDING BLANKET RATE (lib/woBundles) ───────────────────────────
  // One bundle per DAY (Option B — the day header owns the price). Local-first
  // like the rows: edited in state, written by save_work_order_atomic.
  const [bundles, setBundles] = useState<WoRateBundle[]>([])
  const bundlesDirtyRef = useRef(false)
  const deletedBundleIdsRef = useRef<string[]>([])
  /** Rows whose amount the pick wrote, not the runner. A pick REFILLS these
   *  (Cash → Credit Card must move $180 → $185.40); a typed amount is left
   *  alone — a runner who typed $100 meant $100. Local only, never saved. */
  const prefilledPayIdsRef = useRef<Set<string>>(new Set())
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Ref mirrors for the live-merge: the realtime channel is created once, so
  // its callbacks close over THAT render's state — reading these refs instead
  // keeps the merge honest about what is currently dirty / loading / open.
  const dirtyFieldsRef = useRef(dirtyFields)
  const openNoteKeyRef = useRef<string | null>(null)
  const loadingRef = useRef(true)
  const [siPopoverRowId, setSiPopoverRowId] = useState<string | null>(null)
  const [siPopoverText, setSiPopoverText] = useState('')
  const [siPopoverPos, setSiPopoverPos] = useState<{ top: number; left: number } | null>(null)
  // Track which rows exist in DB (vs. local-only new rows)
  // (rentIdsInDb / payIdsInDb removed — save_work_order_atomic upserts on id,
  // so the insert-vs-update split is no longer tracked client-side.)
  const equipNoteFileRef = useRef<HTMLInputElement>(null)
  const pendingNoteKey = useRef<{ key: string; equipment: string; date: string } | null>(null)
  const adminCanvasRef = useRef<HTMLCanvasElement>(null)
  const adminIsDrawingRef = useRef(false)
  const adminInitialSigRef = useRef('')
  const originalStRowsRef = useRef<StRow[]>([])
  const deletedRowsRef = useRef<StRow[]>([])

  // ── WO history (Eli, 2026-09-01 — lib/woActivity, options A + C) ───────────
  // The WO-field baseline for the save diff. Rows already have one
  // (originalStRowsRef, kept for Cancel-revert); this is its WO-fields twin.
  // Captured once, on the first non-null `wo` (the loaded record, before any
  // edit), and re-baselined after every successful save. A live-merge from the
  // other side between captures can attribute that edit to this saver — known,
  // tolerated: history is a record of saves, not a lock.
  const woSnapRef = useRef<Record<string, string> | null>(null)
  // Whether an invoice was already attached when this popup opened — drives the
  // entry's after_invoice ⚠ (the same fact billing derives as drift).
  const hadInvoiceRef = useRef(false)
  const [histOpen, setHistOpen] = useState(false)
  useEffect(() => {
    if (wo && !woSnapRef.current) woSnapRef.current = woAuditView(wo as unknown as Record<string, unknown>)
  }, [wo])

  // Map liveForm fields onto WO state — seeds WO from current booking form values on open
  function applyLiveForm(base: WO): WO {
    if (!liveForm) return base
    // lv: use live value when it is present (non-null, non-undefined, non-empty string)
    const lv = (live: string | null | undefined, fallback: string) =>
      (live !== undefined && live !== '' && live !== null) ? live : fallback
    const studioLetter = liveForm.studio ? toStudioLetter(liveForm.studio) : ''
    return {
      ...base,
      client:         lv(liveForm.client_name,    base.client),
      artist:         lv(liveForm.artist,          base.artist),
      label:          lv(liveForm.label,           base.label),
      ordered_by:     lv(liveForm.ordered_by,      base.ordered_by),
      po_number:      lv(liveForm.po,              base.po_number),
      phone:          lv(liveForm.phone,           base.phone),
      email:          lv(liveForm.email,           base.email),
      from_time:      lv(liveForm.from_time,       base.from_time),
      to_time:        lv(liveForm.to_time,         base.to_time),
      producer:       lv(liveForm.producer,        base.producer),
      engineer:       lv(liveForm.engineer_name,   base.engineer),
      second_engineer:lv(liveForm.assistant_name,  base.second_engineer),
      payment_status: liveForm.payment_type === 'billing' ? 'Billing' : liveForm.payment_type === 'COD' ? 'COD' : base.payment_status,
      food_budget:    liveForm.food_budget ?? base.food_budget,
      food_amount:    lv(liveForm.food_amount,     base.food_amount),
      invoice_number: lv(liveForm.invoice_num,     base.invoice_number),
      session_date:   lv(liveForm.start_date,      base.session_date),
      studios: base.studios.length > 0 ? base.studios : studioLetter ? [studioLetter] : [],
      // Session-level fields: prefer the WO's own value, else fall back to the booking.
      session_status: base.session_status || (booking as any).status || 'tentative',
      session_type:   base.session_type   || (booking as any).session_type || 'recording',
      client_id:      base.client_id      ?? (booking as any).client_id ?? null,
      is_srs:         base.is_srs || !!(booking as any).is_srs,
      cod_method:     base.cod_method     || (booking as any).cod_method || '',
      anr_contact_id: base.anr_contact_id ?? ((booking as any).anr_contact_id ?? null),
      anr_admin_contact_id: base.anr_admin_contact_id ?? ((booking as any).anr_admin_contact_id ?? null),
    }
  }

  useEffect(() => {
    supabase.from('engineers').select('first_name,last_name').eq('active', true).order('first_name')
      .then(({ data }) => setEngRoster((data ?? []).map((e: any) => `${e.first_name || ''} ${e.last_name || ''}`.trim()).filter(Boolean)))
  }, [])

  useEffect(() => { dirtyFieldsRef.current = dirtyFields }, [dirtyFields])
  useEffect(() => { openNoteKeyRef.current = openNoteKey }, [openNoteKey])
  useEffect(() => { loadingRef.current = loading }, [loading])

  useEffect(() => { initWO() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Push booking form edits into the WO in real time, but skip any WO field
  // the user has manually edited (those are tracked in dirtyFields).
  // dirtyFields is reset to empty on every mount, so each fresh WO open starts clean.
  useEffect(() => {
    if (!liveForm || !wo) return
    setWo(prev => {
      if (!prev) return prev
      const updates: Partial<WO> = {}
      const fieldMap: Array<[string, keyof WO]> = [
        ['client_name', 'client'],
        ['artist',       'artist'],
        ['label',        'label'],
        ['ordered_by',   'ordered_by'],
        ['po',           'po_number'],
        ['phone',        'phone'],
        ['email',        'email'],
        ['from_time',    'from_time'],
        ['to_time',      'to_time'],
        ['producer',     'producer'],
        ['engineer_name','engineer'],
        ['assistant_name','second_engineer'],
        ['food_amount',  'food_amount'],
        ['invoice_num',  'invoice_number'],
        ['start_date',   'session_date'],
      ]
      for (const [liveKey, woKey] of fieldMap) {
        const val = (liveForm as any)[liveKey]
        if (val && !dirtyFields.has(woKey)) {
          (updates as any)[woKey] = val
        }
      }
      // payment_type → payment_status requires special mapping
      if (!dirtyFields.has('payment_status')) {
        if (liveForm.payment_type === 'billing') updates.payment_status = 'Billing'
        else if (liveForm.payment_type === 'COD') updates.payment_status = 'COD'
      }
      // food_budget is boolean — don't use truthy check
      if (!dirtyFields.has('food_budget')) updates.food_budget = liveForm.food_budget
      return Object.keys(updates).length > 0 ? { ...prev, ...updates } : prev
    })
  }, [liveForm]) // eslint-disable-line react-hooks/exhaustive-deps

  // Live date range sync: when start_date or end_date changes, insert rows for new dates
  // and delete rows for removed dates, then reload stRows. Applies to both day-rate and hourly.
  useEffect(() => {
    if (!wo || !liveForm || !woIdRef.current) return
    const isDayRate = liveForm.rate_type === 'daily' || !!liveForm.rate_daily
    const newStart = liveForm.start_date
    const newEnd = liveForm.end_date || liveForm.start_date
    if (!newStart) return
    ;(async () => {
      const allDates = dateRange(newStart, newEnd)
      const { data: freshRows } = await supabase.from('studio_time_rows')
        .select('id, date').eq('work_order_id', woIdRef.current!)
      const coveredDates = new Set((freshRows ?? []).map((r: any) => r.date))
      const newDateSet = new Set(allDates)

      // Delete rows for dates no longer in range; preserve rows with blank date (manually added)
      const toDelete = (freshRows ?? []).filter((r: any) => r.date && !newDateSet.has(r.date)).map((r: any) => r.id)
      if (toDelete.length > 0) await supabase.from('studio_time_rows').delete().in('id', toDelete)

      // Insert rows for new dates. RACE-SAFE (2026-11-11): the database
      // refuses a second row for the same WO + date + room, so if two clients
      // extend the range together only one insert lands and the reload below
      // picks it up for both.
      const missing = allDates.filter(d => !coveredDates.has(d))
      if (missing.length > 0) {
        const rateRaw = isDayRate ? (liveForm.rate_daily || liveForm.rate || '') : (liveForm.rate || '')
        const rateNum = parseFloat(rateRaw.replace(/[^0-9.]/g, ''))
        const studio = liveForm.studio ? toStudioLetter(liveForm.studio) : (booking.studio ? toStudioLetter(booking.studio) : '')
        const fromTime = liveForm.from_time || booking.from_time || ''
        const toTime = liveForm.to_time || booking.to_time || ''
        await supabase.from('studio_time_rows').insert(missing.map((d, i) => ({
          work_order_id: woIdRef.current!,
          studio, date: d, session_info: '',
          from_time: fromTime, to_time: toTime,
          total_hours: isDayRate ? null : calcHours(fromTime, toTime),
          rate: rateRaw,
          rate_daily: isDayRate ? rateRaw : null,
          row_rate_type: isDayRate ? 'day' : 'hour',
          charge: isDayRate
            ? (!isNaN(rateNum) && rateNum > 0 ? rateNum : null)
            : calcCharge(calcHours(fromTime, toTime), rateRaw),
          day_count: isDayRate ? 1 : null,
          ot_rate: isDayRate ? (!isNaN(rateNum) && rateNum > 0 ? rateNum / 10 : null) : (rateNum || null),
          sort_order: coveredDates.size + i,
        })))
      }

      if (toDelete.length > 0 || missing.length > 0) {
        const { data: reloaded } = await supabase.from('studio_time_rows')
          .select('*').eq('work_order_id', woIdRef.current!).order('date')
        setStRows((reloaded ?? []).map(normalizeStRow))
      }
    })()
  }, [liveForm?.start_date, liveForm?.end_date]) // eslint-disable-line react-hooks/exhaustive-deps

  // REMOVE HOLD, second half (2026-10-07). doRemoveHold() drops the removed
  // days from stRows and sets the latch; this runs on the render AFTER that,
  // so the save below sees the days gone. The save is what re-draws the
  // calendar cards (buildBookingProjection → save_work_order_atomic) — without
  // it the bar would keep covering days the hold no longer has. It must not
  // run from doRemoveHold itself: that closure still holds the old rows, and
  // the save upserts every row it is handed — it would put the days back.
  useEffect(() => {
    if (!reprojectAfterHoldRef.current) return
    reprojectAfterHoldRef.current = false
    // The days are already gone and on the record; this only re-draws the
    // bar. If the save stops (a missing venue, a dropped connection) the work
    // order stays marked unsaved — doRemoveHold set that — so Close asks and
    // Save retries, and the person is told why the calendar still looks old.
    void handleClose(false).then(ok => {
      if (!ok) toast('The days are removed, but the calendar bar has not been redrawn yet. Fix what is flagged here and press Save.')
    })
  }, [stRows]) // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-show eng sub-rows when any row already has eng data
  useEffect(() => {
    if (!showEngRows && stRows.some(r => !!r.eng_rate)) {
      setShowEngRows(true)
    }
  }, [stRows]) // eslint-disable-line react-hooks/exhaustive-deps

  // Default Studio Time view, decided ONCE per open, after rows load.
  // RULING UPDATED 2026-08-18 (Eli, after the desktop V1 card shipped):
  // CARDS ARE THE DEFAULT EVERYWHERE for 1–3-day sessions — desktop admin
  // included ("card view default"; most sessions are one day). Longer runs
  // still open in list, where scanning 30 days as cards would be scrolling
  // punishment. The toggle overrides; this only picks the opening view.
  // (Supersedes the 2026-08-15 desktop-always-list rule.)
  useEffect(() => {
    if (loading || stView !== null) return
    const dayCount = new Set(stRows.filter(r => r.date).map(r => r.date)).size
    // ALWAYS CARDS (Eli, 2026-09-19: "let's just always default to card
    // view, I don't think list view is that helpful"). The Aug 18 rule opened
    // long runs in list; now that each card carries its own status, times,
    // staff and TBD, the card IS the day and list is the toggle for anyone
    // who wants a table. dayCount kept for the log line below.
    void dayCount
    setStView('cards')
  }, [loading]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Blanket-rate bundles: load once the WO resolves ───────────────────────
  // Separate from the rows' load paths on purpose: initWO has five of them
  // (adopt, create, reconcile, dedupe, reload) and a sixth thing to remember in
  // each is how a field goes silently missing (the computeWoTotals lesson).
  const [bundlesLoadedFor, setBundlesLoadedFor] = useState<string | null>(null)
  useEffect(() => {
    const id = wo?.id
    if (!id || bundlesLoadedFor === id) return
    let live = true
    supabase.from('wo_rate_bundles').select('*').eq('work_order_id', id).order('date')
      .then(({ data, error }) => {
        if (!live) return
        if (!dbResult('Loading blanket rates', error)) return
        setBundles((data ?? []).map(normalizeBundle))
        setBundlesLoadedFor(id)
      })
    return () => { live = false }
  }, [wo?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── THE ALLOCATION INVARIANT (lib/woBundles — read its header) ────────────
  // Every member row's charge = its pro-rata share of the day's bundle. Six
  // code paths derive a day row's charge from rate_daily and none of them know
  // about bundles — instead of guarding each, this effect re-applies the
  // allocation after ANY change to rows or bundles. allocateBundleShares
  // returns the same reference when nothing moved, so this cannot loop.
  useEffect(() => {
    if (bundles.length === 0 && !stRows.some(r => r.bundle_id)) return
    const next = allocateBundleShares(stRows, bundles)
    if (next !== stRows) setStRows(next)
  }, [stRows, bundles])

  // Real-time subscription: work_orders status updates only
  useEffect(() => {
    if (!resolvedWoId) return

    // One channel, every table the popup renders (Eli, 2026-08-16). Events
    // funnel into the debounced live-merge — see refreshFromDb for the rule.
    const woChannel = supabase
      .channel(`wo-live-${resolvedWoId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'work_orders', filter: `id=eq.${resolvedWoId}` }, () => { queueRefresh() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'studio_time_rows', filter: `work_order_id=eq.${resolvedWoId}` }, () => { queueRefresh() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'equipment_condition_rows', filter: `work_order_id=eq.${resolvedWoId}` }, () => { queueRefresh() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'equipment_condition_notes', filter: `work_order_id=eq.${resolvedWoId}` }, () => { queueRefresh() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rental_rows', filter: `work_order_id=eq.${resolvedWoId}` }, () => { queueRefresh() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_rows', filter: `work_order_id=eq.${resolvedWoId}` }, () => { queueRefresh() })
      .subscribe()

    // Phones suspend the socket when the screen locks and missed events are
    // never replayed — refresh on return to the foreground (same pattern as
    // hooks/useReloadOnReturn, inlined here because the merge is local).
    const onReturn = () => { if (document.visibilityState === 'visible') queueRefresh() }
    document.addEventListener('visibilitychange', onReturn)
    window.addEventListener('focus', onReturn)

    return () => {
      supabase.removeChannel(woChannel)
      document.removeEventListener('visibilitychange', onReturn)
      window.removeEventListener('focus', onReturn)
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current)
    }
  }, [resolvedWoId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function initWO() {
    // Resolve the WO. Prefer the card's work_order_id link (a secondary room-card
    // has no work_orders row of its own, only the shared WO), else fall back to
    // the booking_id lookup for the primary/legacy path.
    const woLink = (booking as any).work_order_id as string | null | undefined
    const { data: rows } = woLink
      ? await supabase.from('work_orders').select('*').eq('id', woLink).limit(1)
      : await supabase.from('work_orders').select('*').eq('booking_id', booking.id)
          .order('created_at', { ascending: false }).limit(1)
    let existing = rows?.[0] ?? null

    // Adopt-first; if no WO exists yet, fall back to the single canonical creator
    // (createWorkOrderForBooking) so admin has a real in-app retry path when save-time
    // WO creation failed. This popup no longer has its own create logic — it calls the
    // same function the booking-save path uses.
    if (!existing) {
      // RUNNER IS ADOPT-ONLY (standing rule since June 30, 2026). A runner never
      // creates a work order — creation is an office act at booking-save. The
      // old runner page enforced this; runner mode keeps enforcing it.
      if (runner) {
        setWoMissing('Work order not yet created — contact office.')
        setLoading(false)
        return
      }
      if (!booking.id) {
        setWoMissing('No booking selected — save the booking first.')
        setLoading(false)
        return
      }
      if (importedPast) {
        // Imported WordPress history: no WO exists and none may ever be
        // created. Open a read-only view seeded from the booking row alone —
        // readOnly (set above) hides every write control, and handleClose's
        // !readOnly guard means nothing here can reach the database.
        primaryBookingIdRef.current = booking.id
        const base = normalizeWO({})
        base.session_status = (booking as any).status || 'confirmed'
        base.session_type = (booking as any).session_type || 'recording'
        base.client = booking.client_name ?? ''
        base.artist = (booking as any).artist ?? ''
        base.label = (booking as any).label ?? ''
        base.session_date = booking.start_date ?? ''
        base.from_time = booking.from_time ?? ''
        base.to_time = booking.to_time ?? ''
        // Internal, never printed — see createWorkOrder (2026-09-30).
        base.booking_notes = (booking as any).notes ?? ''
        setWo(base)
        setLoading(false)
        return
      }
      if (!bookingShouldHaveWorkOrder(booking)) {
        // Legacy block (Tour/Tech/Open-Hours/cancelled made before the WO
        // rebuild) — no WO row exists and none should be created. Open the
        // simple block editor against the booking alone: handleBlockSave
        // already guards its work_orders write on woIdRef, so saving a
        // WO-less block works. (Step 8 — this replaced the BookingForm
        // fallback when BookingForm was deleted.)
        primaryBookingIdRef.current = booking.id
        const base = normalizeWO({})
        base.session_status = (booking as any).status || 'tour'
        base.client = booking.client_name ?? ''
        base.from_time = booking.from_time ?? ''
        base.to_time = booking.to_time ?? ''
        setWo(base)
        setLoading(false)
        return
      }
      try {
        await createWorkOrderForBooking(booking, { id: profile?.id ?? null, name: profile?.display_name || '' })
      } catch (e: any) {
        setWoMissing('Work order missing — could not be created.' + (e?.message ? ' (' + e.message + ')' : '') + ' Contact office.')
        setLoading(false)
        return
      }
      const { data: refetch } = await supabase
        .from('work_orders')
        .select('*')
        .eq('booking_id', booking.id)
        .order('created_at', { ascending: false })
        .limit(1)
      existing = refetch?.[0] ?? null
      if (!existing) {
        setWoMissing('Work order missing — contact office.')
        setLoading(false)
        return
      }
    }

    if (existing) {
      woIdRef.current = existing.id
      primaryBookingIdRef.current = existing.booking_id ?? booking.id
      setResolvedWoId(existing.id)
      // History: was an invoice already attached when we opened? (normalizeWO
      // drops the invoice columns from `wo` state, so read the raw record.)
      hadInvoiceRef.current = !!(existing as any).invoice_doc_path
      onStatusChange?.(existing.status ?? 'open')
      // Fix studios: if DB has empty array but booking has a studio, backfill from booking
      const rawStudios: string[] = existing.studios ?? []
      const studioLetter = booking.studio ? toStudioLetter(booking.studio) : ''
      const studios = rawStudios.length > 0 ? rawStudios : (studioLetter ? [studioLetter] : [])
      if (rawStudios.length === 0 && studios.length > 0) {
        await supabase.from('work_orders').update({ studios }).eq('id', existing.id)
      }
      // Fall back the session-level fields to the booking when the WO's own are
      // empty (older WOs created before these columns existed). This runs even
      // when there's no liveForm (calendar-opened), so the status bar / session
      // type / client always reflect the real session instead of opening blank.
      const base: WO = { ...normalizeWO(existing), studios }
      base.session_status = base.session_status || (booking as any).status || 'tentative'
      base.session_type = base.session_type || (booking as any).session_type || 'recording'
      base.client_id = base.client_id ?? ((booking as any).client_id ?? null)
      base.is_srs = base.is_srs || !!(booking as any).is_srs
      base.cod_method = base.cod_method || (booking as any).cod_method || ''
      base.anr_contact_id = base.anr_contact_id ?? ((booking as any).anr_contact_id || null)
      base.anr_admin_contact_id = base.anr_admin_contact_id ?? ((booking as any).anr_admin_contact_id || null)
      const seededExisting = applyLiveForm(base)
      adminInitialSigRef.current = seededExisting.signature_data ?? ''
      setWo(seededExisting)
      const [{ data: st }, { data: eq }, { data: rent }, { data: pay }, { data: eqNotes }, { data: exp }] = await Promise.all([
        supabase.from('studio_time_rows').select('*').eq('work_order_id', existing.id).order('sort_order'),
        supabase.from('equipment_condition_rows').select('*').eq('work_order_id', existing.id),
        supabase.from('rental_rows').select('*').eq('work_order_id', existing.id).order('sort_order'),
        supabase.from('payment_rows').select('*').eq('work_order_id', existing.id).order('recorded_at'),
        supabase.from('equipment_condition_notes').select('*').eq('work_order_id', existing.id),
        supabase.from('wo_expenses').select('*').eq('work_order_id', existing.id).order('sort_order'),
      ])
      setExpenses((exp ?? []) as WoExpense[])
      if (st?.length) {
        const isSingleDay = booking.start_date === booking.end_date || !booking.end_date
        const rows = st.map(normalizeStRow)
        if (isSingleDay && liveForm && (liveForm.from_time || liveForm.to_time)) {
          const r = rows[0]
          const from = r.from_time || liveForm.from_time
          const to   = r.to_time   || liveForm.to_time
          const hrs  = calcHours(from, to)
          // Day-rate rows keep their day_count-based charge; only update times for hourly rows
          rows[0] = r.day_count != null
            ? { ...r, from_time: from, to_time: to, total_hours: hrs }
            : { ...r, from_time: from, to_time: to, total_hours: hrs, charge: calcCharge(hrs, r.rate) }
        }
        // Day-rate reconciliation: always use DB as source of truth — never in-memory rows.
        // This prevents duplicates from concurrent initWO calls (e.g. WO popup remounts).
        const isDay = booking.rate_type === 'day' || (!booking.rate && !!booking.rate_daily)
        if (isDay) {
          // 1. Fresh DB read — ignore in-memory rows entirely
          const { data: freshSt } = await supabase.from('studio_time_rows')
            .select('id, date, studio, created_at')
            .eq('work_order_id', existing.id)
            .order('created_at', { ascending: true })

          // 2. NO DEDUP ANY MORE (Eli, 2026-11-11: "we shouldn't have anything
          //    built that hides things like this"). This step used to delete
          //    later copies of a date+room on every open — a silent delete that
          //    on 2026-10-29 (keyed on date alone) took Lori's staff line and
          //    a second room with it. Duplicates are now refused by the
          //    database (migration 20261111140000, one row per WO + date +
          //    room) and, should an old one exist, the day card shows a red
          //    "Duplicate row" with its own ×. Nothing is deleted on open.

          // 3. Insert rows for dates not yet in DB (any row on a date covers it)
          const allDates = dateRange(booking.start_date, booking.end_date)
          const coveredDates = new Set((freshSt ?? []).map(r => r.date).filter(Boolean))
          const missingDates = allDates.filter(d => !coveredDates.has(d))
          if (missingDates.length > 0) {
            const dayRateNum = parseFloat((booking.rate_daily ?? '').replace(/[^0-9.]/g, ''))
            // RACE-SAFE (2026-11-11): two clients opening this WO together both
            // see the same dates missing. The database now refuses the second
            // insert (unique WO + date + room); that error means the other
            // client already did it, and the reload below picks its rows up.
            await supabase.from('studio_time_rows').insert(missingDates.map((d, i) => ({
              work_order_id: existing.id,
              studio: studioLetter || toStudioLetter(booking.studio ?? ''),
              date: d, session_info: '',
              from_time: booking.from_time ?? '', to_time: booking.to_time ?? '',
              total_hours: null as number | null,
              rate: booking.rate_daily ?? '',
              rate_daily: booking.rate_daily ?? '',
              row_rate_type: 'day',
              charge: !isNaN(dayRateNum) && dayRateNum > 0 ? dayRateNum : null,
              day_count: 1,
              ot_rate: !isNaN(dayRateNum) && dayRateNum > 0 ? dayRateNum / 10 : null,
              sort_order: coveredDates.size + i,
            })))
          }

          // 4. Reload all rows fresh from DB — never merge in-memory arrays
          const { data: reloaded } = await supabase.from('studio_time_rows')
            .select('*').eq('work_order_id', existing.id).order('date')
          const reloadedRows = (reloaded ?? []).map(normalizeStRow)
          originalStRowsRef.current = reloadedRows
          setStRows(reloadedRows)
        } else {
          originalStRowsRef.current = rows
          setStRows(rows)
        }
      } else {
        // Existing WO has no studio time rows — fresh DB check before insert to prevent race-condition dupes
        const dates = dateRange(booking.start_date, booking.end_date)
        const { data: freshCheck } = await supabase.from('studio_time_rows')
          .select('date').eq('work_order_id', existing.id)
        const existingDateSet = new Set((freshCheck ?? []).map((r: any) => r.date))
        const isDay = booking.rate_type === 'day' || (!booking.rate && !!booking.rate_daily)
        const stPayloads = dates.filter(d => !existingDateSet.has(d)).map((d, i) => {
          if (isDay) {
            const dayRateNum = parseFloat((booking.rate_daily ?? '').replace(/[^0-9.]/g, ''))
            return {
              work_order_id: existing.id,
              studio: studioLetter || toStudioLetter(booking.studio ?? ''),
              date: d, session_info: '',
              from_time: booking.from_time ?? '', to_time: booking.to_time ?? '',
              total_hours: null as number | null,
              rate: booking.rate_daily ?? '',
              rate_daily: booking.rate_daily ?? '',
              row_rate_type: 'day',
              charge: !isNaN(dayRateNum) && dayRateNum > 0 ? dayRateNum : null,
              day_count: 1,
              ot_rate: !isNaN(dayRateNum) && dayRateNum > 0 ? dayRateNum / 10 : null,
              sort_order: existingDateSet.size + i,
            }
          }
          const hrs = calcHours(booking.from_time ?? '', booking.to_time ?? '')
          return {
            work_order_id: existing.id,
            studio: studioLetter || toStudioLetter(booking.studio ?? ''),
            date: d, session_info: '',
            from_time: booking.from_time ?? '', to_time: booking.to_time ?? '',
            total_hours: hrs,
            rate: booking.rate ?? '',
            row_rate_type: 'hour',
            charge: calcCharge(hrs, booking.rate ?? ''),
            ot_rate: parseFloat((booking.rate ?? '').replace(/[^0-9.]/g, '')) || null,
            sort_order: existingDateSet.size + i,
          }
        })
        if (stPayloads.length) {
          // RACE-SAFE (2026-11-11): a 23505 here means another client just
          // inserted these dates — the WO #35040 duplicate. Not an error; the
          // reload below reads what won.
          await supabase.from('studio_time_rows').insert(stPayloads)
        }
        const { data: reloaded } = await supabase.from('studio_time_rows')
          .select('*').eq('work_order_id', existing.id).order('sort_order')
        const reloadedRows2 = (reloaded ?? []).map(normalizeStRow)
        originalStRowsRef.current = reloadedRows2
        setStRows(reloadedRows2)
      }
      if (eq?.length) setEquipRows(eq as EquipRow[])
      if (eqNotes?.length) {
        const map: Record<string, EquipNote> = {}
        for (const n of eqNotes) map[`${n.equipment}||${n.date}`] = { id: n.id, note: n.note ?? '', photo_urls: n.photo_urls ?? [] }
        setEquipNotes(map)
      }
      if (rent?.length) {
        const arr = rent.map(r => ({ id: r.id, qty: String(r.qty ?? ''), item: r.item ?? '', supplier: r.supplier ?? '', dates_used: r.dates_used ?? '', rate: r.rate ?? '', charge: String(r.charge ?? '') }))
        setRentRows(arr)
        rentSnapRef.current = JSON.stringify(arr)
      }
      if (pay?.length) {
        const arr = pay.map(p => ({ id: p.id, payment_type: p.payment_type ?? '', amount: p.amount != null ? formatCurrency(String(p.amount)) : '', memo: p.memo ?? '', last_four: p.last_four ?? '', fee_amount: p.fee_amount != null ? formatCurrency(String(p.fee_amount)) : '', base: payBaseOf(p.amount, p.fee_amount), recorded_at: p.recorded_at ?? undefined }))
        setPayRows(arr)
        paySnapRef.current = JSON.stringify(arr)
      }
    }
    setLoading(false)
  }

  // ── LIVE MERGE (Eli, 2026-08-16: "I want EVERYTHING live") ────────────────
  // The popup was strictly local-first: load once, edit, one atomic save. That
  // is still the WRITE model — but the open work order now also LISTENS. When
  // the other side saves (office fixes a rate while a runner has the day sheet
  // open, or a runner submits times while the office is looking), every field
  // the local user has NOT touched updates in place. "Touched" is derived by
  // comparing local state against the load-time original, so it covers single
  // edits, batch edit and the seed panel without separate bookkeeping. Your
  // unsaved edits always win locally; everything else is the database's.
  async function refreshFromDb(): Promise<{ changed: boolean; at: string | null }> {
    const none: { changed: boolean; at: string | null } = { changed: false, at: null }
    const id = woIdRef.current
    if (!id || loadingRef.current) return none
    const gen = refreshGenRef.current
    const [{ data: woRow }, { data: st }, { data: eq }, { data: eqNotes }, { data: rent }, { data: pay }, { data: exp }] = await Promise.all([
      supabase.from('work_orders').select('*').eq('id', id).maybeSingle(),
      supabase.from('studio_time_rows').select('*').eq('work_order_id', id).order('sort_order'),
      supabase.from('equipment_condition_rows').select('*').eq('work_order_id', id),
      supabase.from('equipment_condition_notes').select('*').eq('work_order_id', id),
      supabase.from('rental_rows').select('*').eq('work_order_id', id).order('sort_order'),
      supabase.from('payment_rows').select('*').eq('work_order_id', id).order('recorded_at'),
      supabase.from('wo_expenses').select('*').eq('work_order_id', id).order('sort_order'),
    ])
    // A Remove hold landed while this read was in the air (2026-10-07): what
    // came back may still hold the removed days. Drop it — the removal's own
    // change event queues a fresh read.
    if (gen !== refreshGenRef.current) return none
    setExpenses((exp ?? []) as WoExpense[])

    // DID THE DATABASE MOVE SINCE THIS SCREEN LAST SAW IT? Rows against the
    // last baseline (what the live feed last adopted), header against its
    // updated_at. The pre-save merge reads this to know whether to say so.
    // Compared on the fields a person changes, as strings, by id — not the
    // whole row. The baseline is sometimes set from local state after a save
    // (number vs string, a computed charge), and a whole-row compare would
    // call every save "changed by someone else".
    const canon = (rows: StRow[]) => {
      const keys: (keyof StRow)[] = ['date', 'studio', 'location', 'from_time', 'to_time', 'actual_from_time', 'actual_to_time', 'no_show', 'times_tbd',
        'eng_name', 'eng_role', 'eng_rate', 'eng_from_time', 'eng_to_time', 'rate', 'rate_daily', 'row_rate_type', 'ot_hours', 'day_status', 'status', 'submitted_at', 'session_info']
      return JSON.stringify(rows.map(r => [r.id, ...keys.map(k => String((r as any)[k] ?? ''))]).sort((a, b) => a[0].localeCompare(b[0])))
    }
    const rowsMoved = canon((st ?? []).map(normalizeStRow)) !== canon(originalStRowsRef.current)
    const woAt = (woRow as any)?.updated_at ?? null
    const woMoved = lastWoUpdatedAtRef.current !== null && woAt !== null && woAt !== lastWoUpdatedAtRef.current
    lastWoUpdatedAtRef.current = woAt

    // Blanket rates: adopt remote unless this screen has touched them.
    if (!bundlesDirtyRef.current) {
      const { data: bd } = await supabase.from('wo_rate_bundles').select('*').eq('work_order_id', id).order('date')
      if (bd) setBundles(bd.map(normalizeBundle))
    }

    // WO header fields — adopt remote except the keys the user has dirtied.
    if (woRow) {
      onStatusChange?.(woRow.status ?? 'open')
      setWo(prev => {
        if (!prev) return prev
        const base: WO = normalizeWO(woRow)
        base.session_status = base.session_status || (booking as any).status || 'tentative'
        base.session_type = base.session_type || (booking as any).session_type || 'recording'
        base.client_id = base.client_id ?? ((booking as any).client_id ?? null)
        base.is_srs = base.is_srs || !!(booking as any).is_srs
        base.cod_method = base.cod_method || (booking as any).cod_method || ''
        for (const k of Object.keys(base) as (keyof WO)[]) {
          if (dirtyFieldsRef.current.has(k as string)) (base as any)[k] = prev[k]
        }
        return base
      })
    }

    // Studio time rows — per-FIELD merge against the load-time original.
    if (st) {
      const freshRows = st.map(normalizeStRow)
      const freshById: Record<string, StRow> = {}
      for (const f of freshRows) freshById[f.id] = f
      const origById: Record<string, StRow> = {}
      for (const o of originalStRowsRef.current) origById[o.id] = o
      setStRows(prev => {
        const localById: Record<string, StRow> = {}
        for (const l of prev) localById[l.id] = l
        // Fresh order leads; a row deleted remotely disappears (the office owns
        // structure) — EXCEPT rows the DB never had (locally added, unsaved).
        const merged: StRow[] = freshRows.map(f => {
          const local = localById[f.id]
          const orig = origById[f.id]
          if (!local || !orig) return f
          const m: StRow = { ...f }
          for (const k of Object.keys(f) as (keyof StRow)[]) {
            if (JSON.stringify(local[k]) !== JSON.stringify(orig[k])) (m as any)[k] = local[k]
          }
          return m
        })
        for (const l of prev) {
          if (!freshById[l.id] && !origById[l.id]) merged.push(l) // locally added, not yet saved
        }
        return merged
      })
      originalStRowsRef.current = freshRows
    }

    // Equipment — condition writes are immediate on both sides; adopt remote.
    // The note map is skipped while a note is open so typing isn't clobbered.
    if (eq) setEquipRows(eq as EquipRow[])
    if (eqNotes && !openNoteKeyRef.current) {
      const map: Record<string, EquipNote> = {}
      for (const n of eqNotes) map[`${n.equipment}||${n.date}`] = { id: n.id, note: n.note ?? '', photo_urls: n.photo_urls ?? [] }
      setEquipNotes(map)
    }

    // Rentals / payments — coarse guard: adopt remote only while the local
    // table is untouched (matches its snapshot, or is still the empty shell).
    if (rent) {
      const arr = rent.map(r => ({ id: r.id, qty: String(r.qty ?? ''), item: r.item ?? '', supplier: r.supplier ?? '', dates_used: r.dates_used ?? '', rate: r.rate ?? '', charge: String(r.charge ?? '') }))
      setRentRows(prev => {
        const untouched = rentSnapRef.current
          ? JSON.stringify(prev) === rentSnapRef.current
          : prev.every(r => !r.item && !r.charge)
        if (!untouched) return prev
        rentSnapRef.current = JSON.stringify(arr)
        return arr.length ? arr : prev
      })
    }
    if (pay) {
      const arr = pay.map(p => ({ id: p.id, payment_type: p.payment_type ?? '', amount: p.amount != null ? formatCurrency(String(p.amount)) : '', memo: p.memo ?? '', last_four: p.last_four ?? '', fee_amount: p.fee_amount != null ? formatCurrency(String(p.fee_amount)) : '', base: payBaseOf(p.amount, p.fee_amount), recorded_at: p.recorded_at ?? undefined }))
      setPayRows(prev => {
        const untouched = paySnapRef.current
          ? JSON.stringify(prev) === paySnapRef.current
          : prev.every(p => !p.payment_type && !p.amount)
        if (!untouched) return prev
        paySnapRef.current = JSON.stringify(arr)
        return arr.length ? arr : prev
      })
    }
    return { changed: rowsMoved || woMoved, at: woAt }
  }

  // Debounced trigger — a save on the other side lands as several row events
  // at once; one refresh covers them all.
  function queueRefresh() {
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current)
    refreshTimerRef.current = setTimeout(() => { refreshFromDb() }, 350)
  }
  // The pre-save merge sets state and must wait for the render that carries
  // it before the save builds its payloads (the save reads `wo` / `stRows`
  // from its closure). This resolves that wait; a timeout in handleClose
  // covers the case where the merge changed nothing on screen.
  useEffect(() => {
    if (presaveResolveRef.current) { const r = presaveResolveRef.current; presaveResolveRef.current = null; r() }
  }, [stRows, wo])
  const handleCloseRef = useRef<(close?: boolean, afterMerge?: boolean) => Promise<boolean>>(async () => false)

  // ── Admin canvas signature ──────────────────────────────────────────────────

  useEffect(() => {
    if (loading) return
    const canvas = adminCanvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.strokeStyle = sigInk(canvas)
    ctx.lineWidth = 2.5
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    if (adminInitialSigRef.current) {
      const img = new Image()
      img.onload = () => {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        // The stored copy is dark ink; show it in this screen's ink.
        sigReink(ctx, canvas.width, canvas.height, sigInk(canvas))
      }
      img.src = adminInitialSigRef.current
    }
  }, [loading])

  function getAdminCanvasPos(
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>,
    canvas: HTMLCanvasElement
  ) {
    const rect = canvas.getBoundingClientRect()
    let clientX: number, clientY: number
    if ('touches' in e && e.touches.length > 0) {
      clientX = e.touches[0].clientX; clientY = e.touches[0].clientY
    } else if ('changedTouches' in e && (e as React.TouchEvent).changedTouches.length > 0) {
      clientX = (e as React.TouchEvent).changedTouches[0].clientX
      clientY = (e as React.TouchEvent).changedTouches[0].clientY
    } else {
      clientX = (e as React.MouseEvent).clientX; clientY = (e as React.MouseEvent).clientY
    }
    return {
      x: (clientX - rect.left) * (canvas.width / rect.width),
      y: (clientY - rect.top) * (canvas.height / rect.height),
    }
  }

  function startAdminDraw(e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) {
    const canvas = adminCanvasRef.current; if (!canvas) return
    adminIsDrawingRef.current = true
    const ctx = canvas.getContext('2d')!
    ctx.strokeStyle = sigInk(canvas); ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round'
    const pos = getAdminCanvasPos(e, canvas)
    ctx.beginPath(); ctx.moveTo(pos.x, pos.y)
  }

  function continueAdminDraw(e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) {
    if (!adminIsDrawingRef.current) return
    const canvas = adminCanvasRef.current; if (!canvas) return
    const ctx = canvas.getContext('2d')!
    const pos = getAdminCanvasPos(e, canvas)
    ctx.lineTo(pos.x, pos.y); ctx.stroke()
  }

  function endAdminDraw() {
    if (!adminIsDrawingRef.current) return
    adminIsDrawingRef.current = false
    const canvas = adminCanvasRef.current; if (!canvas) return
    setDirtyFields(prev => new Set(prev).add('signature_data'))
    setWo(w => w ? { ...w, signature_data: sigDataUrl(canvas) } : w)
  }

  function clearAdminSignature() {
    const canvas = adminCanvasRef.current; if (!canvas) return
    canvas.getContext('2d')!.clearRect(0, 0, canvas.width, canvas.height)
    setDirtyFields(prev => new Set(prev).add('signature_data'))
    setWo(w => w ? { ...w, signature_data: '' } : w)
  }

  // ── Studio time row updates ─────────────────────────────────────────────────

  // ── STATUS PER DAY (Eli, 2026-09-18) ────────────────────────────────────
  // A day's EFFECTIVE status is its own day_status, else the session's. Only
  // meaningful while the session is a session (confirmed / tentative /
  // cancelled): Tour, Tech, Open Hrs and Lockout are WO-level and per-day
  // overrides are ignored under them.
  const DAY_STATUSES: readonly ['confirmed', 'tentative', 'cancelled'] = ['confirmed', 'tentative', 'cancelled']
  const perDayStatusAllowed = (sessionStatus: string) => (DAY_STATUSES as readonly string[]).includes(sessionStatus)
  function effDayStatus(r: Pick<StRow, 'day_status'>, sessionStatus: string = wo?.session_status ?? ''): string {
    return perDayStatusAllowed(sessionStatus) && r.day_status ? r.day_status : sessionStatus
  }
  /** Set every row of a date (studio rows and staff sub-rows alike) to one status. Same as the session → null. */
  function setDayStatus(date: string, status: 'confirmed' | 'tentative' | 'cancelled') {
    if (!wo || runner) return
    const value = status === wo.session_status ? null : status
    setStRows(prev => prev.map(r => r.date === date ? { ...r, day_status: value } : r))
    setDirtyFields(prev => new Set(prev).add('day_status'))
  }
  /** The bar's summary when days differ: counts per effective status, or null when they all agree. */
  const mixedSummary = (() => {
    if (!wo || !perDayStatusAllowed(wo.session_status)) return null
    const dated = stRows.filter(r => r.date && r.studio !== '')
    if (!dated.some(r => r.day_status && r.day_status !== wo.session_status)) return null
    const days = new Map<string, string>()
    for (const r of dated) if (!days.has(r.date)) days.set(r.date, effDayStatus(r))
    const counts: Record<string, number> = {}
    for (const st of days.values()) counts[st] = (counts[st] ?? 0) + 1
    return counts
  })()

  function updateStRow(id: string, updates: Partial<StRow>) {
    const row = stRows.find(r => r.id === id)
    // Typing a time is the decision — it clears Times TBD on its own (2026-09-19).
    if (('from_time' in updates && updates.from_time) || ('to_time' in updates && updates.to_time)) {
      if (row?.times_tbd && !('times_tbd' in updates)) updates = { ...updates, times_tbd: false }
    }
    // Same for No show (2026-10-05): typing Arrived or Left means they came.
    if (('actual_from_time' in updates && updates.actual_from_time) || ('actual_to_time' in updates && updates.actual_to_time)) {
      if (row?.no_show && !('no_show' in updates)) updates = { ...updates, no_show: false }
    }
    // RUNNER FIELD LOCKS (defence in depth — the inputs are also disabled).
    // A locked day is the office's; rates are the office's on every day.
    if (runner) {
      if (row?.admin_locked) return
      delete (updates as any).rate
      delete (updates as any).rate_daily
      delete (updates as any).ot_rate
      delete (updates as any).eng_rate
      delete (updates as any).row_rate_type
      if (Object.keys(updates).length === 0) return
      // ── AN HOURLY ROW HAS NO OVERTIME. EVER. ───────────────────────────
      // (Eli, 2026-09-10, WO-1121: "8 hours session booked, went 9 hours. its
      // billed as 9 hours + 1 hour of overtime so adds up to 10. OT should only
      // apply to hours past 12 for day rates only. for regular hourly it should
      // just be the number of the hours.")
      //
      // WHAT USED TO BE HERE, and why it double-billed. An hourly row derived
      // `ot_hours = actual − booked`, so a booked-8 / ran-9 session got
      // ot_hours = 1. But the hourly CHARGE is total_hours × rate, and
      // total_hours is the ACTUAL 9 — so the ninth hour was charged once in the
      // charge and again as OT. Ten hours billed for nine worked, on every
      // hourly session that ran long.
      //
      // The comment that stood here claimed the opposite — "never typed, so the
      // same hours can't be billed twice". It was reasoning about a design where
      // the charge covered the BOOKED window and OT covered the overrun. That is
      // not how the hourly charge is computed, and nobody noticed the mismatch
      // because both halves read correctly on their own.
      //
      // The rule is now simply: hourly bills the clock. An hourly row that runs
      // long bills more hours, which is what an hourly rate MEANS. Overtime is a
      // day-rate concept only — a day rate buys a 12-hour window, so hours past
      // 12 are extra (derived below, unchanged and correct).
      //
      // FORWARD-ONLY. Nothing is derived, and nothing existing is cleared
      // (Eli, 2026-09-10: "we shouldnt clear anyhting"). An hourly row edited
      // today simply never GAINS overtime; one that already carries some from
      // the old logic keeps the number it was invoiced on, because that is what
      // the client was actually billed. Correcting a sent invoice is a decision
      // for a person, not a side effect of opening a screen.
    }
    if (row?.admin_locked && !pendingLockedEdits[id]) {
      setPendingLockedEdits(p => ({ ...p, [id]: { ...row } }))
    }
    setStRows(prev => prev.map(r => {
      if (r.id !== id) return r
      const u = { ...r, ...updates }

      // Total hours always auto-calc from times (both rate types)
      if ('from_time' in updates || 'to_time' in updates || 'row_rate_type' in updates) {
        u.total_hours = calcHours(u.from_time, u.to_time)
      }

      if (u.row_rate_type === 'day') {
        // Charge = rate_daily (flat, OT is separate)
        if ('rate_daily' in updates || 'row_rate_type' in updates) {
          const rn = parseFloat((u.rate_daily ?? '').replace(/[^0-9.]/g, ''))
          u.charge = !isNaN(rn) && rn > 0 ? rn : null
          // Twin-field sync (house law, DAY_HOUR_RATIO): editing the day rate
          // rewrites the hidden hourly to day ÷ 10, so no stale hourly can
          // survive to poison a later Day→Hr toggle.
          if ('rate_daily' in updates && !isNaN(rn) && rn > 0) {
            u.rate = String(parseFloat((rn / DAY_HOUR_RATIO).toFixed(2)))
          }
          // OT rate auto-calc: the hourly equivalent (day ÷ DAY_HOUR_RATIO)
          if (!('ot_rate' in updates)) {
            u.ot_rate = rn > 0 ? String(parseFloat((rn / DAY_HOUR_RATIO).toFixed(2))) : u.ot_rate
          }
        }
        // OT hours auto-derived from times: anything past what the day rate
        // INCLUDES. Was a hard-coded 12 (WO-1076) — a day rate does not always
        // buy twelve hours, and a 9-6 day or a 4-hour event billed its overrun
        // for free.
        if ('from_time' in updates || 'to_time' in updates || 'row_rate_type' in updates || 'included_hours' in updates) {
          const actual = u.total_hours ?? 0
          u.ot_hours = String(Math.max(0, parseFloat((actual - includedHoursFor(u)).toFixed(2))))
        }
      } else {
        // Hourly: charge = total_hours × rate
        if ('total_hours' in updates || 'rate' in updates || 'from_time' in updates || 'to_time' in updates || 'row_rate_type' in updates) {
          // A NULL total_hours on an hourly row is a hole, not "no hours" — it
          // is what a day row toggled to hourly before 2026-10-28 was left
          // with (WO-1113). Fill it from the clocks on this edit, so the edit
          // itself repairs the row. Only on an edit: opening an old work order
          // still never rewrites money (CLAUDE.md).
          if (u.total_hours == null && !('total_hours' in updates)) {
            u.total_hours = calcHours(u.from_time, u.to_time)
          }
          u.charge = calcCharge(u.total_hours, u.rate)
        }
        // Twin-field sync (house law, DAY_HOUR_RATIO): editing the hourly rate
        // rewrites the hidden day rate to hourly × 10 — same anti-stale rule
        // as the day branch, other direction.
        if ('rate' in updates) {
          const rn = parseFloat((u.rate ?? '').replace(/[^0-9.]/g, ''))
          if (!isNaN(rn) && rn > 0) u.rate_daily = String(parseFloat((rn * DAY_HOUR_RATIO).toFixed(2)))
        }
        // OT rate auto-calc: same as rate
        if ('rate' in updates || 'row_rate_type' in updates) {
          if (!('ot_rate' in updates)) u.ot_rate = u.rate
        }
      }

      // OT charge = OT hrs × OT rate.
      // `included_hours` MUST be in this list. It was missing on the first cut
      // (WO-1076, 2026-09-14): typing 9 re-derived ot_hours to 1 but never
      // re-ran this, so the sheet read "OT 1h × 325/hr" next to $0.00 and the
      // day total stayed at the un-overtimed figure. Any input that can move OT
      // HOURS has to appear here too, or the hours and the money disagree.
      if ('ot_hours' in updates || 'ot_rate' in updates || 'included_hours' in updates || 'from_time' in updates || 'to_time' in updates || 'rate' in updates || 'rate_daily' in updates || 'row_rate_type' in updates) {
        const h = parseFloat(u.ot_hours ?? '0') || 0
        const rn = parseFloat((u.ot_rate ?? '').replace(/[^0-9.]/g, '')) || 0
        u.ot_charge = h > 0 && rn > 0 ? parseFloat((h * rn).toFixed(2)) : null
      }

      // Staff times FOLLOW the session times unless they were set independently.
      //
      // A staff line under a studio row is that session's engineer/assistant — the
      // two are the same record and belong together. But engineers genuinely do
      // come in before or leave after the session, so an explicitly different time
      // must survive. The test is whether the staff time still MATCHES the time the
      // session had before this edit: if it does, it was just following along and
      // should keep following. If it doesn't, someone set it deliberately — leave it.
      if ('from_time' in updates && r.from_time !== updates.from_time) {
        if (!u.eng_from_time || u.eng_from_time === r.from_time) u.eng_from_time = u.from_time
      }
      if ('to_time' in updates && r.to_time !== updates.to_time) {
        if (!u.eng_to_time || u.eng_to_time === r.to_time) u.eng_to_time = u.to_time
      }

      // Eng charge
      if ('eng_hours' in updates || 'eng_rate' in updates || 'from_time' in updates || 'to_time' in updates || 'eng_from_time' in updates || 'eng_to_time' in updates) {
        const ef = u.eng_from_time || u.from_time
        const et = u.eng_to_time   || u.to_time
        const eh = calcHours(ef, et) ?? (u.eng_hours != null ? Number(u.eng_hours) : null)
        const er = parseFloat((u.eng_rate ?? '').replace(/[^0-9.]/g, ''))
        // Write the hours back too. This block recomputed the CHARGE from the times
        // but left eng_hours stale, so a saved row could carry hours that didn't
        // match its own charge until the next reload re-derived them.
        u.eng_hours = eh
        u.eng_charge = eh != null && eh > 0 && !isNaN(er) && er > 0 ? parseFloat((eh * er).toFixed(2)) : null
      }
      return u
    }))
  }

  // Toggle a row between 'hour' and 'day' rate type, auto-deriving the companion rate
  // Rows a batch edit would touch: dated STUDIO rows only, never approved ones.
  //
  // Standalone staff rows (blank studio) are excluded — they're ad-hoc additions
  // with no room, times or rate of their own, and sweeping them up in a bulk
  // change is how you silently rewrite someone's extra assistant.
  // admin_locked rows are excluded because approved work must not move under
  // anyone; the panel reports how many it skipped rather than staying silent.
  function batchTargets(): StRow[] {
    return stRows.filter(r => {
      if (!r.date || !(r.studio || '').trim() || r.admin_locked) return false
      if (batchScope === 'range') {
        if (batchFrom && r.date < batchFrom) return false
        if (batchTo && r.date > batchTo) return false
      }
      return true
    })
  }

  function batchLockedSkipped(): number {
    return stRows.filter(r => {
      if (!r.date || !(r.studio || '').trim() || !r.admin_locked) return false
      if (batchScope === 'range') {
        if (batchFrom && r.date < batchFrom) return false
        if (batchTo && r.date > batchTo) return false
      }
      return true
    }).length
  }

  // Apply only the ticked fields. Everything routes through updateStRow so charge,
  // OT and engineer totals recalculate through the SAME path as a manual edit —
  // no second copy of the billing maths. Local-first, so Cancel still reverts.
  function applyBatch() {
    const targets = batchTargets()
    if (targets.length === 0) { setBatchOpen(false); return }
    const patch: Partial<StRow> = {}
    if (batchOn.room && batchVals.studio) {
      patch.studio = batchVals.studio
      // location travels with studio or the two disagree; '' means "booking's venue".
      patch.location = batchVals.location === (booking.location || '') ? '' : batchVals.location
    }
    if (batchOn.from) patch.from_time = batchVals.from_time
    if (batchOn.to) patch.to_time = batchVals.to_time
    if (batchOn.rate) {
      patch.row_rate_type = batchVals.rateType
      // Both twins, always (house law DAY_HOUR_RATIO) — a batch that wrote one
      // side left the other stale, which is exactly the toggle glitch.
      const rn = parseFloat((batchVals.rate || '').replace(/[^0-9.]/g, '')) || 0
      if (batchVals.rateType === 'day') {
        patch.rate_daily = batchVals.rate
        if (rn > 0) patch.rate = String(parseFloat((rn / DAY_HOUR_RATIO).toFixed(2)))
      } else {
        patch.rate = batchVals.rate
        if (rn > 0) patch.rate_daily = String(parseFloat((rn * DAY_HOUR_RATIO).toFixed(2)))
      }
    }
    if (batchOn.ot_hours) patch.ot_hours = batchVals.ot_hours
    if (batchOn.ot_rate) patch.ot_rate = batchVals.ot_rate
    if (batchOn.notes) patch.session_info = oneLine(batchVals.session_info)
    if (batchOn.staff) {
      // One row carries ONE staffer + role, so this SETS that line (overwriting
      // whatever role/person it held) rather than adding a second person. Both an
      // engineer and an assistant on the same day needs a standalone staff row —
      // that's an add, not an edit, so it stays out of batch.
      patch.eng_name = batchVals.staffName.trim() || null
      patch.eng_role = batchVals.staffRole
      patch.eng_visible = !!batchVals.staffName.trim()
    }
    if (Object.keys(patch).length === 0) { setBatchOpen(false); return }
    for (const r of targets) updateStRow(r.id, patch)
    setBatchOpen(false)
    setBatchOn({ room: false, from: false, to: false, rate: false, ot_hours: false, ot_rate: false, staff: false, notes: false })
  }

  /** A BLANK row's room pick fills its rate from room_rates — the third of
   *  the three places the table reads (Add-dates, Seed, here). A row that
   *  already has a rate keeps it whatever room it moves to. */
  function rateFillFor(r: StRow, venue: string, letter: string): Partial<StRow> {
    if ((r.rate || '').trim() || (r.rate_daily || '').trim()) return {}
    const t = dayRateFor(roomRates, venue, letter)
    if (!t) return {}
    return { rate_daily: String(t), rate: String(hourlyFromDay(t)), ot_rate: String(hourlyFromDay(t)) }
  }

  // ── BLANKET RATE: the day header owns the price (Option B, lib/woBundles) ─
  /** Turn a day's rooms into one whole-building price, or back to rack. */
  function setDayBundle(date: string, on: boolean) {
    bundlesDirtyRef.current = true
    if (on) {
      if (bundles.some(b => b.date === date)) return
      // Hourly rooms on this day become day rows — a bundle is a DAY price,
      // and rack (rate_daily) is the allocation basis. Same pure ×10
      // conversion as the row's own Day/Hr toggle (house rate law).
      setStRows(prev => prev.map(r => {
        if (r.date !== date || !(r.studio || '').trim() || r.row_rate_type === 'day') return r
        const hr = parseFloat((r.rate || '').replace(/[^0-9.]/g, '')) || 0
        const daily = hr > 0 ? parseFloat((hr * DAY_HOUR_RATIO).toFixed(2)) : 0
        return {
          ...r,
          row_rate_type: 'day' as const,
          rate_daily: daily > 0 ? String(daily) : r.rate_daily,
          ot_rate: hr > 0 ? String(hr) : r.ot_rate,
          ot_hours: String(Math.max(0, parseFloat(((calcHours(r.from_time, r.to_time) ?? 0) - includedHoursFor(r)).toFixed(2)))),
        }
      }))
      // Membership + shares are the allocation effect's job — it runs on the
      // next render and writes every member's charge.
      setBundles(prev => [...prev, { id: crypto.randomUUID(), work_order_id: wo?.id ?? '', date, amount: '', ot_amount: '', label: '', ot_rate: '', covered_hours: '', ot_hours: '' }])
    } else {
      const b = bundles.find(x => x.date === date)
      if (!b) return
      deletedBundleIdsRef.current.push(b.id)
      setBundles(prev => prev.filter(x => x.id !== b.id))
      // Members return to RACK — charge = rate_daily, like any day row. Rack
      // was never overwritten (that is the point of keeping it), so nothing
      // is lost by turning a bundle off.
      setStRows(prev => prev.map(r => {
        if (r.bundle_id !== b.id) return r
        const rack = parseFloat((r.rate_daily || '').replace(/[^0-9.]/g, '')) || 0
        // OT goes back to the clock rule (past included hours, at ot_rate).
        const otHrs = Math.max(0, parseFloat(((calcHours(r.from_time, r.to_time) ?? 0) - includedHoursFor(r)).toFixed(2)))
        const otRate = parseFloat((r.ot_rate || '').replace(/[^0-9.]/g, '')) || 0
        return { ...r, bundle_id: null, charge: rack > 0 ? rack : null, ot_hours: String(otHrs), ot_charge: otHrs > 0 && otRate > 0 ? parseFloat((otHrs * otRate).toFixed(2)) : null }
      }))
    }
  }
  function setBundleAmount(id: string, amount: string) {
    bundlesDirtyRef.current = true
    setBundles(prev => prev.map(b => b.id === id ? { ...b, amount } : b))
  }
  function setBundleOt(id: string, ot_amount: string) {
    bundlesDirtyRef.current = true
    setBundles(prev => prev.map(b => b.id === id ? { ...b, ot_amount } : b))
  }
  /** Blanket OT by the hour (2026-11-05): rate, covered hours, OT-hours override. */
  function setBundleField(id: string, patch: Partial<Pick<WoRateBundle, 'ot_rate' | 'covered_hours' | 'ot_hours'>>) {
    bundlesDirtyRef.current = true
    setBundles(prev => prev.map(b => b.id === id ? { ...b, ...patch } : b))
  }
  /** One price for every day of the session (Eli, 2026-09-14: a 5-day blanket
   *  should not mean typing the price five times). Creates a bundle on every
   *  dated day that lacks one and copies this day's rate + OT onto all. */
  function applyBundleToAllDays(from: WoRateBundle) {
    bundlesDirtyRef.current = true
    const dates = Array.from(new Set(stRows.filter(r => r.date && (r.studio || '').trim()).map(r => r.date)))
    // Hourly rooms on those days become day rows, same conversion as setDayBundle.
    setStRows(prev => prev.map(r => {
      if (!dates.includes(r.date) || !(r.studio || '').trim() || r.row_rate_type === 'day') return r
      const hr = parseFloat((r.rate || '').replace(/[^0-9.]/g, '')) || 0
      const daily = hr > 0 ? parseFloat((hr * DAY_HOUR_RATIO).toFixed(2)) : 0
      return { ...r, row_rate_type: 'day' as const, rate_daily: daily > 0 ? String(daily) : r.rate_daily, ot_rate: hr > 0 ? String(hr) : r.ot_rate }
    }))
    setBundles(prev => {
      // OT rate + covered hours carry; a typed OT-hours override does not
      // (each day's overrun is its own).
      const carry = { amount: from.amount, ot_rate: from.ot_rate, covered_hours: from.covered_hours }
      const next = prev.map(b => ({ ...b, ...carry, ot_amount: from.ot_rate ? b.ot_amount : from.ot_amount }))
      for (const d of dates) {
        if (!next.some(b => b.date === d)) next.push({ id: crypto.randomUUID(), work_order_id: wo?.id ?? '', date: d, ...carry, ot_amount: from.ot_rate ? '' : from.ot_amount, label: from.label, ot_hours: '' })
      }
      return next
    })
  }

  function toggleRowRateType(id: string) {
    setStRows(prev => prev.map(r => {
      if (r.id !== id) return r
      if (r.row_rate_type === 'hour') {
        // Hour → Day: rate_daily = rate × DAY_HOUR_RATIO, ALWAYS (Eli,
        // 2026-08-26: "day rate is always 10× hr, across the board"). The old
        // keep-if-manually-overridden heuristic is gone — it couldn't tell a
        // deliberate special rate from a stale leftover, and stale leftovers
        // are how $750/day became $750/hr on a toggle. A special deal is typed
        // AFTER toggling; the toggle itself is always the pure conversion.
        const rateNum = parseFloat(r.rate.replace(/[^0-9.]/g, '')) || 0
        const finalDaily = rateNum > 0 ? String(parseFloat((rateNum * DAY_HOUR_RATIO).toFixed(2))) : r.rate_daily
        const dailyNum = parseFloat(finalDaily.replace(/[^0-9.]/g, '')) || 0
        // Day-row OT rate is the hourly equivalent — which IS the rate we came
        // from, so carry it (or derive from the new daily when rate was blank).
        const otRate = rateNum > 0 ? String(rateNum) : (dailyNum > 0 ? String(parseFloat((dailyNum / DAY_HOUR_RATIO).toFixed(2))) : '')
        const otRateNum = parseFloat(otRate.replace(/[^0-9.]/g, '')) || 0
        const actual = calcHours(r.from_time, r.to_time) ?? 0
        const otHrs = Math.max(0, parseFloat((actual - includedHoursFor(r)).toFixed(2)))
        return {
          ...r,
          row_rate_type: 'day' as const,
          rate_daily: finalDaily,
          charge: dailyNum > 0 ? dailyNum : null,
          ot_hours: String(otHrs),
          ot_rate: otRate,
          ot_charge: otHrs > 0 && otRateNum > 0 ? parseFloat((otHrs * otRateNum).toFixed(2)) : null,
        }
      } else {
        // Day → Hour: rate = rate_daily ÷ DAY_HOUR_RATIO, ALWAYS — same law,
        // same reason. No heuristic.
        const dailyNum = parseFloat(r.rate_daily.replace(/[^0-9.]/g, '')) || 0
        const finalRate = dailyNum > 0 ? String(parseFloat((dailyNum / DAY_HOUR_RATIO).toFixed(2))) : r.rate
        const finalRateNum = parseFloat(finalRate.replace(/[^0-9.]/g, '')) || 0
        const hrs = r.total_hours ?? calcHours(r.from_time, r.to_time) ?? null
        return {
          ...r,
          row_rate_type: 'hour' as const,
          rate: finalRate,
          // WRITE THE HOURS BACK (WO-1113, 2026-10-28). A day row carries
          // total_hours NULL; this branch derived hrs for the charge below but
          // left the NULL on the row, so the next rate edit or reload priced
          // the day as NULL × $375 = $0. An hourly row's hours are its money.
          total_hours: hrs,
          charge: hrs != null && hrs > 0 && finalRateNum > 0 ? parseFloat((hrs * finalRateNum).toFixed(2)) : null,
          ot_hours: '0',
          ot_charge: null,
        }
      }
    }))
  }

  // ── Equipment condition ────────────────────────────────────────────────────

  /**
   * ONE PILL, TAPPED (RULING 2026-08-13, spec §18 — REVISED 2026-08-20).
   *
   *   blank → OK → Not OK → blank → …
   *
   * The cycle now RETURNS TO BLANK. The original rule was that blank means
   * "nobody has answered yet" and a tap must not be able to destroy that. Real
   * use overruled it (Eli: "my staff is just clicking everything… need to be
   * able to zero it out if it gets touched before a session"): a day that was
   * tapped through by accident before the session had no way back to
   * unanswered, so "checked and fine" became the lie instead. An honest
   * unanswered state you can restore beats one nobody can correct.
   *
   * Both surfaces (runner + admin) get this — the runner is the likeliest
   * person to fat-finger a pill mid-load-in. Clearing a Not OK leaves its note
   * row in place; re-flagging the item shows the note again rather than
   * silently losing what someone wrote.
   */
  function cycleEquip(equipment: string, date: string) {
    const existing = equipRows.find(r => r.equipment === equipment && r.date === date)
    const next = existing?.condition === 'ok' ? 'not_ok'
      : existing?.condition === 'not_ok' ? null
      : 'ok'
    return setEquipCondition(equipment, date, next)
  }

  async function setEquipCondition(equipment: string, date: string, nextCond: 'ok' | 'not_ok' | null) {
    const key = `${equipment}||${date}`
    const existing = equipRows.find(r => r.equipment === equipment && r.date === date)

    // CREATE THE ROW IF IT ISN'T THERE (fix, 2026-08-13). Equipment rows are
    // seeded once, at work-order creation, for the dates the booking had THEN.
    // Add a day in the Studio Time table afterwards — which is normal, sessions
    // run long — and that day's cells had no row behind them, so the OK / ✗
    // buttons were gated on `row &&` and silently did nothing. Only the first
    // day worked, which is exactly what Eli saw.
    //
    // The column exists for the day because the table renders one per session
    // date; the ROW just hadn't been created. So create it on first tap.
    if (!existing) {
      if (!woIdRef.current) return
      const { data, error } = await supabase
        .from('equipment_condition_rows')
        .insert({ work_order_id: woIdRef.current, equipment, date, condition: nextCond })
        .select()
        .limit(1)
      if (!dbResult('Saving equipment condition', error)) return
      const created = data?.[0]
      if (created) setEquipRows(prev => [...prev, created as any])
    } else {
      // Was an unchecked write — a failure here left the screen showing a
      // condition the database never got (CLAUDE.md: every important write goes
      // through dbResult).
      const { error } = await supabase
        .from('equipment_condition_rows')
        .update({ condition: nextCond })
        .eq('id', existing.id)
      if (!dbResult('Saving equipment condition', error)) return
      setEquipRows(prev => prev.map(r => r.id === existing.id ? { ...r, condition: nextCond } : r))
    }

    if (nextCond === 'not_ok') setOpenNoteKey(key)
    else setOpenNoteKey(prev => prev === key ? null : prev)
  }

  async function upsertEquipNote(key: string, equipment: string, date: string, updates: { note?: string; photo_urls?: string[] }) {
    const woId = woIdRef.current
    if (!woId) return
    const current = equipNotes[key]
    const merged = { note: current?.note ?? '', photo_urls: current?.photo_urls ?? [], ...updates }
    if (current?.id) {
      await supabase.from('equipment_condition_notes').update({ ...updates, updated_at: new Date().toISOString() }).eq('id', current.id)
      setEquipNotes(prev => ({ ...prev, [key]: { ...prev[key], ...updates } }))
    } else {
      const { data } = await supabase.from('equipment_condition_notes').insert({
        work_order_id: woId, equipment, date, note: merged.note, photo_urls: merged.photo_urls,
      }).select('id').single()
      if (data) setEquipNotes(prev => ({ ...prev, [key]: { id: data.id, note: merged.note, photo_urls: merged.photo_urls } }))
    }
  }

  async function uploadEquipNotePhoto(file: File) {
    const pending = pendingNoteKey.current
    if (!pending || !woIdRef.current) return
    setNoteUploading(true)
    const ext = file.name.split('.').pop() ?? 'jpg'
    const path = `equip-notes/${woIdRef.current}/${pending.equipment.toLowerCase()}_${pending.date}_${Date.now()}.${ext}`
    const { data, error } = await supabase.storage.from('checklist-photos').upload(path, file, { upsert: true })
    if (!error && data) {
      // Store the storage PATH — checklist-photos is private; reads sign on demand.
      const currentPhotos = equipNotes[pending.key]?.photo_urls ?? []
      await upsertEquipNote(pending.key, pending.equipment, pending.date, { photo_urls: [...currentPhotos, data.path] })
    }
    setNoteUploading(false)
    if (equipNoteFileRef.current) equipNoteFileRef.current.value = ''
    pendingNoteKey.current = null
  }

  // ── Food-budget expenses (immediate writes — equip-note pattern) ──────────

  async function addExpense() {
    if (!woIdRef.current) return
    const maxSort = expenses.reduce((m, e) => Math.max(m, e.sort_order), 0)
    // opsToday: a 1 AM food run belongs to the shift's night, which is what
    // the paper sheet's date column always meant (2026-09-01 midnight pass).
    const today = opsToday()
    const { data, error } = await supabase.from('wo_expenses').insert({
      work_order_id: woIdRef.current,
      // Prefill the sheet's short date (10/14) — the paper's habit.
      date: `${parseInt(today.slice(5, 7))}/${parseInt(today.slice(8, 10))}`,
      place: '', amount: '', sort_order: maxSort + 1,
    }).select().single()
    if (!dbResult('Adding expense', error) || !data) return
    setExpenses(prev => [...prev, data as WoExpense])
  }

  /** Local-state edit; the DB write happens on blur via saveExpense. */
  function editExpense(id: string, patch: Partial<WoExpense>) {
    setExpenses(prev => prev.map(e => e.id === id ? { ...e, ...patch } : e))
  }

  async function saveExpense(id: string) {
    const e = expenses.find(x => x.id === id)
    if (!e) return
    const { error } = await supabase.from('wo_expenses')
      .update({ date: e.date, place: e.place, amount: e.amount })
      .eq('id', id)
    dbResult('Saving expense', error)
  }

  async function deleteExpense(id: string) {
    if (!window.confirm('Delete this expense?')) return
    const { error } = await supabase.from('wo_expenses').delete().eq('id', id)
    if (!dbResult('Deleting expense', error)) return
    setExpenses(prev => prev.filter(e => e.id !== id))
  }

  async function uploadReceipt(file: File) {
    const id = pendingExpenseId.current
    if (!id || !woIdRef.current) return
    setRcptUploading(id)
    // NORMALISED BEFORE UPLOAD (2026-10-26): every image becomes a JPEG (HEIC
    // included — detected by its bytes, so a renamed HEIC is caught too), a
    // PDF stays a PDF. See lib/receiptFile.ts.
    let norm: Awaited<ReturnType<typeof normaliseReceipt>>
    try {
      norm = await normaliseReceipt(file)
    } catch (err: any) {
      toast(`That file couldn't be read as a photo or PDF (${err?.message ?? 'unknown format'}). Try a screenshot of the receipt.`, 'error')
      setRcptUploading(null)
      if (expenseFileRef.current) expenseFileRef.current.value = ''
      pendingExpenseId.current = null
      return
    }
    const path = `wo-receipts/${woIdRef.current}/${id}_${Date.now()}.${norm.ext}`
    const { data, error } = await supabase.storage.from('checklist-photos').upload(path, norm.blob, { upsert: true, contentType: norm.contentType })
    if (dbResult('Uploading receipt', error) && data) {
      const { error: updErr } = await supabase.from('wo_expenses').update({ receipt_path: data.path }).eq('id', id)
      if (dbResult('Saving receipt', updErr)) {
        setExpenses(prev => prev.map(e => e.id === id ? { ...e, receipt_path: data.path } : e))
      }
    }
    setRcptUploading(null)
    if (expenseFileRef.current) expenseFileRef.current.value = ''
    pendingExpenseId.current = null
  }

  async function viewReceipt(path: string, expenseId: string) {
    const url = await signedPhotoUrl(path)
    if (url) setReceiptPreview({ url, path, expenseId, pdf: isPdfPath(path) })
    else toast('Could not open that receipt.', 'error')
  }

  /** Clear the receipt from an expense line; the line itself stays. */
  async function removeReceipt(expenseId: string) {
    if (!window.confirm('Remove this receipt? The expense line stays.')) return
    const { error } = await supabase.from('wo_expenses').update({ receipt_path: null }).eq('id', expenseId)
    if (!dbResult('Removing receipt', error)) return
    setExpenses(prev => prev.map(e => e.id === expenseId ? { ...e, receipt_path: null } : e))
    setReceiptPreview(null)
  }

  function replaceReceipt(expenseId: string) {
    setReceiptPreview(null)
    pendingExpenseId.current = expenseId
    expenseFileRef.current?.click()
  }

  // Sign a thumbnail URL for every attached receipt while the panel is open.
  // Keyed by PATH, so a replaced receipt (new path) signs fresh and nothing
  // ever shows a stale photo. Signed URLs outlive any realistic panel session.
  useEffect(() => {
    if (!showExpenses) return
    let alive = true
    const missing = expenses.filter(e => e.receipt_path && !rcptThumbs[e.receipt_path])
    if (missing.length === 0) return
    ;(async () => {
      for (const e of missing) {
        const url = await signedPhotoUrl(e.receipt_path!)
        if (!alive) return
        if (url) setRcptThumbs(prev => ({ ...prev, [e.receipt_path!]: url }))
      }
    })()
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showExpenses, expenses])

  /**
   * WHAT A DAY RATE BUYS, IN HOURS, when nobody has said otherwise.
   * The normal Paramount lockout. Overridable per day since 2026-09-14 — see
   * includedHoursFor and migration 20260914120000.
   */

  /**
   * Hours THIS day's rate includes before overtime starts. The single source —
   * the OT derivation, the "agreed with client" line and the day sheet all read
   * it, so they cannot disagree about what the client actually agreed to.
   *
   * Was a hard-coded 12 in two places (WO-1076): a 9-6 day billed its tenth
   * hour free, and the sheet's 'Agreed with client: 12h lockout' was a literal
   * string that never read anything.
   */
  // (includedHoursFor is module-level now — see above normalizeStRow. It was
  //  inside the component, which is why the LOAD path, the monthly split and
  //  the Day/Hr toggle could not reach it and kept their hard-coded 12.)

  // ── Add studio time row ────────────────────────────────────────────────────

  /**
   * Create studio-time rows for a LIST OF DATES (Eli, 2026-09-09: "we just need
   * to be able to add dates to a session. one day multidays whatever").
   *
   * One call, one setStRows — not addStRow in a loop. `sort_order` is derived
   * from `stRows`, and setState batches, so a loop would hand every row of a
   * five-day add the SAME sort_order and they would come back in arbitrary
   * order after a reload.
   *
   * Everything except date and room is inherited from the last studio row, so
   * the session's times, rate and rate type carry forward. Inherit from the
   * last STUDIO row specifically — a standalone staff row has studio '' (the
   * eng-row encoding), and inheriting that would turn these into engineer rows.
   */
  function addStRows(dates: string[], opts?: { studio?: string; location?: string; blankTimes?: boolean }) {
    if (!dates.length) return
    const maxOrder = stRows.reduce((max, r) => Math.max(max, r.sort_order ?? -1), -1)
    const lastStudioRow = [...stRows].reverse().find(r => !!r.studio)
    const last = lastStudioRow ?? ([...stRows].reverse().find(r => !!(r.studio || r.date)) ?? stRows[stRows.length - 1])
    const rowRateType = last?.row_rate_type || 'hour'
    // A SECOND ROW ON THE SAME DAY (Eli, 2026-11-11: "2 4-hour sessions in
    // one day in one room") starts with blank times — copying the first
    // row's start would make it an identical row, which the database now
    // refuses (one row per WO + date + room + start time).
    const fromTime = opts?.blankTimes ? '' : (last?.from_time || '')
    const toTime = opts?.blankTimes ? '' : (last?.to_time || '')

    // WHAT CARRIES OVER DEPENDS ON WHAT IS BEING ADDED (Eli, 2026-09-14, on
    // WO-1076). Times and rate type always copy. The RATE copies only when it
    // is the SAME ROOM — another day of Studio A is the same deal; Studio B
    // added beside Studio A is not, and B inheriting A's $3,150 skewed every
    // blanket share (the allocation weights by this number). A different
    // room starts with no rate and the warm "rate?" nudge. (room_rates, ruling
    // 7, is the real answer — the right rate by default, no typing.)
    const sameRoom = !opts?.studio || !lastStudioRow || toStudioLetter(opts.studio) === lastStudioRow.studio
    // A DIFFERENT room arrives at ITS OWN rack rate from room_rates (table,
    // 2026-09-14) — the one of three places the table fills a rate. No row
    // for it in the table → blank + the warm "rate?" nudge, as before.
    const tableDay = sameRoom ? null : dayRateFor(roomRates, opts?.location || booking.location, opts?.studio)
    const rateStr = sameRoom ? (last?.rate || '') : (tableDay ? String(hourlyFromDay(tableDay)) : '')
    const rateDailyStr = sameRoom ? (last?.rate_daily || '') : (tableDay ? String(tableDay) : '')
    // STAFF copies only onto a NEW DAY. A room added to a day that already
    // has one is joining a day that is already staffed — copying the staff
    // line made "2ND Wyatt Sayre" appear twice on one card.
    const haveDay = new Set(stRows.filter(r => !!r.studio).map(r => r.date))

    let totalHours: number | null = null
    let charge: number | null = null
    if (rowRateType === 'hour') {
      totalHours = calcHours(fromTime, toTime)
      const rateNum = parseFloat(rateStr.replace(/[^0-9.]/g, ''))
      charge = totalHours != null && !isNaN(rateNum) && rateNum > 0
        ? parseFloat((totalHours * rateNum).toFixed(2)) : null
    } else {
      const rateNum = parseFloat((rateDailyStr || rateStr).replace(/[^0-9.]/g, ''))
      charge = !isNaN(rateNum) && rateNum > 0 ? rateNum : null
    }

    // A studio-time row must never carry studio '' (that's an eng row):
    // the picked room → last studio row → booking's room → 'A'.
    // toStudioLetter even on a value the prompt already produced as a letter:
    // it is the one door into the letter form (CLAUDE.md), and a door with an
    // exception is not a door.
    const studio = opts?.studio
      ? toStudioLetter(opts.studio)
      : (lastStudioRow?.studio || (booking.studio ? toStudioLetter(booking.studio) : 'A'))
    const location = opts?.location ?? (lastStudioRow?.location || booking.location || '')

    const rows: StRow[] = dates.map((date, i): StRow => ({
      id: crypto.randomUUID(),
      studio,
      location,
      eng_name: haveDay.has(date) ? '' : (last?.eng_name || ''),
      date,
      session_info: '',
      from_time: fromTime,
      to_time: toTime,
      total_hours: totalHours,
      rate: rateStr,
      rate_daily: rateDailyStr || '',
      row_rate_type: rowRateType,
      ot_rate: sameRoom ? (last?.ot_rate || '') : (tableDay ? String(hourlyFromDay(tableDay)) : ''),
      ot_hours: '0',
      ot_charge: null,
      // Inherit the day's agreement from the row above — a 4-hour event booked
      // across three days is three rows of the same deal, not one exception and
      // two accidents.
      included_hours: last?.included_hours || '',
      // Joins the day's bundle, if there is one, via the allocation effect.
      bundle_id: null,
      charge,
      sort_order: maxOrder + 1 + i,
      day_count: null,
      eng_hours: null,
      eng_rate: '',
      eng_charge: null,
      // Staff times MIRROR the session times on creation (RULING 2026-08-10).
      // They stay editable for the genuine cases where an engineer's shift
      // differs, and the follow-unless-set-independently rule above keeps them
      // in step until someone deliberately changes one. These used to start
      // blank, which is how rows reached billing with no staff hours at all —
      // the seed path (lib/seedStudioTimeRows) always filled them, so only rows
      // added by hand after WO creation had the gap.
      eng_from_time: fromTime,
      eng_to_time: toTime,
      actual_from_time: '',
      actual_to_time: '',
      no_show: false,
      admin_checked: false,
      admin_locked: false,
      // A second room on an already-staffed day carries no staff line.
      eng_visible: !haveDay.has(date),
      // Follow the row above (so a session staffed with an engineer keeps adding
      // engineers), otherwise fall back to assistant.
      eng_role: last?.eng_role || 'assistant',
      status: 'in_progress', submitted_by_name: null, submitted_at: null, submitted_for_runner: false, times_tbd: false, day_status: null,
    }))

    setStRows(prev => [...prev, ...rows])
    if (last?.eng_rate || (last?.eng_hours ?? 0) > 0) setShowEngRows(true)
  }

  /**
   * Open the add-dates prompt, pre-filled with the obvious answer: the room the
   * session is already in, on the day AFTER its last dated row, ending the same
   * day. Adding to a session almost always means continuing it, and a default
   * that is usually right is the difference between two taps and six.
   *
   * Deliberately NOT defaulted to a blank date. A blank date is the state this
   * whole change exists to abolish.
   */
  function openAddDay() {
    const lastStudioRow = [...stRows].reverse().find(r => !!r.studio)
    const dated = stRows.map(r => r.date || '').filter(Boolean).sort()
    const lastDate = dated[dated.length - 1] || booking.start_date || getLocalToday()
    const next = new Date(lastDate + 'T12:00:00')
    next.setDate(next.getDate() + 1)
    const iso = next.toISOString().slice(0, 10)
    const venue = lastStudioRow?.location || booking.location || ''
    const letter = toStudioLetter(lastStudioRow?.studio || booking.studio || '')
    setNewDay({ date: iso, end: iso, venue, letter, err: '' })
  }

  /**
   * Create the dates and hand over to the day sheet — the card's own editing
   * surface, where times, rate and the staff line (1ST/2ND, already on every
   * room row via `eng_visible`) get filled in. Eli, 2026-09-09: "keep the same
   * card design… the card always has the option for assistant or engineer." So
   * there is nothing new to build for staff, and no separate + Add Engineer /
   * + Add Assistant buttons: the card has always carried both.
   *
   * ONE ROW PER DAY IS WHAT MAKES THE CALENDAR BAR CONTINUOUS. Eli, 2026-09-09:
   * "it adds it to the cal via a continuous block, if its apart of a block."
   * buildBookingProjection walks the dated rows and extends a segment while the
   * room, the venue and `isNextDay` all hold — so days that touch an existing
   * run in the same room fold into that run and the calendar draws ONE bar. A
   * gap, or a different room, correctly starts a second card. Nothing here has
   * to know about blocks; filling the days in is the whole mechanism.
   *
   * List view does NOT open the sheet — the rows are simply there in the table,
   * dated and roomed, which is what a table user asked for.
   */
  async function confirmAddDay() {
    if (!newDay || !newDay.date || !newDay.letter) return
    // ADDING A DAY TO A COMPLETED WORK ORDER REOPENS IT (Eli, 2026-11-12,
    // WO-1510: "the session extended and we reopened it to add a day. it
    // should be in progress"). A completed WO with a new day is not complete;
    // make that the act instead of trusting someone to press Reopen first.
    // Same stamp, same invoice detach as the Reopen button; office only.
    if (wo && wo.status === 'completed' && !runner && woIdRef.current) {
      if (!window.confirm('This work order is completed. Adding a day reopens it: it goes back to In progress and any attached invoice is removed. Continue?')) return
      const now = new Date().toISOString()
      const { error } = await supabase.from('work_orders').update({
        status: 'open', admin_approved_at: null, completed_by_name: null,
        reopened_at: now, reopened_by_name: (profile?.display_name || '').trim() || null,
      }).eq('id', woIdRef.current)
      if (!dbResult('Reopening work order', error)) return
      await detachOnReopen()
      setWo(prev => prev ? { ...prev, status: 'open' } : prev)
      onStatusChange?.('open')
    }
    // End before start is a mistyped end, not a request for nothing. Treat it
    // as a single day rather than silently adding zero rows and looking broken.
    const end = newDay.end && newDay.end >= newDay.date ? newDay.end : newDay.date

    let wanted: string[]
    try {
      // dateRange THROWS past MAX_DATE_RANGE_DAYS rather than building 73,000
      // dates and locking the tab (the seeder hang, 2026-09-09). Its message
      // names the likely typo, so show it rather than a generic failure.
      wanted = dateRange(newDay.date, end)
    } catch (e: any) {
      setNewDay(d => (d ? { ...d, err: e?.message || 'That date range is too long.' } : d))
      return
    }

    const letter = newDay.letter
    // Skip days this room already has. A duplicate row is not a data error —
    // the projection folds same-day rows into one segment — but it IS noise on
    // the card and in the table, and "add Mon–Fri to a session that already has
    // Mon" is the ordinary way this gets used.
    const existing = new Set(
      stRows.filter(r => !!r.studio && toStudioLetter(r.studio) === letter).map(r => r.date || ''))
    const dates = wanted.filter(d => !existing.has(d))

    if (!dates.length) {
      setNewDay(d => (d ? { ...d, err: 'That room already has every one of those days.' } : d))
      return
    }

    addStRows(dates, {
      studio: letter,
      // '' means "the booking's own venue", the same encoding a row stores.
      location: newDay.venue === (booking.location || '') ? '' : newDay.venue,
    })
    const first = dates[0]
    setNewDay(null)
    if (stView === 'cards') setDaySheetDate(first)
  }

  // Standalone staff row — engineer (1ST) or assistant (2ND). Any number of
  // these can be added per day, fully custom, independent of studio rows.
  /**
   * Add a staff line TO A GIVEN DAY (Eli, 2026-08-20, building a real session:
   * "there wasnt a place for rate and there was nothing for eng/ass
   * assignemtn… that needs to exist on the card"). The day sheet only ever
   * rendered staff blocks for rows that already existed, so a session with no
   * seeded staff offered nothing to fill in and no way to add one without
   * leaving the sheet. Same shape as addEngRow, but dated and returning the
   * new row's id so the sheet's snapshot can include it.
   */
  /**
   * A staff line's effective times (2026-08-20 fix). Staff times follow the
   * ROOM's times until someone overrides them — but "the room" is the studio
   * row for that DATE, which for a standalone staff row (studio: '') is a
   * different row entirely. The old fallback read the row's own from_time,
   * which on a standalone row is always empty, so added staff showed blank
   * times forever. Looked up live rather than copied at creation, so entering
   * the room's times later fills the staff line in by itself.
   */
  function staffTimes(r: StRow): { from: string; to: string } {
    if (r.eng_from_time || r.eng_to_time) {
      return { from: r.eng_from_time || '', to: r.eng_to_time || '' }
    }
    if (r.studio !== '') return { from: r.from_time || '', to: r.to_time || '' }
    const room = stRows.find(x => x.studio !== '' && (x.date || '') === (r.date || ''))
    return { from: room?.from_time || '', to: room?.to_time || '' }
  }

  function addEngRowForDate(role: 'engineer' | 'assistant', date: string) {
    const maxOrder = stRows.reduce((max, r) => Math.max(max, r.sort_order ?? -1), -1)
    const dayStudio = stRows.find(r => (r.date || '') === date && r.studio !== '')
    const lastEng = [...stRows].reverse().find(r => r.eng_rate)
    const newRow: StRow = {
      id: crypto.randomUUID(),
      studio: '', location: '', eng_name: '', date,
      session_info: '', from_time: '', to_time: '', total_hours: null,
      rate: '', rate_daily: '', row_rate_type: 'hour',
      ot_rate: '', ot_hours: '', ot_charge: null, included_hours: '', charge: null,
      sort_order: maxOrder + 1, day_count: null,
      // Follow the day's studio window — the same "staff times follow the
      // studio times until you change them" rule the sheet already states.
      eng_from_time: dayStudio?.from_time || '',
      eng_to_time: dayStudio?.to_time || '',
      eng_rate: lastEng?.eng_rate || '',
      eng_hours: null, eng_charge: null,
      actual_from_time: '', actual_to_time: '', no_show: false,
      admin_checked: false, admin_locked: false, eng_visible: true,
      eng_role: role, status: 'in_progress', submitted_by_name: null, submitted_at: null, submitted_for_runner: false, times_tbd: false, day_status: null, bundle_id: null,
    }
    setStRows(prev => [...prev, newRow])
  }

  /**
   * `addEngRow` is GONE (2026-09-09). It made a standalone staff row with NO
   * DATE — the staff twin of the undated studio row this session abolished. A
   * staff line only means something on a day, and `addEngRowForDate` (the day
   * card's + Add engineer / + Add assistant) is the dated version that already
   * existed. Undated staff rows still LOAD and render, so nothing in the field
   * breaks; there is just no longer a way to make a new one.
   */

  async function deleteStRow(id: string) {
    // Park the SAVED copy, taken NOW (2026-10-06). Not the on-screen row (it
    // may carry unsaved edits), and not looked up later at Cancel: the popup
    // refreshes its baseline from the database whenever anything on this work
    // order changes or the window regains focus, and by then the deleted row
    // is no longer in it. A row that was never saved has nothing to put back.
    const saved = originalStRowsRef.current.find(o => o.id === id)
    if (saved) deletedRowsRef.current = [...deletedRowsRef.current, saved]
    await supabase.from('studio_time_rows').delete().eq('id', id)
    setStRows(prev => prev.filter(r => r.id !== id))
    setConfirmDeleteRowId(null)
    setConfirmClearEngId(null)
  }

  // Deletes EVERY row of a day card in one call (Eli, 2026-08-18). Same
  // contract as deleteStRow: immediate DB delete, rows parked in
  // deletedRowsRef so Cancel re-inserts them. dbResult per the audit rule —
  // a silent failed delete here would leave the card on screen after reload.
  async function deleteDayRows(rows: StRow[]) {
    const ids = rows.map(r => r.id)
    // The SAVED copies, taken before the delete — see deleteStRow.
    const savedCopies = ids
      .map(id => originalStRowsRef.current.find(o => o.id === id))
      .filter((r): r is StRow => !!r)
    const { error } = await supabase.from('studio_time_rows').delete().in('id', ids)
    if (!dbResult('Deleting day', error)) return
    deletedRowsRef.current = [...deletedRowsRef.current, ...savedCopies]
    setStRows(prev => prev.filter(r => !ids.includes(r.id)))
    setConfirmDeleteDay(null)
  }

  // ── REMOVE HOLD (Eli, 2026-10-07) ─────────────────────────────────────────
  // "How do we delete holds? Since we removed the delete button we can't do
  // that anymore from the cal. We need to be able to do that." Then: "instead
  // of 'delete' it should be 'remove hold'… a window pops up… select which
  // days to delete or keep. This solves the problem of people trying to
  // delete just one day and accidentally deleting all."
  //
  // The Oct 5 rule stands for everything that is real work: a confirmed or
  // cancelled session is deleted from the billing hub and nowhere else. A
  // TENTATIVE session gets this instead. All the deciding is in the database
  // (remove_hold, migration 20261007120000): tentative only, no invoice, no
  // payment, no confirmed / submitted / reviewed day — and everything removed
  // is kept (billing hub → Removed holds) and can be put back. What is here
  // only mirrors those rules so the pop-up can say them before the click.
  //
  // NOT the day card's ×: that is an edit to a work order (undone by Cancel,
  // gone on Save, no record). This is the act of dropping a hold — immediate,
  // on the record, recoverable.
  const canRemoveHold = !!profile?.role && ['owner', 'manager', 'billing', 'asst_manager'].includes(profile.role)

  async function openRemoveHold() {
    if (!wo || !woIdRef.current || holdOpening) return
    // SAVE FIRST when anything is unsaved. The database works from the SAVED
    // work order — a day added a minute ago and not saved does not exist to
    // it, and a status flipped on screen is not the status it will check. So
    // the list in the pop-up has to be the saved one. Same save as the Save
    // button, in place; if it stops on something (a missing venue…), it says
    // so in its usual banner and the pop-up does not open.
    if (isDirty()) {
      setHoldOpening(true)
      const saved = await handleClose(false)
      setHoldOpening(false)
      if (!saved) return
    }
    setHoldDayList(holdDays())
  }

  /** The hold's days for the pop-up: one per date that has a room on it. */
  function holdDays(): HoldDay[] {
    const dates = Array.from(new Set(stRows.filter(r => r.date && r.studio !== '').map(r => r.date))).sort()
    return dates.map(date => {
      const all = stRows.filter(r => r.date === date)
      const rooms = all.filter(r => r.studio !== '')
      const codes = Array.from(new Set(rooms.map(r => roomCode(toStudioLetter(r.studio), r.location || booking.location)).filter(Boolean)))
      const first = rooms[0]
      const times = first?.times_tbd ? 'Times TBD'
        : (first?.from_time || first?.to_time) ? `${first?.from_time || '—'} – ${first?.to_time || '—'}` : ''
      // Mirrors remove_hold's own refusal, row for row.
      const locked = all.some(r => SENT_STATUSES.has(r.status ?? '')) ? 'Submitted'
        : all.some(r => r.admin_locked || r.admin_checked) ? 'Reviewed'
        : all.some(r => r.day_status === 'confirmed') ? 'Confirmed'
        : undefined
      return { date, label: weekdayDate(date), sub: [codes.join(' + '), times].filter(Boolean).join(' · '), locked }
    })
  }

  /** Why nothing on this hold can be removed from the card, or null. */
  function holdBlocked(): string | null {
    if (hadInvoiceRef.current) return 'It has an invoice attached. Delete it from the billing hub.'
    if (payRows.some(p => /[1-9]/.test(String(p.amount ?? '')))) return 'It has a payment on it. Delete it from the billing hub.'
    return null
  }

  /** `whole` = the person chose the whole hold; `dates` is then every day listed. */
  async function doRemoveHold(dates: string[], whole: boolean) {
    if (!woIdRef.current || holdBusyRef.current) return
    holdBusyRef.current = true
    setHoldBusy(true)
    refreshGenRef.current += 1
    const res = await removeHold(woIdRef.current, dates, whole)
    refreshGenRef.current += 1
    holdBusyRef.current = false
    setHoldBusy(false)
    if (!res.ok) { toast(`Could not remove — ${res.reason ?? 'unknown error'}`); return }
    setHoldDayList(null)
    if (res.whole) {
      // The work order itself is gone. Close WITHOUT saving — there is nothing
      // left to save to — and let the host reload its calendar.
      toast('Hold removed — it’s kept under Removed holds in the billing hub')
      onSaved?.()
      onClose()
      return
    }
    // Some days. Drop them from the screen AND from both baselines (so they
    // are neither an unsaved edit nor something Cancel would put back), then
    // let the effect above re-draw the calendar cards.
    const gone = new Set(res.days ?? dates)
    const keep = (rows: StRow[]) => rows.filter(r => !gone.has(r.date))
    originalStRowsRef.current = keep(originalStRowsRef.current)
    deletedRowsRef.current = keep(deletedRowsRef.current)
    reprojectAfterHoldRef.current = true
    setStRows(keep)
    // A blanket rate on a removed day went with it (and is kept with it) —
    // drop it here too, or the re-draw save would write it straight back.
    setBundles(prev => prev.filter(b => !gone.has(b.date)))
    // Unsaved until the re-draw save lands (it clears this). If that save
    // stops, Close still asks and Save still retries.
    setDirtyFields(prev => new Set(prev).add('hold_redraw'))
    toast(`${gone.size} ${gone.size === 1 ? 'day' : 'days'} removed — kept under Removed holds in the billing hub`)
  }

  async function clearEngRow(id: string) {
    await supabase.from('studio_time_rows').update({
      // Clearing resets the role to the default (assistant), not to engineer —
      // otherwise clearing a row silently promoted it back to 1ST.
      eng_name: null, eng_role: 'assistant', eng_from_time: null, eng_to_time: null, eng_rate: null, eng_hours: null, eng_charge: null, eng_visible: false,
    }).eq('id', id)
    setStRows(prev => prev.map(r => r.id === id ? { ...r, eng_name: '', eng_role: 'assistant', eng_from_time: '', eng_to_time: '', eng_rate: '', eng_hours: null, eng_charge: null, eng_visible: false } : r))
    setConfirmClearEngId(null)
  }

  // ── Export ────────────────────────────────────────────────────────────────

  /**
   * SAVE, THEN DOWNLOAD (ruling 2026-08-11). Eli: "you make changes, that saves,
   * and then you hit save and download where it regenerates another updated
   * one." Exporting a work order you have edited but not saved would hand a
   * client a document that disagrees with the record — so the save is part of
   * the act, not a thing you have to remember first.
   *
   * REPLACES window.print() AND THE PRINT STYLESHEET. The browser dialogue gave
   * you a page to save by hand at whatever margins Chrome felt like, and it
   * could not be stapled to an invoice. The PDF is now DRAWN, server-side, in
   * black and white — /api/wo-package, laid out in lib/woPdf.
   *
   * Nothing is stored: every export is built from the live record at the moment
   * you ask, so a stale export cannot exist.
   */
  async function exportPdf() {
    if (!woIdRef.current) return
    setExporting(true)
    if (!readOnly) await saveOnly()
    // `wo=1` — the work order alone. An invoice is only stapled on from the
    // billing hub, where there is one to staple.
    await downloadPackage(woIdRef.current, true)
    setExporting(false)
  }

  // ── Per-row admin lock ────────────────────────────────────────────────────

  // ── REVIEWING A NIGHT THE RUNNER NEVER SENT SUBMITS IT IN YOUR NAME ───────
  // (v1.39.4, 2026-09-23 — and RESTORED 2026-10-06. The changelog, the SOP and
  // the list-view tooltip all said it; the code had lost it, so a rescued night
  // stayed "Not submitted" beside "✓ Reviewed" with nobody's name on it.)
  //
  // After the night has passed the duty is the office's (ruling 2026-09-22),
  // and the person pressing ✓ is the one discharging it. So a row that was
  // never sent, on a day already over, is stamped submitted — status, name,
  // time — alongside the lock. Rules, all deliberate:
  //   · only rows NEVER sent: a night the runner did submit keeps the runner's
  //     name; the review is a second act on top of it, not a replacement;
  //   · only days BEFORE the operational day (opsToday, the 8:50 boundary):
  //     tonight's session is still the runner's to submit;
  //   · reopening the review does NOT un-submit — once the office has taken a
  //     night on, that fact stays on the record.
  //   · decided from the SAVED rows (the baseline), never from what is typed
  //     on screen: an unsaved row is not in the database to stamp, and an
  //     unsaved date change must not make tonight look like last night;
  //   · decided per DAY: if the runner turned that night in, a row added the
  //     next morning (an extra assistant) is not a missed night, and must not
  //     put the office's name over the runner's;
  //   · only a CONFIRMED night on a session that has a nightly submit — not a
  //     tentative or cancelled day, and never a lockout;
  //   · written with a guard: only rows the database still holds as unsent.
  //     The runner may have submitted on their phone a second ago.
  function rescueIdsForDay(date: string | null | undefined): string[] {
    if (!date || date >= opsToday()) return []
    if (!wo || wo.session_status === 'lockout') return []
    const saved = originalStRowsRef.current.filter(r => r.date === date)
    const rooms = saved.filter(r => (r.studio ?? '').trim())
    if (rooms.length === 0) return []
    if (rooms.some(r => SENT_STATUSES.has(r.status ?? 'in_progress') && !r.submitted_for_runner)) return []
    if (!rooms.some(r => effDayStatus(r) === 'confirmed')) return []
    return saved.filter(r => !SENT_STATUSES.has(r.status ?? 'in_progress')).map(r => r.id)
  }
  /** Stamp them. Returns the stamp and the ids the database actually changed,
   *  or null if nothing was (or it failed). */
  async function submitForRunner(ids: string[]): Promise<{ ids: string[]; stamp: { status: 'submitted'; submitted_by_name: string; submitted_at: string; submitted_for_runner: true } } | null> {
    // submitted_for_runner: the office did this, not the runner. Daily Ops
    // keeps its "WO not submitted" badge on the strength of it.
    const stamp = { status: 'submitted' as const, submitted_by_name: profile?.display_name || 'Office', submitted_at: new Date().toISOString(), submitted_for_runner: true as const }
    const { data, error } = await supabase.from('studio_time_rows').update(stamp)
      .in('id', ids).or('status.is.null,status.eq.in_progress').select('id')
    if (!dbResult('Submitting the day for the runner', error)) return null
    const done = (data ?? []).map(d => String((d as { id: string }).id))
    return done.length ? { ids: done, stamp } : null
  }

  async function handleToggleLock(rowId: string, currentLocked: boolean) {
    const newLocked = !currentLocked
    const { error: lockErr } = await supabase.from('studio_time_rows').update({
      admin_checked: newLocked,
      admin_locked: newLocked,
    }).eq('id', rowId)
    // Was a silent write (the audited defect class) — found while adding the
    // history call below; checked now like every important write.
    if (!dbResult('Saving day review', lockErr)) return
    const savedRow = originalStRowsRef.current.find(r => r.id === rowId)
    const rowRescue = newLocked ? rescueIdsForDay(savedRow?.date).filter(id => id === rowId) : []
    const rowStamp = rowRescue.length ? await submitForRunner(rowRescue) : null
    // History: the lock IS the admin review (house convention, 2026-09-01 —
    // runner submits, admin reviews, owner approves). Unlocking is history
    // too: a reopened day is exactly the kind of thing to see who did.
    const lockedRow = stRows.find(r => r.id === rowId)
    if (woIdRef.current) {
      void logWoActivity({
        workOrderId: woIdRef.current,
        actorId: profile?.id ?? null,
        actorName: profile?.display_name || '',
        source: 'office',
        kind: 'reviewed',
        afterInvoice: hadInvoiceRef.current,
        changes: [{ what: !newLocked ? 'Review reopened' : rowStamp ? 'Submitted for the runner and reviewed the day' : 'Reviewed the day', day: lockedRow?.date || null }],
      })
    }
    const applyRow = (rows: StRow[]) => rows.map(r => r.id === rowId
      ? { ...r, admin_checked: newLocked, admin_locked: newLocked, ...(rowStamp && rowStamp.ids.includes(r.id) ? rowStamp.stamp : {}) }
      : r)
    setStRows(applyRow)
    // The baseline moves too: these writes are already in the database, so
    // they are not "unsaved edits" and Cancel must not appear to undo them.
    originalStRowsRef.current = applyRow(originalStRowsRef.current)
    if (!newLocked) {
      setPendingLockedEdits(p => { const n = { ...p }; delete n[rowId]; return n })
    }
  }

  // ── Per-DAY review (Eli, 2026-09-23) ──────────────────────────────────────
  //
  // THE REVIEW WAS UNREACHABLE. The lock IS the admin review (house
  // convention 2026-09-01), lib/billing keys "Needs review" on it, and the
  // dashboard's "WOs need review" counts that stage — but the only lock
  // buttons were per-row in the LIST view, and Cards has been the default
  // since v1.35. Nobody switches to List, so no night was ever locked, every
  // running multi-day sat in Needs review for its whole run, and the tile
  // never zeroed. This is the day-sized lock for the card and the sheet: one
  // tap locks (or reopens) every row of that day — room rows and the day's
  // standalone staff rows together, because a reviewed night is reviewed.
  async function handleToggleDayReview(date: string, currentLocked: boolean) {
    const rows = stRows.filter(r => r.date === date)
    if (rows.length === 0) return
    const newLocked = !currentLocked
    const ids = rows.map(r => r.id)
    const { error: lockErr } = await supabase.from('studio_time_rows').update({
      admin_checked: newLocked,
      admin_locked: newLocked,
    }).in('id', ids)
    if (!dbResult('Saving day review', lockErr)) return
    // A night nobody sent, now over: submitted in the reviewer's name (above).
    const dayRescue = newLocked ? rescueIdsForDay(date).filter(id => ids.includes(id)) : []
    const dayStamp = dayRescue.length ? await submitForRunner(dayRescue) : null
    if (woIdRef.current) {
      void logWoActivity({
        workOrderId: woIdRef.current,
        actorId: profile?.id ?? null,
        actorName: profile?.display_name || '',
        source: 'office',
        kind: 'reviewed',
        afterInvoice: hadInvoiceRef.current,
        changes: [{ what: !newLocked ? 'Review reopened' : dayStamp ? 'Submitted for the runner and reviewed the day' : 'Reviewed the day', day: date }],
      })
    }
    originalStRowsRef.current = originalStRowsRef.current.map(r => ids.includes(r.id)
      ? { ...r, admin_checked: newLocked, admin_locked: newLocked, ...(dayStamp && dayStamp.ids.includes(r.id) ? dayStamp.stamp : {}) }
      : r)
    setStRows(prev => prev.map(r => ids.includes(r.id)
      ? { ...r, admin_checked: newLocked, admin_locked: newLocked, ...(dayStamp && dayStamp.ids.includes(r.id) ? dayStamp.stamp : {}) }
      : r
    ))
    if (!newLocked) {
      setPendingLockedEdits(p => { const n = { ...p }; for (const id of ids) delete n[id]; return n })
    }
  }

  // ── Runner mode: needs-attention photos, flag sync, Submit ─────────────────
  // All three ported from the deleted app/runner/[studio]/wo/[id]/page.tsx —
  // behaviour unchanged, they just live on the shared component now.

  async function uploadNAPhoto(file: File) {
    if (!woIdRef.current || !wo) return
    setNaUploading(true)
    const ext = file.name.split('.').pop()
    const path = `na-photos/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`
    const { data, error: uploadError } = await supabase.storage.from('checklist-photos').upload(path, file, { upsert: true })
    if (!uploadError && data) {
      // Store the storage PATH — checklist-photos is private; reads sign on demand.
      const prevPhotos = wo.needs_attention_photos ?? []
      const newPhotos = [...prevPhotos, data.path]
      setWo(w => w ? { ...w, needs_attention_photos: newPhotos } : w)
      const { error: dbError } = await supabase.from('work_orders')
        .update({ needs_attention_photos: newPhotos })
        .eq('id', woIdRef.current)
      // A console.error is invisible to a runner on a phone — surface it.
      if (!dbResult('Saving attention photo', dbError)) setWo(w => w ? { ...w, needs_attention_photos: prevPhotos } : w)
    } else {
      dbResult('Uploading attention photo', uploadError)
    }
    setNaUploading(false)
    if (naFileRef.current) naFileRef.current.value = ''
  }

  async function deleteNAPhoto(url: string) {
    if (!wo) return
    const prevPhotos = wo.needs_attention_photos ?? []
    const updated = prevPhotos.filter(u => u !== url)
    setWo(w => w ? { ...w, needs_attention_photos: updated } : w)
    if (woIdRef.current) {
      const { error: rmErr } = await supabase.from('work_orders')
        .update({ needs_attention_photos: updated.length > 0 ? updated : null })
        .eq('id', woIdRef.current)
      // Put the photo back on screen if the removal didn't land.
      if (!dbResult('Removing attention photo', rmErr)) setWo(w => w ? { ...w, needs_attention_photos: prevPhotos } : w)
    }
  }

  /**
   * Keep the wo_flag row in step with the needs-attention note. Runs on every
   * runner save (handleClose calls it): a note raises/updates the flag, an
   * emptied note resolves it. This is the runner page's exact behaviour —
   * the flag system stays the office's record of "something needs a look".
   */
  async function syncRunnerFlag() {
    if (!runner || !woIdRef.current || !wo) return
    const woId = woIdRef.current
    const notes = (wo.needs_attention_notes || '').trim()
    if (notes) {
      const artistPart = booking.artist || wo.artist || ''
      const clientPart = booking.client_name || wo.client || booking.label || wo.label || ''
      const sessionParts = [artistPart, clientPart].filter(Boolean).join(' / ')
      const studioLabel = runnerStudioLabel || runnerStudio || ''
      const sourceLabel = sessionParts ? `${studioLabel} · ${sessionParts}` : studioLabel
      const { data: existingFlag } = await supabase
        .from('flags').select('id').eq('source_id', woId).eq('source', 'wo_flag').maybeSingle()
      if (existingFlag) {
        const { error } = await supabase.from('flags')
          .update({ runner_note: notes, status: 'pending', created_by_name: profile?.display_name || null }).eq('id', existingFlag.id)
        dbResult('Updating flag', error)
      } else {
        const { error } = await supabase.from('flags').insert({
          studio: runnerStudio, source: 'wo_flag', source_id: woId,
          source_label: sourceLabel, runner_note: notes, status: 'pending',
          // Flag names (2026-09-01). The WO has no typed-initials field, so the
          // profile name is the best we have — the shared runner login reads as
          // its display name until per-person runner logins exist.
          created_by_name: profile?.display_name || null,
        })
        dbResult('Raising flag', error)
      }
    } else {
      const { data: existingFlag } = await supabase
        .from('flags').select('id').eq('source_id', woId).eq('source', 'wo_flag').maybeSingle()
      if (existingFlag) {
        const { error } = await supabase.from('flags')
          .update({ status: 'resolved', resolved_note: 'Needs attention cleared by runner' })
          .eq('id', existingFlag.id)
        dbResult('Resolving flag', error)
      }
    }
  }

  /**
   * THE RUNNER'S TERMINAL ACT (spec §15): save everything through the same
   * atomic RPC the admin uses, then mark the day's rows 'submitted'. Submitted
   * is a SIGNAL, not a seal — the runner can reopen and edit until the office
   * approves a day (admin_locked), then that day alone is out of reach. There
   * is no penalty for resubmitting; the button just reads "Update submission"
   * once today's rows are already in. WHICH days a press can mark is
   * runnerSubmittable(), next; the act itself is handleRunnerSubmit() below it.
   */
  /**
   * WHAT A RUNNER CAN TURN IN RIGHT NOW (Eli, 2026-10-05: "runners need the
   * ability to submit WOs whenever, not cut off at 8:50a, as sessions run past
   * 8:50a"). Submit used to mark only rows dated opsToday(); the ops day rolls
   * at 8:50 AM, so a session still running at 9 had no day left to submit —
   * the button saved and marked nothing, and the night read "never submitted".
   *
   * Now: today's rows as before, PLUS any earlier day of this work order that
   * was never sent and that the office has not already reviewed (admin_locked)
   * or marked tentative / cancelled. Staff sub-rows follow their studio row,
   * so only a studio row makes a day count.
   */
  function runnerSubmittable(): { today: string; days: string[] } {
    const today = opsToday()
    const days = new Set<string>()
    for (const r of stRows) {
      if (!r.date || r.date > today) continue
      if (r.date === today) { days.add(today); continue }
      if (!(r.studio ?? '').trim()) continue
      if (r.admin_locked) continue
      if (r.day_status === 'tentative' || r.day_status === 'cancelled') continue
      if (SENT_STATUSES.has(r.status ?? 'in_progress')) continue
      days.add(r.date)
    }
    return { today, days: Array.from(days).sort() }
  }

  /**
   * ONE TAP, EVERYTHING OPEN (Eli, 2026-10-05: "an open WO is an open WO…
   * keeping everything as it is now but allowing runners to submit"). A
   * "which days are yours?" sheet was built first and ruled out the same day
   * as more than this needs — a missed day on a long session goes in under
   * whoever submits next, and that is accepted: the office still sees the
   * night flagged until it does, and the submit time is on the row.
   */
  async function handleRunnerSubmit() {
    if (!woIdRef.current) return
    const { today, days: sending } = runnerSubmittable()
    // The rows this press will stamp. Today: every row (resubmitting is free —
    // "Update submission"). An earlier day: only what was never sent and is
    // not locked, so a room someone already turned in keeps its own name/time.
    const openRows = stRows.filter(r => sending.includes(r.date) && (
      r.date === today || (!r.admin_locked && !SENT_STATUSES.has(r.status ?? 'in_progress'))
    ))
    const lacksActual = (r: StRow) =>
      !!(r.studio ?? '').trim()
      && r.day_status !== 'tentative' && r.day_status !== 'cancelled'
      // No show IS the answer (2026-10-05) — there are no times to give.
      && !r.no_show
      && (!(r.actual_from_time || '').trim() || !(r.actual_to_time || '').trim())
    // An EARLIER day with no Arrived/Left, on a work order that also has
    // today's rows, is somebody else's forgotten night on a long session —
    // tonight's runner cannot know those times and must not be blocked by
    // them. That day is left open (it stays flagged for the office) and
    // today goes in. When the earlier day is ALL there is to submit — last
    // night's session at 9:30 AM — the gate below applies to it as usual.
    const hasToday = openRows.some(r => r.date === today)
    const skipDays = new Set(hasToday ? openRows.filter(r => r.date < today && lacksActual(r)).map(r => r.date) : [])
    const markRows = openRows.filter(r => !skipDays.has(r.date))
    // ARRIVED / LEFT ARE REQUIRED TO SUBMIT (Eli, 2026-09-23: "runners are not
    // putting in actual arrival and departure times… if they submit a WO that
    // doesn't have that they have to correct before submitting").
    //
    // This is a GATE, unlike the closing-checklist reminder, and the
    // difference is deliberate: the checklist stop was blocking a runner who
    // had already left the building, but the runner filling in this work order
    // is standing in front of it right now. The information is one field away,
    // and it cannot be reconstructed the next morning by anyone else — the
    // office can correct a rate, it cannot remember what time a client walked
    // out.
    //
    // Only the days being submitted, and only days that actually happened: a
    // day marked tentative or cancelled was never a session to time, and staff
    // sub-rows carry no studio so they follow their studio row.
    const missingActual = markRows.filter(lacksActual)
    if (missingActual.length > 0) { setNeedTimes(missingActual.map(r => r.id)); return }
    setSubmittingRun(true)
    const saved = await handleClose(false)
    if (!saved) { setSubmittingRun(false); return }
    // opsToday, NEVER getLocalToday (Eli, 2026-09-01: "we definitely need to
    // anticipate runners submitting after midnight. this will be 80% of
    // sessions"). The 8:50 AM boundary is still what "today" means here; what
    // changed on 2026-10-05 is that crossing it no longer strands the night.
    const ids = markRows.map(r => r.id)
    if (ids.length > 0) {
      // WHO and WHEN ride along (Eli, 2026-09-17: "the runner name included
      // in that tag"). The name is the profile's display name — the same one
      // the activity log records below — so the tag and the history agree.
      const submittedBy = (profile?.display_name || '').trim() || null
      const submittedAt = new Date().toISOString()
      const { error } = await supabase.from('studio_time_rows')
        .update({ status: 'submitted', submitted_by_name: submittedBy, submitted_at: submittedAt }).in('id', ids)
      if (!dbResult('Submitting', error)) { setSubmittingRun(false); return }
      const mark = (rows: StRow[]) => rows.map(r =>
        ids.includes(r.id) && r.status !== 'approved' ? { ...r, status: 'submitted', submitted_by_name: submittedBy, submitted_at: submittedAt } : r)
      setStRows(mark)
      originalStRowsRef.current = mark(originalStRowsRef.current)
      // History: the runner's terminal act gets its own line (the save above
      // already logged any field changes as a 'saved' entry). One change per
      // day sent — the timestamp on the entry says how late an earlier day was.
      const sentDays = Array.from(new Set(markRows.map(r => r.date))).sort()
      void logWoActivity({
        workOrderId: woIdRef.current,
        actorId: profile?.id ?? null,
        actorName: profile?.display_name || '',
        source: 'runner',
        kind: 'submitted',
        afterInvoice: hadInvoiceRef.current,
        changes: sentDays.map(d => ({ what: 'Day submitted', day: d })),
      })
    }
    setSubmittingRun(false)
    onClose()
  }

  // ── Projection (Step 5b): one WO → one booking card per room-run ────────────
  // Splits the WO's dated studio rows into segments of consecutive same-room days.
  // Segment 0 updates the primary booking; extra segments become secondary cards
  // (same work_order_id) so a session that moves rooms shows a card in each room.
  // Pure builder: computes the primary-card update + secondary-card payloads for
  // the per-room-segment projection. All WRITES happen atomically inside the
  // save_work_order_atomic RPC (matching by (studio, start_date), stale delete).
  function buildBookingProjection(woId: string): { primaryCard: Record<string, any>; secondaryCards: Record<string, any>[] } {
    const venue = booking.location || ''
    const dated = stRows.filter(r => r.date && r.studio).sort((a, b) => a.date.localeCompare(b.date))

    // Build segments (new segment on room change OR non-consecutive date).
    // Each segment carries BOTH an engineer (1ST) and an assistant (2ND) —
    // first named staffer per role wins.
    type Seg = { studio: string; location: string; start: string; end: string; from: string; to: string; eng: string; asst: string; status: string }
    const applyStaff = (seg: Seg, name: string, role: string) => {
      if (!name) return
      if (role === 'assistant') { if (!seg.asst) seg.asst = name }
      else { if (!seg.eng) seg.eng = name }
    }
    // ONE RUN PER ROOM, WALKED IN DATE ORDER (2026-09-09).
    //
    // This used to be a single pass over every dated row sorted by date, with
    // "did the room change?" as part of the continue test. That is correct only
    // while one room is in play. Book Studio A AND Studio B across Sep 10-11 and
    // the sorted rows interleave — A10, B10, A11, B11 — so every row saw a
    // different room than the one before it and the projection wrote FOUR
    // one-day cards instead of two two-day bars. Same fragmented-bars symptom
    // as the duplicate-date bug, different cause, and adding days is about to
    // get easy enough that people will hit it.
    //
    // Grouping by room first makes the date walk the only question inside a
    // group, which is what "continuous block" actually means.
    // STATUS IS PART OF THE RUN (2026-09-19): Mon–Wed confirmed and Thu–Fri
    // tentative are two cards — same room, same WO — so every surface that
    // reads bookings.status per card (calendar colour, runner hub, daily-ops
    // sweeps, TV walls, the unsubmitted rule) is right without knowing days
    // can differ. Grouping by room+status makes the date walk the only
    // question inside a group, exactly as the room split did.
    const sessionStatus = wo.session_status || 'tentative'
    const byRoom = new Map<string, StRow[]>()
    for (const r of dated) {
      const key = `${r.studio}|${r.location || venue}|${effDayStatus(r, sessionStatus)}`
      const g = byRoom.get(key)
      if (g) g.push(r); else byRoom.set(key, [r])
    }

    const segs: Seg[] = []
    byRoom.forEach(rows => {
      let last: Seg | null = null
      for (const r of rows) {
        const rLoc = r.location || venue
        // SAME DAY CONTINUES THE RUN, it does not start a new one (Eli,
        // 2026-09-09 — "we opened a work order to add one day and now the
        // calendar looks like this": two overlapping bars for one session).
        //
        // Two rows can share a date legitimately — a room booked 2P-8P and
        // again later that night — and `+ Add Studio Time` USED TO create a row
        // with an EMPTY date, so picking one that already existed was the normal
        // outcome of "add a day". isNextDay is false for an identical date, so
        // the second row opened a SECOND segment starting mid-range, and the
        // projection dutifully wrote a second booking card overlapping the first.
        //
        // The button asks for the dates up front now (`openAddDay`), which
        // removes the common way in — but this guard STAYS, because two blocks
        // on one day is a real booking, not just a slip.
        const sameDay = last?.end === r.date
        if (last && (sameDay || isNextDay(last.end, r.date))) {
          // Never move `end` backwards — on a same-day row it is already correct.
          if (!sameDay) last.end = r.date
          applyStaff(last, r.eng_name, r.eng_role || 'assistant')
        } else {
          const seg: Seg = { studio: r.studio, location: rLoc, start: r.date, end: r.date, from: r.from_time, to: r.to_time, eng: '', asst: '', status: effDayStatus(r, sessionStatus) }
          applyStaff(seg, r.eng_name, r.eng_role || 'assistant')
          segs.push(seg)
          last = seg
        }
      }
    })
    // EARLIEST FIRST. Segment 0 becomes the PRIMARY booking card — the row the
    // calendar was opened from — so it has to stay the session's opening day.
    // Grouping by room would otherwise hand that slot to whichever room happened
    // to be walked first. Stable sort, so same-day rooms keep first-seen order,
    // and a single-room session is byte-for-byte what it was before.
    segs.sort((a, b) => a.start.localeCompare(b.start))

    // Standalone staff rows (the day card's + Add engineer / + Add assistant —
    // dated, no studio) fold into every segment covering their date, so a day
    // can carry both roles.
    for (const sr of stRows.filter(r => r.date && !r.studio && r.eng_name)) {
      for (const seg of segs) {
        if (sr.date >= seg.start && sr.date <= seg.end) applyStaff(seg, sr.eng_name, sr.eng_role || 'assistant')
      }
    }

    // Session/client fields mirrored onto every card (schedule fields added per segment).
    const sessionFields: Record<string, any> = {
      status: wo.session_status || 'tentative',
      session_type: wo.session_type || 'recording',
      payment_type: wo.payment_status === 'Billing' ? 'billing' : 'COD',
      cod_method: wo.cod_method || null,
      client_id: wo.client_id,
      client_name: wo.client || null,
      artist: wo.artist || null,
      label: wo.label || null,
      ordered_by: wo.ordered_by || null,
      phone: wo.phone || null,
      email: wo.email || null,
      producer: wo.producer || null,
      is_srs: wo.is_srs,
      invoice_num: wo.invoice_number || null,
      po: wo.po_number || null,
      notes: wo.session_notes || null,
      anr_contact_id: wo.anr_contact_id,
      anr_admin_contact_id: wo.anr_admin_contact_id,
      work_order_id: woId,
      wo_number: wo.wo_number || null,
    }
    // Staff initials for the card: segment staff (1ST + 2ND can coexist), with
    // the legacy WO-level fields as fallback. ALWAYS written, both keys, name
    // or null (2026-10-13). This used to omit both keys when neither role had
    // a name, "so a save never wipes existing card initials" — a guard from
    // before staff lived only on the Studio Time rows. Since that rule, the
    // rows ARE the staffing, and the omit meant removing the LAST staffer could
    // never reach the card: WO-1326 (Katie Vinten) showed "SL" (Sam Lorimore,
    // seeded Oct 6) on the calendar, the display and the dashboard for a day
    // the work order said had no assistant, and "N/A" on the next day. A
    // segment only exists because dated rows do, so an empty staff set here is
    // a real "nobody", not "unknown". Do not reinstate the omit.
    const staffFor = (seg: Seg): Record<string, any> => {
      const eng = seg.eng || wo.engineer || ''
      const asst = seg.asst || wo.second_engineer || ''
      return { engineer_name: eng || null, assistant_name: asst || null }
    }
    const scheduleFor = (seg: Seg) => ({
      ...staffFor(seg),
      status: seg.status,
      location: seg.location || venue || undefined,
      studio: roomLabelForVenue(seg.location || venue, seg.studio),
      start_date: seg.start,
      end_date: seg.end,
      from_time: seg.from || null,
      to_time: seg.to || null,
    })

    // No dated rows yet: just make sure the primary card carries the session
    // fields + WO link (no schedule overwrite, no secondary cards).
    if (segs.length === 0) {
      return { primaryCard: sessionFields, secondaryCards: [] }
    }

    // Segment 0 → the primary booking card; segments 1..n → secondary cards.
    return {
      primaryCard: { ...sessionFields, ...scheduleFor(segs[0]) },
      secondaryCards: segs.slice(1).map(seg => ({
        ...sessionFields,
        ...scheduleFor(seg),
        engineer_status: 'not_needed',
        assistant_status: 'not_needed',
      })),
    }
  }

  // ── Complete WO ───────────────────────────────────────────────────────────

  /**
   * REOPEN = THE INVOICE COMES OFF (Eli, 2026-11-12, WO-1510). A work order
   * that was completed and invoiced, then reopened to add a day: the PDF on
   * it is wrong by definition, and until today the row kept it, read "Needs
   * invoice" and carried a chip asking someone to recheck. Now a reopen
   * detaches the invoice (the file stays in storage; the row loses it), clears
   * the approval and the billing state, and says so. On the next Complete the
   * row reads Needs invoice and the corrected PDF goes on fresh.
   *
   * NEVER PAST SENT. A sent or paid invoice is with the client; Pull it back
   * (owners) is the deliberate act, exactly as before. The filter refuses it.
   *
   * MONEY CHANGES WITHOUT A REOPEN ARE NOT THIS. Those keep the invoice and
   * raise "Changed since invoiced" (lib/billing drift) — most of them are
   * corrections, often fixing the work order to match the PDF.
   */
  async function detachOnReopen(): Promise<void> {
    const id = woIdRef.current
    if (!id) return
    const { data: before } = await supabase.from('work_orders').select('invoice_doc_path, invoice_state').eq('id', id).limit(1)
    const hadDoc = !!before?.[0]?.invoice_doc_path
    const { data: hit, error } = await supabase.from('work_orders')
      .update({
        invoice_doc_path: null, invoice_package_path: null, invoice_total: null, invoice_downloaded_at: null,
        invoice_state: null,
        invoice_approved_at: null, invoice_approved_by: null,
        invoice_rejected_at: null, invoice_rejected_by: null, invoice_reject_note: null,
      })
      .eq('id', id)
      .or('invoice_state.is.null,invoice_state.in.(needs_invoice,needs_approval,approved,awaiting_po)')
      .select('id')
    if (!dbResult('Reopening work order', error)) return
    if ((hit ?? []).length === 0) {
      toast('Reopened — the invoice is already sent, so it stays. Use Pull it back if it has to start over.')
      return
    }
    if (hadDoc) toast('Reopened — the attached invoice was removed. Re-issue it when you complete the work order again.')
  }

  async function handleComplete() {
    if (!woIdRef.current || !wo) return

    const reopening = wo.status === 'completed'

    // REOPEN IS BACK (Eli, 2026-08-24 — reversing the 2026-08-11 removal).
    // The removal reasoned that nothing read the reopened state and the button
    // sat one slip from Save; then the office hit Complete by accident and the
    // only undo was SQL. The slip risk is answered with a confirm instead of
    // absence.
    if (reopening && !window.confirm('Reopen this work order? It goes back to OPEN and comes out of the billing queue until it’s completed again.')) return

    // Gate COMPLETING only. Re-opening a WO must never be blocked — that would
    // strand a bad WO in the completed state with no way back to fix it.
    // Lockouts skip the times rule entirely (lib/woValidation.woNeedsTimes) —
    // rent rows have no times, and rent must still be invoiceable.
    if (!reopening && woNeedsTimes(booking.status)) {
      const problems = findMissingTimes(stRows)
      if (problems.length > 0) {
        setTimeErrorRows(new Set(problems.map(p => p.rowId)))
        setTimeErrorMsg(missingTimesMessage(problems))
        return
      }
    }
    setTimeErrorRows(new Set())
    setTimeErrorMsg(null)

    setCompleting(true)

    // SAVE FIRST, THEN STAMP, THEN CLOSE (fix, 2026-08-13).
    //
    // The footer comment has claimed since 2026-08-11 that this "saves and
    // closes". It never did — it wrote the status and left you sitting in the
    // popup with your edits unsaved, so you then pressed Close and got asked
    // whether to save. Worse, Complete is what starts the billing pipeline, so
    // a work order could enter billing with the numbers on screen not yet
    // written to the row anyone would bill from.
    //
    // `handleClose(false)` is the existing save path (save_work_order_atomic +
    // the booking projection). It returns having reported its own failure, so
    // if the save fails we must NOT go on to stamp it completed.
    // ALL of it, including payments and rentals (Lori, 2026-10-21: "completed
    // WO for cod and noticed it didn't save until I redid it but pressed
    // save"). isDirty() covers the work order, the studio rows, deletions and
    // bundles — NOT the payment and rental tables, which have their own
    // snapshots (see the dirty reporter below). A COD work order whose only
    // change was the payment just taken read as clean here, so Complete
    // skipped the save and the payment was lost. isDirtyAll() is the same
    // test the host's dirty flag uses.
    if (isDirtyAll()) {
      const saved = await handleClose(false)
      if (!saved) { setCompleting(false); return }
    }

    const newStatus = reopening ? 'open' : 'completed'
    const now = new Date().toISOString()
    // WHO COMPLETED IT (Eli, 2026-09-22): "when they forget and then the admin
    // fixes and completes the WO it should show in green completed by (admin
    // name) — this way we have the trail." Same source as the runner's submit
    // tag, so the two ends of the trail read alike. Reopening clears it.
    const completedBy = (profile?.display_name || '').trim() || null
    const { error: completeErr } = await supabase.from('work_orders').update({
      status: newStatus,
      admin_approved_at: newStatus === 'completed' ? now : null,
      completed_by_name: newStatus === 'completed' ? completedBy : null,
      // REOPENED STAMP (2026-10-21, migration 20261021120000). The billing
      // hub shows "Reopened · recheck the invoice" on a row carrying this
      // while the work order is open. This is the only place a reopen
      // happens, so it is the only writer; Complete clears it.
      reopened_at: reopening ? now : null,
      reopened_by_name: reopening ? completedBy : null,
    }).eq('id', woIdRef.current)

    // REOPEN TAKES THE INVOICE OFF (Eli, 2026-11-12, WO-1510: "when we
    // reopen, any invoice attached is now irrelevant and should be removed
    // automatically"). See detachOnReopen.
    if (!completeErr && reopening) await detachOnReopen()

    // COMPLETING STARTS THE BILLING PROCESS (ruling 2026-08-11).
    //
    // Completing used to be a dead end: the WO closed and the money
    // conversation left for QuickBooks and never came back. In Eli's actual
    // workflow this is the gate — billing reviews the runner's work order,
    // completes it, and only then goes to QuickBooks for the invoice.
    //
    // Lands in "Needs invoice", NOT "Needs approval". Nothing reaches an
    // owner's queue until the invoice PDF is attached. Applies to COD and
    // Billing alike: "this starts the billing process regardless."
    //
    // enterInvoicePipeline refuses to touch a work order whose invoice is
    // already in flight, so re-completing cannot drag a sent invoice back.
    //
    // Non-blocking on purpose: if this fails the WO is still completed, and
    // billing's own screen can pick it up. Failing the completion because a
    // downstream stamp did not stick would be the tail wagging the dog.
    if (!completeErr && newStatus === 'completed') {
      await enterInvoicePipeline(woIdRef.current)
    }

    setWo(prev => prev ? { ...prev, status: newStatus } : prev)
    onStatusChange?.(newStatus)
    setCompleting(false)
    // AND CLOSE. Complete WO is "I'm done here" — leaving the popup open made it
    // a step rather than a decision, and left people pressing Close afterwards
    // wondering whether the first press had done anything.
    if (!reopening) onClose()
  }

  // ── Non-session block save (Tour / Tech / Open Hours) ──────────────────────
  // A block is a simple calendar event with a title + times, no work-order body.
  // We persist those fields onto the booking card and leave the (dormant) WO row.
  const BLOCK_STATUSES = ['tour', 'tech', 'open_hours', 'tenant']
  async function handleBlockSave() {
    if (!wo) { onClose(); return }
    setSaving(true)
    // Keep the WO's own header fields roughly in sync (harmless if dormant).
    if (woIdRef.current) {
      await supabase.from('work_orders').update({
        session_status: wo.session_status || null,
        client: wo.client || null,
        from_time: wo.from_time || null,
        to_time: wo.to_time || null,
        updated_at: new Date().toISOString(),
      }).eq('id', woIdRef.current)
    }
    const { error: blockErr } = await supabase.from('bookings').update({
      status: wo.session_status,
      client_name: wo.client || null,
      from_time: wo.from_time || null,
      to_time: wo.to_time || null,
      start_date: blockStart || booking.start_date,
      end_date: blockEnd || blockStart || booking.end_date,
    }).eq('id', primaryBookingIdRef.current)
    setSaving(false)
    if (!dbResult('Saving block', blockErr)) return
    onSaved?.()
    onClose()
  }

  // ── Save + close ──────────────────────────────────────────────────────────

  /**
   * Save and close. `close=false` saves in place — used by the PDF export, which
   * must never hand out a document that disagrees with the saved record.
   */
  /**
   * Returns TRUE only when everything was written. Complete WO calls this to
   * save before it stamps the work order, and must not stamp a work order whose
   * save just failed (fix, 2026-08-13).
   */
  // The confirmed-needs-a-client stop (2026-09-18). Rendered near the save
  // buttons; "Find or add the client" scrolls the client block into view.
  const [clientStop, setClientStop] = useState(false)
  const clientPanelRef = useRef<HTMLDivElement | null>(null)

  // ── LEAD PULL (Eli, 2026-12-21; lib/leadPull.ts, mock calendar-lead-notes-options)
  // A session started on the calendar finds the client's open CRM lead when the
  // client is picked: its Booking Notes are copied in, and the save books THAT
  // lead instead of writing a second blank one. `pulledLead` is the lead this
  // session will be tied to on save; `before`/`after` are the notes either side
  // of the pull so changing the client can take them back out untouched.
  // `viaLead` = picked straight from the search's "Leads · no account yet".
  const [pulledLead, setPulledLead] = useState<{ id: number; created_at: string; viaLead: boolean; before: string; after: string } | null>(null)
  // UNSAVED NEW BOOKING (2026-12-21, see the `newDraft` prop). A ref, because
  // a save-in-place (PDF export, Complete) must end the draft at once.
  const savedOnceRef = useRef(false)
  const discardingRef = useRef(false)
  // Never for a runner or a view-only tech: neither may remove a hold, so
  // their Close must stay a plain close.
  const isDraft = () => newDraft && !savedOnceRef.current && mode !== 'runner' && !readOnly
  const [leadPick, setLeadPick] = useState<OpenLead[] | null>(null)
  const leadLookupSeq = useRef(0)

  async function writeCalendarLead(workOrderId: string, status: 'booked' | 'hot') {
    if (!wo || !wo.client_id) return
    const { data: cRows } = await supabase.from('clients')
      .select('id, type, name, fname, lname, email, phone').eq('id', wo.client_id).limit(1)
    const c = cRows?.[0]
    if (!c) return
    const dated = stRows.filter(r => r.studio !== '' && r.date).map(r => r.date).sort()
    const first = dated[0] ?? wo.session_date ?? null
    const last = dated[dated.length - 1] ?? null
    const firstRow = stRows.find(r => r.studio !== '' && r.date === first)
    const venue = (firstRow?.location || booking.location || '').trim()
    const bookingType = wo.session_type === 'filming' ? 'Filming'
      : wo.session_type === 'event_playback' ? 'Event/Playback' : 'Recording Session'
    const rate = firstRow ? (firstRow.row_rate_type === 'day' ? firstRow.rate_daily : firstRow.rate) : ''
    const isLabel = c.type === 'label'
    const { data: made, error } = await supabase.from('leads').insert({
      fname: isLabel ? (wo.client || wo.ordered_by || '').split(' ')[0] || '' : (c.fname || c.name || ''),
      lname: isLabel ? (wo.client || wo.ordered_by || '').split(' ').slice(1).join(' ') : (c.lname || ''),
      company: isLabel ? c.name : '',
      label: isLabel ? c.name : '',
      email: wo.email || c.email || '',
      phone: wo.phone || c.phone || '',
      source: 'Calendar',
      booking: bookingType,
      status,
      billing: wo.payment_status === 'Billing' ? 'Billing' : 'COD',
      notes: '',
      quote: rate || '',
      rate_daily: firstRow?.row_rate_type === 'day' ? (firstRow.rate_daily || null) : null,
      location: venue,
      session_date: first,
      session_end_date: last && last !== first ? last : null,
      duration: '',
      first_time: false,
      last_contact: new Date().toISOString(),
      client_id: c.id,
      artist_name: wo.artist || null,
      anr_contact_id: wo.anr_contact_id ?? null,
      needs_contact: false,
      created_by: profile?.id ?? null,
      created_by_name: profile?.display_name || null,
      work_order_id: workOrderId,
      tags: [],
    }).select('id')
    if (!dbResult('Writing the CRM line', error)) return
    const newId = made?.[0]?.id
    if (newId) {
      await supabase.from('work_orders').update({ lead_id: newId }).eq('id', workOrderId)
      setWo(w => w ? { ...w, lead_id: newId } : w)
    }
  }

  async function handleClose(close = true, afterMerge = false): Promise<boolean> {
    if (!wo) { if (close) onClose(); return false }
    // PRE-SAVE MERGE (2026-11-11, see mergeNotice). Re-pull, merge, and if
    // anything moved, let the merged render land and run the save from it.
    if (!afterMerge && woIdRef.current && !loadingRef.current && !runner) {
      const r = await refreshFromDb()
      if (r.changed) {
        const when = r.at ? new Date(r.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : ''
        setMergeNotice(`Someone else changed this work order since you opened it${when ? ` (${when})` : ''}. Their changes were merged in before saving — your own edits were kept.`)
        await new Promise<void>(res => {
          presaveResolveRef.current = res
          window.setTimeout(() => { if (presaveResolveRef.current === res) { presaveResolveRef.current = null; res() } }, 400)
        })
        return handleCloseRef.current(close, true)
      }
    }
    // Tour/Tech/Open-Hours → save as a simple block, skip the WO body + projection.
    if (BLOCK_STATUSES.includes(wo.session_status)) { savedOnceRef.current = true; await handleBlockSave(); return true }
    if (!woIdRef.current) {
      // A legacy WO-less block whose status was flipped to a real session:
      // create its WO now (atomic RPC), then fall through to the normal save.
      if (!booking.id) { onClose(); return false }
      setSaving(true)
      try {
        const { workOrderId } = await createWorkOrderForBooking(
          { ...(booking as any), status: wo.session_status } as Booking,
          { id: profile?.id ?? null, name: profile?.display_name || '' },
        )
        woIdRef.current = workOrderId
        primaryBookingIdRef.current = booking.id
      } catch (e: any) {
        setSaving(false)
        dbResult('Creating work order', { message: e?.message ?? String(e) })
        return false
      }
      setSaving(false)
    }

    // ── VENUE GUARD (Eli's ruling, 2026-08-17 — found in launch testing) ──
    // A dated studio row with no VENUE saves fine and shows in Billing, but
    // projects a booking card the calendar cannot place — the session becomes
    // invisible exactly where the office looks for it. So the save refuses
    // until every dated studio row has a venue picked in its studio dropdown.
    // Office-only: runners cannot edit location, so blocking them would trap
    // them behind a field that isn't theirs (same logic as the hidden
    // eng-rate warning).
    if (!runner) {
      const venueless = stRows.filter(r =>
        r.studio !== '' && (r.date || '') !== '' &&
        !((r.location || booking.location || '').trim()),
      )
      if (venueless.length > 0) {
        setSaving(false)
        setTimeErrorRows(new Set(venueless.map(r => r.id)))
        setTimeErrorMsg('Pick a venue for each studio day (the studio dropdown — e.g. "Paramount · A"). Without a venue the session never appears on the calendar.')
        return false
      }

      setTimeErrorRows(new Set())
      setTimeErrorMsg(null)

      // ── CONFIRMING NEEDS START AND END TIMES ON EVERY DAY (Eli, 2026-09-03)
      // The failure this exists to stop: a session confirmed with blank times
      // that lands on the runner to guess. Every dated studio day needs both
      // From and To. Tentative saves freely (deals close before times settle);
      // lockouts are exempt entirely (woNeedsTimes — Mustard's times are
      // runner-entered live). Office-only: runners cannot set the status.
      // Per DAY (2026-09-19): only the days that are effectively confirmed
      // need their times; a tentative day inside a confirmed run does not.
      const confirmedRows = stRows.filter(r => effDayStatus(r) === 'confirmed')
      if (woNeedsTimes(wo.session_status) || confirmedRows.length > 0) {
        const startProblem = confirmStartProblem('confirmed', confirmedRows)
        if (startProblem) {
          setSaving(false)
          setTimeErrorRows(new Set(startProblem.rowIds))
          setTimeErrorMsg(startProblem.message)
          return false
        }
      }

      // ── A CONFIRMED SESSION NEEDS A CLIENT ON FILE (Eli, 2026-09-18) ──
      // "people are just double-clicking a square, typing a name (spelled
      // wrong, first name only, nickname) — we need to prevent this." A
      // name alone is not a client: billing, COD collection and the CRM all
      // key on the profile. Lockouts are confirmed sessions too. Office-only
      // — runners never touch the client block.
      //
      // HOLDS TOO (Eli, 2026-11-17). The Sep 18 rule let a tentative save
      // with just a name ("holds are fast by design"). Now a hold writes a
      // Hot lead to the CRM, and a lead needs a client behind it — Eli:
      // "we need to force staff to input correctly... sessions that go on
      // cals immediately are def returning regulars, so it should be easy
      // to have the client autofilled." Tour / Tech / Open Hrs are internal
      // and never stop.
      const anyConfirmedDay = wo.session_status === 'lockout' || stRows.some(r => r.studio !== '' && r.date && effDayStatus(r) === 'confirmed')
      const anyClientDay = anyConfirmedDay || stRows.some(r => r.studio !== '' && r.date && effDayStatus(r) === 'tentative')
      if (anyClientDay && !wo.client_id) {
        setSaving(false)
        setClientStop(true)
        return false
      }
    }

    setSaving(true)
    const id = woIdRef.current

    // ── Build every payload client-side (values computed here, single source),
    // then apply them in ONE all-or-nothing call to save_work_order_atomic.
    const woUpdate = {
      invoice_number: wo.invoice_number || null,
      session_date: wo.session_date || null,
      studios: wo.studios,
      from_time: wo.from_time || null,
      to_time: wo.to_time || null,
      engineer: wo.engineer || null,
      second_engineer: wo.second_engineer || null,
      producer: wo.producer || null,
      payment_status: wo.payment_status,
      food_budget: wo.food_budget,
      food_amount: wo.food_amount ? parseFloat(wo.food_amount) : null,
      food_fee_pct: wo.food_fee_pct.trim() === '' ? null : wo.food_fee_pct.trim(),
      client: wo.client || null,
      artist: wo.artist || null,
      label: wo.label || null,
      ordered_by: wo.ordered_by || null,
      // Written as a trio or not at all. A kind with no value (or the reverse)
      // is a half-applied discount, which is the state most likely to be read
      // as "no discount" on one screen and "some discount" on another.
      ...(() => {
        const v = stripCurrency(wo.discount_value)
        const live = !!wo.discount_kind && v != null && v > 0
        return {
          discount_kind: live ? wo.discount_kind : null,
          discount_value: live ? v : null,
          discount_label: live ? (wo.discount_label || null) : null,
        }
      })(),
      po_number: wo.po_number || null,
      no_po_needed: wo.no_po_needed,
      phone: wo.phone || null,
      email: wo.email || null,
      session_notes: wo.session_notes || null,
      booking_notes: wo.booking_notes || null,
      print_name: wo.print_name || null,
      signature_data: wo.signature_data || null,
      needs_attention_notes: wo.needs_attention_notes || null,
      // Session-level fields now owned by the WO
      session_status: wo.session_status || null,
      session_type: wo.session_type || null,
      client_id: wo.client_id,
      is_srs: wo.is_srs,
      cod_method: wo.cod_method || null,
      anr_contact_id: wo.anr_contact_id,
      anr_admin_contact_id: wo.anr_admin_contact_id,
      updated_at: new Date().toISOString(),
    }

    // Studio time rows — upserts (RPC conflicts on id; uniform key set required).
    // oneLine() on session_info: single-line semantics, and a persisted line
    // break crashed the WinAnsi PDF build (WO-1064, 2026-09-07).
    const stPayloads = stRows.map(r => ({
      id: r.id,
      studio: r.studio, location: r.location || null, eng_name: r.eng_name || null, eng_role: r.eng_role, date: r.date, session_info: oneLine(r.session_info),
      from_time: r.from_time, to_time: r.to_time, times_tbd: r.times_tbd === true, day_status: r.day_status ?? null,
      total_hours: r.total_hours, rate: r.rate, rate_daily: r.rate_daily || null,
      row_rate_type: r.row_rate_type,
      charge: r.charge,
      sort_order: r.sort_order,
      day_count: r.day_count ?? null,
      ot_rate: r.ot_rate ? parseFloat(r.ot_rate.replace(/[^0-9.]/g, '')) || null : null,
      ot_hours: r.ot_hours ? parseFloat(r.ot_hours) || null : null,
      // NULL = the 12h default, so a normal lockout stores nothing (migration
      // 20260914120000). Only a real exception takes up a value.
      included_hours: r.included_hours ? parseFloat(r.included_hours.replace(/[^0-9.]/g, '')) || null : null,
      ot_charge: r.ot_charge ?? null,
      eng_hours: r.eng_hours ?? null,
      eng_rate: r.eng_rate || null,
      eng_charge: r.eng_charge ?? null,
      eng_from_time: r.eng_from_time || null,
      eng_to_time: r.eng_to_time || null,
      actual_from_time: r.actual_from_time || null,
      actual_to_time: r.actual_to_time || null,
      no_show: r.no_show === true,
      admin_checked: r.admin_checked,
      admin_locked: r.admin_locked,
      eng_visible: r.eng_visible,
      bundle_id: r.bundle_id ?? null,
    }))

    // Blanket-rate bundles: upserted BEFORE the rows that reference them
    // (the RPC orders it), deleted after. Amount is numeric in the DB.
    // ot_amount is WRITTEN from bundleOt when an OT rate is set (2026-11-05),
    // so billing, allocation-on-load and the PDF keep reading one number.
    const bundlePayloads = bundles.filter(b => b.date).map(b => {
      const ot = bundleOt(b, stRows.filter(r => r.date === b.date && (r.studio || '').trim()))
      const covered = parseFloat((b.covered_hours || '').replace(/[^0-9.]/g, ''))
      const ovh = parseFloat((b.ot_hours || '').replace(/[^0-9.]/g, ''))
      return {
        id: b.id, date: b.date, amount: stripCurrency(b.amount) ?? 0, ot_amount: ot.amount, label: oneLine(b.label) || null,
        ot_rate: stripCurrency(b.ot_rate) || null,
        covered_hours: isNaN(covered) ? null : covered,
        ot_hours_override: isNaN(ovh) ? null : ovh,
      }
    })
    const bundleDeletes = deletedBundleIdsRef.current.filter(id => !bundles.some(b => b.id === id))

    // Rental + payment rows that have content — upserts.
    const rentPayloads = rentRows.filter(r => r.item || r.charge).map(r => ({
      // HALF A DAY IS A QUANTITY (Lori, 2026-11-23): parseInt turned 0.5 into 0 →
      // null, so the row saved its 435 charge and lost the qty that made it.
      // rental_rows.qty is numeric as of migration 20261123120000.
      id: r.id, qty: parseFloat(String(r.qty).replace(/[^0-9.]/g, '')) || null, item: oneLine(r.item) || null, supplier: oneLine(r.supplier) || null, dates_used: oneLine(r.dates_used) || null, rate: r.rate || null, charge: parseFloat(r.charge) || null,
    }))
    const payPayloads = payRows.filter(p => p.payment_type || p.amount).map(p => ({
      id: p.id, payment_type: p.payment_type || null, amount: stripCurrency(p.amount), memo: oneLine(p.memo) || null, last_four: p.last_four || null,
      fee_amount: stripCurrency(p.fee_amount),
    }))

    // Projection (Step 5b): one WO → one booking card per room-run. Only when a
    // booking is resolvable — without it the RPC skips all card writes.
    const projection = booking.id ? buildBookingProjection(id) : null

    const { error: saveErr } = await supabase.rpc('save_work_order_atomic', {
      p_wo_id: id,
      p_wo: woUpdate,
      p_primary_booking_id: primaryBookingIdRef.current,
      p_primary_card: projection?.primaryCard ?? null,
      p_st_rows: stPayloads,
      p_rentals: rentPayloads,
      p_payments: payPayloads,
      p_secondary_cards: projection?.secondaryCards ?? [],
      p_bundles: bundlePayloads,
      p_bundle_deletes: bundleDeletes,
    })
    // All-or-nothing: on failure NOTHING was written — keep the popup open so
    // the user's edits aren't lost, and let them retry.
    if (!dbResult('Saving work order', saveErr)) { setSaving(false); return false }

    // Runner mode: keep the wo_flag row in step with the needs-attention note
    // on EVERY save, not just Submit — the old runner page did this in its one
    // save path and the office relies on the flag appearing promptly.
    if (runner) await syncRunnerFlag()

    // The lead that produced this session is marked booked HERE — on a successful
    // save — rather than when Start Booking was pressed. Opening a WO to check a
    // rate and backing out must not close the lead out of the pipeline.
    //
    // Deliberately a separate write, not part of save_work_order_atomic: the RPC
    // is the all-or-nothing unit for the WO + its line items + the booking cards,
    // and a CRM status change is not part of that unit. A failure here must not
    // roll back a saved session — it just reports and leaves the lead as-is.
    // THE LINKED STRING (Eli, 2026-11-17): "when a session gets added to the
    // cal it goes on the CRM based on its status. tentative → hot lead,
    // confirmed → booked, and the CRM auto-switches to booked once we change
    // it on the cal." One lead per work order, linked both ways, and the
    // lead's status FOLLOWS the calendar from then on:
    //   hold (tentative days only)  → Hot      (follow-up cadence as usual)
    //   any day confirmed / lockout → Booked
    //   cancelled                   → Dead if it was booked, Cold if it was
    //                                 still a hold (a hold that fell through
    //                                 is a lead gone cold, not a lost booking)
    // This applies whether the lead came first (Start Booking from the CRM,
    // `leadId`) or the session did (the calendar wrote the lead). Before
    // today a CRM-started booking was marked Booked on its first save even
    // as a hold; now it waits for the confirm, like everything else.
    // Separate writes from the atomic save on purpose: a CRM row failing
    // must never un-save a session.
    const datedRows = stRows.filter(r => r.studio !== '' && r.date)
    const anyConfirmed = wo.session_status === 'lockout' || datedRows.some(r => effDayStatus(r) === 'confirmed')
    const anyTentative = !anyConfirmed && datedRows.some(r => effDayStatus(r) === 'tentative')
    // `pulledLead` (2026-12-21): the open lead found when the client was picked
    // on a calendar-started session. From here it is treated exactly like a
    // lead that came through Start Booking — and because linkedLead is set, the
    // "written for you" block below does not write a second CRM line.
    const linkedLead = leadId ?? wo.lead_id ?? pulledLead?.id ?? null

    if (!runner && linkedLead) {
      if (wo.session_status === 'cancelled') {
        // Two writes because the destination depends on where it was.
        const { error: deadErr } = await supabase.from('leads')
          .update({ status: 'dead' }).eq('id', linkedLead).eq('status', 'booked')
        dbResult('Closing the CRM lead', deadErr)
        const { error: coldErr } = await supabase.from('leads')
          .update({ status: 'cold' }).eq('id', linkedLead).in('status', ['hot', 'warm', 'uncontacted'])
        dbResult('Cooling the CRM lead', coldErr)
      } else if (anyConfirmed) {
        const { error: leadErr } = await supabase
          .from('leads')
          .update({ status: 'booked', keep_hot_until: null, work_order_id: id })
          .eq('id', linkedLead).neq('status', 'dead')
        dbResult('Marking lead booked', leadErr)
      } else if (anyTentative) {
        // A hold: make sure the lead is linked and is at least Hot. A lead
        // that was Booked and whose session slipped back to a hold stays
        // Booked — un-booking is a human call, not a save side-effect.
        const { error: holdErr } = await supabase
          .from('leads')
          .update({ status: 'hot', work_order_id: id })
          .eq('id', linkedLead).in('status', ['warm', 'cold', 'uncontacted'])
        dbResult('Marking lead hot', holdErr)
      }
      if (!wo.lead_id) {
        await supabase.from('work_orders').update({ lead_id: linkedLead }).eq('id', id)
        setWo(w => w ? { ...w, lead_id: linkedLead } : w)
        // A PULLED lead is tied back to this work order whatever its heat. The
        // hold write above skips a lead that is already Hot, which would leave
        // it looking unclaimed and let a second session pull it. One line on
        // the lead's activity says where the booking came from.
        if (pulledLead && pulledLead.id === linkedLead && wo.session_status !== 'cancelled') {
          const { error: tieErr } = await supabase.from('leads')
            .update({ work_order_id: id }).eq('id', linkedLead).is('work_order_id', null)
          dbResult('Linking the CRM lead', tieErr)
          const who = (profile?.display_name || '').trim() || 'Office'
          const { error: actErr } = await supabase.from('lead_activity')
            .insert({ lead_id: linkedLead, type: 'system', note: `${who} - Booked from the calendar. Booking notes copied to the session.` })
          dbResult('Logging on the CRM lead', actErr)
        }
      }
    }

    // ── THE CRM LINE, WRITTEN FOR YOU (Eli, 2026-09-18, extended 2026-11-17):
    // a session with a client on file and no lead behind it writes ONE lead —
    // Booked when any day is confirmed, Hot when it is still a hold — source
    // 'Calendar', linked both ways, remembered on the work order so a re-save
    // never writes a second.
    if (!runner && !linkedLead && wo.client_id && wo.session_status !== 'cancelled' && (anyConfirmed || anyTentative)) {
      await writeCalendarLead(id, anyConfirmed ? 'booked' : 'hot')
    }

    // ── History (lib/woActivity): diff the baselines against what was just
    // written, BEFORE they are re-baselined below. Fire-and-forget — a lost
    // history line must never fail or delay the save it describes. An empty
    // diff writes nothing (opening to look is not history).
    {
      const woAfter = woAuditView(wo as unknown as Record<string, unknown>)
      const changes = diffWoForSave({
        woBefore: woSnapRef.current,
        woAfter,
        rowsBefore: originalStRowsRef.current,
        rowsAfter: stRows,
        rowsDeleted: deletedRowsRef.current,
      })
      if (changes.length > 0) {
        void logWoActivity({
          workOrderId: id,
          actorId: profile?.id ?? null,
          actorName: profile?.display_name || (runner ? '' : 'Office'),
          source: runner ? 'runner' : 'office',
          kind: 'saved',
          afterInvoice: hadInvoiceRef.current,
          changes,
        })
      }
      woSnapRef.current = woAfter
    }

    originalStRowsRef.current = stRows
    deletedRowsRef.current = []
    setDirtyFields(new Set())
    // Re-baseline the live-merge: everything just written IS the database now.
    paySnapRef.current = JSON.stringify(payRows)
    rentSnapRef.current = JSON.stringify(rentRows)
    bundlesDirtyRef.current = false
    deletedBundleIdsRef.current = []
    setSaving(false)
    savedOnceRef.current = true // it is a real hold / session now, never a draft again
    onSaved?.()
    if (close) onClose()
    return true
  }

  const saveOnly = () => handleClose(false)
  handleCloseRef.current = handleClose

  /**
   * Has anything been touched? Drives the Close prompt and the greyed-out
   * Complete button.
   *
   * DELIBERATELY FAIL-SAFE: when this says "clean", Close still SAVES rather
   * than discarding (see handleCloseButton). So a signal this misses costs a
   * redundant write, never someone's work. Greying a button on an imperfect
   * detector is a hint; discarding data on one is a bug you find out about from
   * the person who lost an hour.
   */
  function isDirty(): boolean {
    if (dirtyFields.size > 0) return true
    if (deletedRowsRef.current.length > 0) return true
    if (bundlesDirtyRef.current) return true
    return JSON.stringify(stRows) !== JSON.stringify(originalStRowsRef.current)
  }
  // isDirty() PLUS the payment and rental tables (2026-10-21). Those two keep
  // their own load-time snapshots rather than dirtyFields; blank placeholder
  // rows are ignored on both sides, like refreshFromDb does. Complete uses
  // this; the Close button keeps isDirty() because a "clean" Close still
  // saves those tables anyway (see handleClose).
  function isDirtyAll(): boolean {
    if (isDirty()) return true
    const meaningful = (json: string, keep: (r: any) => boolean) => {
      try { return JSON.stringify((JSON.parse(json || '[]') as any[]).filter(keep)) } catch { return '[]' }
    }
    const payKeep = (p: any) => !!(p.payment_type || p.amount)
    const rentKeep = (r: any) => !!(r.item || r.charge)
    if (JSON.stringify(payRows.filter(payKeep)) !== meaningful(paySnapRef.current, payKeep)) return true
    if (JSON.stringify(rentRows.filter(rentKeep)) !== meaningful(rentSnapRef.current, rentKeep)) return true
    return false
  }

  /**
   * CLOSE ONLY ASKS WHEN SOMETHING CHANGED (ruling 2026-08-11).
   *
   * Eli: "we will be opening and closing regularly just to check info, view to
   * approve — so I want a clear path for 'I'm updating this' and one for 'I'm
   * viewing this'." A prompt on every close would be a tax on the frequent path
   * to protect the rare one, and a dialogue people see fifty times a week is a
   * dialogue they dismiss without reading. So: nothing changed, it just closes.
   */
  /**
   * BACKING OUT OF AN UNSAVED NEW BOOKING REMOVES IT (Eli, 2026-12-21).
   * Goes through remove_hold() like every other hold removal — lib/deleteSession
   * forbids a client-side delete on work_orders / bookings — so it is kept in
   * the billing hub's Removed holds log like any other. The dates are read
   * from the database first because remove_hold refuses a list that does not
   * match what the hold has now. If it cannot be removed the form stays open,
   * says why, and is an ordinary hold from then on; nothing happens silently.
   */
  async function discardDraft(): Promise<void> {
    if (discardingRef.current) return
    discardingRef.current = true
    try {
      const woId = woIdRef.current
      if (!woId) {
        // No work order was ever made for it: only the calendar card exists.
        if (booking.id && !(await deleteBlock(booking))) return
        toast('Not booked. Nothing was added to the calendar.')
        onSaved?.(); onClose()
        return
      }
      refreshGenRef.current += 1
      const { data: rows, error: readErr } = await supabase.from('studio_time_rows').select('date').eq('work_order_id', woId)
      if (!dbResult('Reading the unsaved booking', readErr)) return
      const dates = Array.from(new Set(((rows ?? []) as { date: string | null }[]).map(r => String(r.date ?? '')).filter(Boolean)))
      const res = await removeHold(woId, dates, true)
      refreshGenRef.current += 1
      if (!res.ok) {
        // Could not take it back off (a payment was added, a role that may not
        // remove holds…). Say so, and stop treating it as a draft so the next
        // Close is an ordinary one — nobody gets trapped in the form.
        savedOnceRef.current = true
        toast(`This unsaved booking could not be removed (${res.reason ?? 'unknown error'}). It is on the calendar as a hold.`)
        return
      }
      toast('Not booked. Nothing was added to the calendar.')
      onSaved?.()
      onClose()
    } finally {
      discardingRef.current = false
    }
  }

  function handleCloseButton() {
    // An unsaved new booking never saves itself on a click-away (2026-12-21).
    // Untouched, it just goes. With something typed, the question is asked.
    if (isDraft()) {
      if (isDirty() || !!wo?.client_id) { setConfirmClose(true); return }
      discardDraft()
      return
    }
    if (isDirty()) { setConfirmClose(true); return }
    handleClose()
  }
  // Report the dirty flag to a host that asked for it (see the prop). Runs
  // after every render ON PURPOSE — isDirty reads refs as well as state, so no
  // dependency list can describe it — and only speaks when the answer changes.
  const lastDirtyRef = useRef(false)
  useEffect(() => {
    if (!onDirtyChange) return
    // isDirty() deliberately ignores payments and rentals — it is fail-safe
    // only because a "clean" Close still SAVES. A host that unmounts this
    // work order does not save, so for the host those rows count too. Blank
    // placeholder rows are ignored on both sides, like refreshFromDb does.
    const meaningful = (json: string, keep: (r: any) => boolean) => {
      try { return JSON.stringify((JSON.parse(json || '[]') as any[]).filter(keep)) } catch { return '[]' }
    }
    const payKeep = (p: any) => !!(p.payment_type || p.amount)
    const rentKeep = (r: any) => !!(r.item || r.charge)
    const payDirty = JSON.stringify(payRows.filter(payKeep)) !== meaningful(paySnapRef.current, payKeep)
    const rentDirty = JSON.stringify(rentRows.filter(rentKeep)) !== meaningful(rentSnapRef.current, rentKeep)
    const d = isDirty() || payDirty || rentDirty
    if (d !== lastDirtyRef.current) { lastDirtyRef.current = d; onDirtyChange(d) }
  })

  async function handleCancel() {
    // Cancel / X / "Don't book" on a new booking nobody saved: no hold at all.
    if (isDraft()) { await discardDraft(); return }
    const originalIds = new Set(originalStRowsRef.current.map(r => r.id))
    const added = stRows.filter(r => !originalIds.has(r.id))
    if (added.length) {
      await supabase.from('studio_time_rows').delete().in('id', added.map(r => r.id))
    }
    if (deletedRowsRef.current.length > 0) {
      // PUT BACK WHAT WAS SAVED (2026-10-06). "Delete day" removes rows from
      // the database at once and Cancel re-inserts them. Three things were
      // wrong with how:
      //   · it re-inserted the row as it stood ON SCREEN at deletion, unsaved
      //     edits included, and from a field list that had fallen behind the
      //     table — a submitted night came back "Not submitted", with no
      //     Arrived / Left. Now it restores the SAVED copy, whole (parked by
      //     deleteStRow / deleteDayRows at the moment of the delete);
      //   · a row added and deleted in the same sitting was "restored" too:
      //     a phantom billable day on the work order. Only rows that were in
      //     the database when this opened go back;
      //   · the insert was unchecked, so a day that failed to come back was
      //     simply gone. Now it says so and STAYS OPEN — and because it is an
      //     upsert that ignores rows already there, pressing Cancel again is
      //     safe.
      // deletedRowsRef already holds the saved copies (parked at delete time,
      // before any refresh could drop them from the baseline). One per id.
      const seen = new Set<string>()
      const toRestore = deletedRowsRef.current.filter(r => (seen.has(r.id) ? false : (seen.add(r.id), true)))
      const restored = await Promise.all(toRestore.map(r =>
        supabase.from('studio_time_rows').upsert({
          id: r.id,
          work_order_id: woIdRef.current!,
          studio: r.studio, location: r.location || null, eng_name: r.eng_name || null, eng_role: r.eng_role, date: r.date, session_info: oneLine(r.session_info),
          from_time: r.from_time, to_time: r.to_time, times_tbd: r.times_tbd === true, day_status: r.day_status ?? null,
          total_hours: r.total_hours, rate: r.rate,
          rate_daily: r.rate_daily || null,
          row_rate_type: r.row_rate_type,
          charge: r.charge,
          sort_order: r.sort_order,
          day_count: r.day_count ?? null,
          ot_rate: r.ot_rate ? parseFloat(r.ot_rate.replace(/[^0-9.]/g, '')) || null : null,
          ot_hours: r.ot_hours ? parseFloat(r.ot_hours) || null : null,
          included_hours: r.included_hours ? parseFloat(r.included_hours.replace(/[^0-9.]/g, '')) || null : null,
          ot_charge: r.ot_charge ?? null,
          eng_hours: r.eng_hours ?? null,
          eng_rate: r.eng_rate || null,
          eng_charge: r.eng_charge ?? null,
          eng_from_time: r.eng_from_time || null,
          eng_to_time: r.eng_to_time || null,
          admin_checked: r.admin_checked,
          admin_locked: r.admin_locked,
          eng_visible: r.eng_visible,
          status: r.status ?? 'in_progress',
          submitted_by_name: r.submitted_by_name ?? null,
          submitted_at: r.submitted_at ?? null,
          submitted_for_runner: r.submitted_for_runner === true,
          actual_from_time: r.actual_from_time || null,
          actual_to_time: r.actual_to_time || null,
          no_show: r.no_show === true,
          // The SAVED row's bundle: it exists in the database (bundles are
          // only created or removed on Save), so the link is safe to restore.
          bundle_id: r.bundle_id ?? null,
        }, { onConflict: 'id', ignoreDuplicates: true })
      ))
      const failed = restored.find(x => x.error)
      if (failed) { dbResult('Putting a deleted day back', failed.error); return }
      deletedRowsRef.current = []
    }
    setStRows(originalStRowsRef.current)
    onClose()
  }

  // ── Derived totals ─────────────────────────────────────────────────────────

  // Money math lives in lib/woTotals (extracted 2026-08-10) so My Day's balances
  // queue computes a balance the same way this screen displays one.
  //
  // NO FALLBACK RATE (2026-08-13). This used to read
  // `liveForm?.engineer_rate || booking.engineer_rate`. BOTH are dead: the
  // booking form is deleted, `liveForm` is the leftover form-data shape, and
  // `buildBookingProjection` never writes `bookings.engineer_rate`. Staffing
  // lives ONLY in the Studio Time table (CLAUDE.md).
  //
  // It was not harmless. Billing, the invoice and the PDF all compute from the
  // ROWS, so a work order whose row had no rate but whose pre-rebuild booking
  // still carried the retired $55 default showed an engineer charge on this
  // screen that nothing downstream would ever bill. Three work orders were in
  // that state (WO-1001, WO-1002, WO-1008 — all open, none invoiced).
  const woTotals = computeWoTotals({
    studioRows: stRows,
    rentalRows: rentRows,
    paymentRows: payRows,
    // Food receipts + service fee join the total (2026-09-28, WO-1253).
    expenseRows: expenses,
    foodFeePct: wo?.food_fee_pct,
    // Read from `wo` (live state), not the booking — the discount is a property
    // of the invoice, and it must move the totals as you type it, not after a
    // save round-trip.
    discount: { kind: (wo as any)?.discount_kind ?? null, value: (wo as any)?.discount_value ?? null },
  })

  /** Cancelled sessions are BILLABLE now (2026-09-10) — a kill fee is the house
   *  norm — so the WO shows them like any other. This only drives copy. */
  const sessionIsCancelled = (wo?.session_status || booking.status) === 'cancelled'

  // Live, derived — no state, so they cannot get stale behind an edit.
  // Duplicates outrank a missing rate: being charged twice is a bigger error
  // than not being charged, and fixing it usually removes the other one too.
  const engRateWarning = missingEngRatesMessage(findMissingEngRates(stRows))
  const dupStaffWarning = duplicateStaffMessage(findDuplicateStaffLines(stRows))
  const stTotal = woTotals.studio
  const engTotal = woTotals.engineer
  const rentTotal = woTotals.rentals
  const cardFeesTotal = woTotals.cardFees
  const grandTotal = woTotals.grand
  const totalPaid = woTotals.paid
  const balanceDue = woTotals.balance

  // ── 3% COD card surcharge (Eli, 2026-08-26; direction flipped 2026-09-24) ──
  // COD only — billing/label sessions never carry the fee. Staff type the
  // BASE (what the client is paying toward the balance); on a card row the
  // 3% goes on top (cardTotalForBase) and the row says what to run on the
  // terminal. Stored shape is unchanged: payment_rows.amount = what hit the
  // card, fee_amount = the fee inside it. (Aug 26 → Sep 24 it was the other
  // way round — type the charged amount, carve the fee out — and a deposit
  // typed as its base quietly cost the studio the fee.) The number for the
  // FULL balance lives in the COLLECT block at the top of Payments (below).
  // wo is still null on the first render (before initWO resolves) — this block
  // sits ABOVE the loading/early returns, so it must never dereference wo bare.
  const isCodWo = wo?.payment_status === 'COD'

  // ── THE COLLECT DISPLAY (Eli, 2026-09-14; mock docs/design-refs/
  // wo-collect-display-options.html, option A) ──────────────────────────────
  // THE FAILURE: a runner read "Balance Due $180.00", quoted it, ran $180 on
  // the terminal, THEN picked Credit Card — and the row derived the 3% out of
  // the $180 charged, so the studio ate $5.24. The bug was TIME: the cash
  // number was bold on open, the card number a small line under it, and the
  // fee chip only appeared after the method pick. Two numbers, two moments.
  //
  // THE RULE: never show one without the other. Both amounts, equal weight,
  // BEFORE any selection; then the method pick fills the matching amount.
  //
  // LIVE (Eli, 2026-09-24: "that big section should always show the
  // balance — one for cash and Zelle, one for card"). From Sep 14 to today it
  // was computed from the PERSISTED payments only, so typing a $333 deposit
  // moved the Balance due line but not this block — it kept quoting the full
  // $1,110 / $1,143.30 until Save. The Sep 14 reason for freezing it (picking
  // Cash on a new row pre-filled $180, the live balance dropped to $0, and
  // switching that row to Credit Card pre-filled… $0) is solved at the root
  // instead: a row's pre-fill is computed from the balance EXCLUDING THAT ROW
  // (collectBaseExcluding), so it can never eat itself. The block itself
  // reads every row, saved or not — it is the balance as the sheet stands.
  //
  // Nothing about the money model changes: the 3% still attaches to each
  // PAYMENT (payment_rows.fee_amount), never the invoice.
  const persistedPay: PayRow[] = (() => {
    try { return paySnapRef.current ? (JSON.parse(paySnapRef.current) as PayRow[]) : [] } catch { return [] }
  })()
  const collectDiscount = { kind: (wo as any)?.discount_kind ?? null, value: (wo as any)?.discount_value ?? null }
  const collectTotals = computeWoTotals({
    studioRows: stRows,
    rentalRows: rentRows,
    paymentRows: payRows,
    // FOOD IS OWED TOO (2026-10-06). The totals block learned this on
    // 2026-09-28 (WO-1253); this block and collectBaseExcluding below did not,
    // so on a COD work order with a food budget COLLECT quoted less than
    // Balance Due, the method pick pre-filled the smaller number, and the
    // card-amount warning called the correct payment an overpayment. COD
    // sessions rarely carry food — which is exactly when nobody would notice.
    expenseRows: expenses,
    foodFeePct: wo?.food_fee_pct,
    discount: collectDiscount,
  })
  /** What the client owes now, by cash / Zelle / check. */
  const collectBase = collectTotals.balance > 0 ? parseFloat(collectTotals.balance.toFixed(2)) : 0
  /** What to run on the card so the base above is what the studio keeps. Any work order. */
  // THE FEE FOLLOWS THE PAYMENT, NOT THE CLIENT (Eli, 2026-10-28, WO-1432:
  // "the 3% fee needs to be available for all payments. its a payment thing,
  // not client type"). Built COD-only on 2026-08-26 because labels pay by
  // ACH/wire — a label paying by card owes the 3% the same as anyone.
  const collectCard = collectBase > 0 ? cardTotalForBase(collectBase) : 0
  const collectPaidCount = payRows.filter(p => (stripCurrency(p.amount) ?? 0) > 0).length
  const collectUnsaved = payRows.filter(p => (stripCurrency(p.amount) ?? 0) > 0 && !persistedPay.some(q => q.id === p.id)).length
  /** The balance with ONE row taken out — what that row should be pre-filled
   *  with, and what its dropdown labels quote. */
  function collectBaseExcluding(rowId: string): number {
    const t = computeWoTotals({ studioRows: stRows, rentalRows: rentRows, paymentRows: payRows.filter(p => p.id !== rowId), expenseRows: expenses, foodFeePct: wo?.food_fee_pct, discount: collectDiscount })
    return t.balance > 0 ? parseFloat(t.balance.toFixed(2)) : 0
  }
  /** The amount a method pick would collect for a given row: card methods get
   *  the card total of the balance excluding that row. */
  function collectAmountFor(method: string, rowId: string): number {
    const base = collectBaseExcluding(rowId)
    return CARD_PAY_TYPES.includes(method) && base > 0 ? cardTotalForBase(base) : base
  }
  /** A row that is not yet in the database — the collection in progress. */
  const isUnsavedPay = (id: string) => !persistedPay.some(p => p.id === id)
  /** The method of the row being filled in right now, to light its line. */
  const collectPicked = (() => {
    for (let i = payRows.length - 1; i >= 0; i--) {
      const p = payRows[i]
      if (p.payment_type && isUnsavedPay(p.id)) return CARD_PAY_TYPES.includes(p.payment_type) ? 'card' : 'cash'
    }
    return null as 'card' | 'cash' | null
  })()

  /** Re-derive a payment row's amount + fee FROM ITS BASE (Eli, 2026-09-24).
   *  Card (any work order, since 2026-10-28) → the 3% goes on top: amount = base × 1.03, fee = the
   *  difference — so a 30% deposit typed as $333.00 runs $342.99 on the card
   *  and the balance drops by exactly $333.00. Anything else → amount = base,
   *  no fee. (Before this the runner typed what the terminal charged and the
   *  fee was carved OUT of it; typing the base then cost the studio the fee.) */
  function withCardFee(row: PayRow): PayRow {
    const base = stripCurrency(row.base) ?? 0
    const baseStr = base > 0 ? formatCurrency(String(base)) : ''
    if (!CARD_PAY_TYPES.includes(row.payment_type) || !(base > 0)) {
      return { ...row, amount: baseStr, fee_amount: '' }
    }
    const charged = cardTotalForBase(base)
    const fee = parseFloat((charged - base).toFixed(2))
    return { ...row, amount: formatCurrency(String(charged)), fee_amount: fee > 0 ? formatCurrency(String(fee)) : '' }
  }
  /** Waive the fee on a card row: the base is what hits the card. */
  function withFeeWaived(row: PayRow): PayRow {
    const base = stripCurrency(row.base) ?? 0
    return { ...row, amount: base > 0 ? formatCurrency(String(base)) : '', fee_amount: '' }
  }
  /** "IS THAT THE CARD AMOUNT?" (Eli, 2026-10-06). A $410 session, paid 30% /
   *  70% by card: $126.69 and $295.61 ran on the terminal — correct, $422.30 —
   *  and those two receipt numbers were then typed into Toward balance, which
   *  put the 3% on a second time. The sheet read $434.97 paid and a −$12.30
   *  balance, and nothing on it said why. The box takes the amount BEFORE the
   *  fee; this catches the two ways a fee-inclusive number shows itself:
   *    · it OVERPAYS — more than the balance without this row; or
   *    · it is not whole dollars, but it is exactly a whole-dollar amount + 3%
   *      (a deposit, which overpays nothing — $126.69 = $123.00 × 1.03).
   *  A WARNING, NEVER A BLOCK: a client can overpay on purpose, and about one
   *  odd-cents amount in a hundred is a coincidence. `fix` is the amount before
   *  the fee, offered as one tap only when it is plausibly what they meant.
   *  COD card rows carrying a fee only — a waived fee or a cash row has no
   *  second number to confuse. Reads the row as it stands after blur. */
  function payRowWarning(row: PayRow): { text: string; fix: number | null } | null {
    if (!CARD_PAY_TYPES.includes(row.payment_type) || !row.fee_amount) return null
    const base = stripCurrency(row.base) ?? 0
    if (!(base > 0)) return null
    const fmt = (n: number) => formatCurrency(String(parseFloat(n.toFixed(2))))
    const owed = collectBaseExcluding(row.id)
    const inner = parseFloat((base / (1 + CARD_FEE_RATE)).toFixed(2))
    const innerRoundTrips = Math.abs(cardTotalForBase(inner) - base) < 0.006
    const innerWhole = innerRoundTrips && Math.abs(inner - Math.round(inner)) < 0.006 && Math.abs(base - Math.round(base)) > 0.006
    const over = base - owed > 0.006
    if (over) {
      const matchesCardTotal = owed > 0 && Math.abs(cardTotalForBase(owed) - base) < 0.011
      const fix = matchesCardTotal ? owed : (innerWhole || (innerRoundTrips && inner - owed < 0.006)) ? inner : null
      return {
        text: `${fmt(base)} is ${fmt(base - owed)} more than the balance.`
          + (fix != null ? ` If ${fmt(base)} is what ran on the card, the amount before the 3% is ${fmt(fix)}.` : ' This box is the amount before the 3% card fee.'),
        fix,
      }
    }
    if (innerWhole) {
      return { text: `Is ${fmt(base)} what ran on the card? Then the amount before the 3% is ${fmt(inner)} - the fee is added for you.`, fix: inner }
    }
    return null
  }

  // Food budget math — spent is the expense rows' sum; remaining against
  // wo.food_amount. Text money fields, parsed the same way everywhere.
  const foodSpent = expenses.reduce((s, e) => s + (parseFloat((e.amount || '').replace(/[^0-9.-]/g, '')) || 0), 0)
  const foodBudgetNum = wo ? (parseFloat((wo.food_amount || '').replace(/[^0-9.-]/g, '')) || 0) : 0
  const foodRemaining = foodBudgetNum - foodSpent
  // The bill: receipts + the service fee (45% default, lib/woTotals; adjustable per WO). Budget stays vs receipts.
  const foodPct = foodFeePct(wo?.food_fee_pct)
  const foodFee = foodServiceFee(foodSpent, foodPct)
  const foodBilled = foodSpent + foodFee

  // ── Styles ────────────────────────────────────────────────────────────────

  // (`inp` deleted. Table cells now use `c-tin` — bare, per the §8 TABLE
  //  EXEMPTION; form fields use the `c-input c-inset2` well recipe.)

  // The single horizontal inset for every data table on this surface. Change it
  // here and headers, text cells and input cells all move together.
  const TCELL_X = 6
  const cellS: React.CSSProperties = {
    // 500 matches .c-tin — a computed cell (Hrs, OT Chg) and a typed cell must
    // carry the same weight or the row reads as two different kinds of data.
    padding: `3px ${TCELL_X}px`, fontSize: 11, fontFamily: 'Inter', fontWeight: 500, color: 'var(--c-fg)',
    display: 'flex', alignItems: 'center', minWidth: 0,
  }
  // A cell whose child is a .c-tin input: no inset of its own, because the input
  // carries it. Otherwise the inset would be applied twice and input columns
  // would sit 6px right of text columns — which is what was misaligned.
  const cellIn: React.CSSProperties = { ...cellS, padding: '3px 0' }
  // COLUMN HEADERS MATCH THE SECTION HEADERS (Eli, 2026-08-13). Same treatment
  // as `.c-lozenge` now that both are bare text (§16c): Inter 800, 0.1em, upper,
  // `--c-fg` at 45%. They used to be Archivo at `--c-fg-2`, which read as a
  // THIRD kind of type on a surface that already has display text and entry
  // text — and sat close enough to the entry text's weight to blur into it.
  // A header names a column; it should recede the same way a section name does.
  const thS: React.CSSProperties = {
    padding: `5px ${TCELL_X}px`, fontSize: 9, fontFamily: 'Inter, sans-serif', fontWeight: 800,
    letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--c-fg)', opacity: 0.45,
    display: 'flex', alignItems: 'center', minWidth: 0,
  }
  // Right-aligned header, for the money columns whose values are right-aligned.
  const thR: React.CSSProperties = { ...thS, justifyContent: 'flex-end' }
  function shortDate(d: string) {
    if (!d) return '—'
    const parts = d.split('-')
    if (parts.length < 3) return d
    return `${parseInt(parts[1], 10)}-${parseInt(parts[2], 10)}`
  }
  /**
   * THE DAY'S SUBMIT STATE, IN WORDS (Eli, 2026-09-17: "can we have the runner
   * name included in that tag on the rows in the WO?"). Replaces the coloured
   * dot on the day cards and the day sheet header. Approved wins; then
   * "Submitted · Hunter · 12:14 AM" from the row that was submitted last; and
   * for the office only, a past day nobody submitted reads "Not submitted" in
   * hot — the same rule as the billing hub's flag (lib/unsubmitted).
   */
  function dayStateTag(rows: StRow[], date: string, small = false) {
    if (rows.length === 0) return null
    const allApproved = rows.every(r => r.status === 'approved')
    const sub = rows.filter(r => r.status === 'submitted' || r.status === 'approved')
      .sort((a, b) => (b.submitted_at ?? '').localeCompare(a.submitted_at ?? ''))[0]
    const pill: React.CSSProperties = {
      fontSize: small ? 8.5 : 9, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase',
      borderRadius: 99, padding: small ? '2px 7px' : '3px 8px', whiteSpace: 'nowrap', flexShrink: 0, lineHeight: 1.4,
    }
    if (allApproved) return <span style={{ ...pill, background: 'var(--c-st-booked)', color: 'var(--c-chip-ink)' }}>Approved</span>
    if (sub) {
      // FIRST NAME + LAST INITIAL, ONE PLACE (Eli, 2026-10-02): the full name
      // made the tag a different width on every card, and a long one pushed
      // it onto a second line so it sat somewhere else each time. Now
      // "Terren L." and the tag is capped and ellipsised instead of wrapping;
      // the full name and date live in the title.
      const whoFull = (sub.submitted_by_name || '').trim()
      const parts = whoFull.split(/\s+/).filter(Boolean)
      const who = parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : whoFull
      const when = sub.submitted_at
        ? new Date(sub.submitted_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' })
        : ''
      const full = sub.submitted_at
        ? new Date(sub.submitted_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' })
        : ''
      return (
        <span title={`Submitted${whoFull ? ` by ${whoFull}` : ''}${sub.submitted_for_runner ? ' (the office, for the runner)' : ''}${full ? ` · ${full}` : ''}`}
          style={{ ...pill, background: 'var(--c-st-warm)', color: 'var(--c-chip-ink)', maxWidth: small ? 190 : 230, overflow: 'hidden', textOverflow: 'ellipsis', flexShrink: 1, minWidth: 0 }}>
          Submitted{who ? ` · ${who}` : ''}{when ? ` · ${when}` : ''}
        </span>
      )
    }
    if (!runner && date && date < opsToday() && rows.some(r => r.studio !== '')) {
      return <span style={{ ...pill, background: 'var(--c-st-hot)', color: 'var(--c-hot-text)' }}>Not submitted</span>
    }
    return null
  }
  /**
   * THE DAY'S OWN STATUS PILL (Eli, 2026-09-18: "move the confirmed / tentative
   * / cancelled bar to each day"). Confirmed / Tentative / Cancelled for one
   * date; the one that matches the session reads as inherited. Office only,
   * and only while the session is a session (not Tour/Tech/Open Hrs/Lockout).
   */
  function dayStatusPill(date: string, small = false) {
    if (!wo || runner || readOnly || !date || !perDayStatusAllowed(wo.session_status)) return null
    const rows = stRows.filter(r => r.date === date)
    if (rows.length === 0) return null
    const cur = effDayStatus(rows.find(r => r.studio !== '') ?? rows[0])
    return (
      <span className={`c-seg${small ? ' c-seg-tiny' : ''}`} style={{ flexShrink: 0 }} onClick={e => e.stopPropagation()}>
        {DAY_STATUSES.map(st => (
          <button key={st} type="button"
            className={cur === st ? `c-on ${statusFillClass(st)}` : ''}
            onClick={() => setDayStatus(date, st)}
            title={cur === st && !rows[0].day_status ? 'Same as the session' : undefined}
            style={{ cursor: 'pointer', fontSize: small ? 8 : 9, padding: small ? '3px 7px' : '4px 9px' }}
          >{st === 'confirmed' ? 'Confirmed' : st === 'tentative' ? 'Tentative' : 'Cancelled'}</button>
        ))}
      </span>
    )
  }
  // The day's review chip (2026-09-23): green "✓ Reviewed" once every row of
  // the day is locked, a dashed "Mark reviewed" until then. Office only, and
  // only on days that have happened — a future night has nothing to review.
  // Sits beside the status pill on the card and the sheet; stops the tap so
  // the card underneath doesn't open.
  // THE SMALL CHIP SAYS "Review ✓", NOT "Mark reviewed" (2026-10-21). The day
  // card's money column is a fixed 120px (Oct 13: never widen it). "MARK
  // REVIEWED" at 8px / .08em tracking is ~150px, so even on its own line it
  // overflowed 30px leftward onto the CONFIRMED / TENTATIVE / CANCELLED pills
  // (Eli's screenshot). "REVIEW ✓" is ~70px and fits; the sheet's big footer
  // button keeps the full wording. Mock A of
  // docs/design-refs/duties-and-review-chip-options.html.
  function dayReviewPill(date: string, small = false, big = false) {
    if (!wo || runner || readOnly || !date) return null
    if (date > getLocalToday()) return null
    const rows = stRows.filter(r => r.date === date)
    if (rows.length === 0) return null
    const locked = rows.every(r => r.admin_locked)
    if (big) {
      // The sheet's footer button — sized like Save / Cancel beside it.
      return (
        <button type="button"
          onClick={e => { e.stopPropagation(); void handleToggleDayReview(date, locked) }}
          title={locked ? 'Reviewed by the office — tap to reopen the day' : rescueIdsForDay(date).length ? 'The runner never submitted this day — reviewing it submits it in your name' : 'Mark this day reviewed'}
          style={{
            flex: 1.4, minHeight: 46, borderRadius: 12, cursor: 'pointer', font: 'inherit', fontSize: 12.5, fontWeight: 800,
            background: locked ? 'var(--c-st-booked)' : 'var(--c-wash2)',
            color: locked ? 'var(--c-chip-ink)' : 'var(--c-fg)',
            border: locked ? '1px solid transparent' : '1px dashed var(--c-fg-3)',
            whiteSpace: 'nowrap',
          }}
        >{locked ? '✓ Reviewed' : 'Mark reviewed ✓'}</button>
      )
    }
    return (
      <button type="button"
        onClick={e => { e.stopPropagation(); void handleToggleDayReview(date, locked) }}
        title={locked ? 'Reviewed by the office — tap to reopen the day' : rescueIdsForDay(date).length ? 'The runner never submitted this day — reviewing it submits it in your name' : 'Mark this day reviewed'}
        style={{
          flexShrink: 0, borderRadius: 99, padding: small ? '3px 8px' : '4px 10px', cursor: 'pointer', font: 'inherit',
          fontSize: small ? 8 : 9, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase',
          background: locked ? 'var(--c-st-booked)' : 'var(--c-wash2)',
          color: locked ? 'var(--c-chip-ink)' : 'var(--c-fg-2)',
          border: locked ? '1px solid transparent' : '1px dashed var(--c-fg-3)',
          whiteSpace: 'nowrap',
        }}
      >{locked ? '✓ Reviewed' : 'Review ✓'}</button>
    )
  }
  // ONE PILL, DROPS DOWN (Eli, 2026-09-24: "one line please — the status
  // could be a dropdown"). The sheet header is a single row and the three-
  // segment pill was ~180px of it: "3 of 9" folded into a column and the room
  // code was crushed at the edge. This is the same setDayStatus write behind
  // one pill in the status colour; the other two statuses drop under it. The
  // day CARDS keep the three-segment pill — they have the room.
  function dayStatusDropdown(date: string) {
    if (!wo || runner || readOnly || !date || !perDayStatusAllowed(wo.session_status)) return null
    const rows = stRows.filter(r => r.date === date)
    if (rows.length === 0) return null
    const cur = effDayStatus(rows.find(r => r.studio !== '') ?? rows[0])
    const label = (st: string) => st === 'confirmed' ? 'Confirmed' : st === 'tentative' ? 'Tentative' : 'Cancelled'
    return (
      <span style={{ position: 'relative', flexShrink: 0 }} onClick={e => e.stopPropagation()}>
        <button
          type="button"
          className={`c-pill ${statusFillClass(cur)}`}
          onClick={() => setSheetStatusOpen(v => !v)}
          title={rows[0].day_status ? 'This day\'s own status' : 'Same as the session — tap to set this day'}
          style={{ cursor: 'pointer', border: 'none', font: 'inherit', fontSize: 9, fontWeight: 800, letterSpacing: '0.07em', textTransform: 'uppercase', padding: '5px 10px', gap: 5, ...(cur === 'cancelled' ? { color: 'var(--c-hot-text)' } : {}) }}
        >
          {label(cur)} <span style={{ fontSize: 8, opacity: .8 }}>▾</span>
        </button>
        {sheetStatusOpen && (
          <span style={{ position: 'absolute', top: 'calc(100% + 6px)', right: 0, zIndex: 5, display: 'flex', flexDirection: 'column', gap: 4, padding: 6, borderRadius: 12, background: 'var(--c-srf, var(--c-bg))', boxShadow: 'var(--c-softsh)', minWidth: 130 }}>
            {DAY_STATUSES.filter(st => st !== cur).map(st => (
              <button
                key={st}
                type="button"
                className={`c-pill ${statusFillClass(st)}`}
                onClick={() => { setDayStatus(date, st); setSheetStatusOpen(false) }}
                style={{ cursor: 'pointer', border: 'none', font: 'inherit', fontSize: 9, fontWeight: 800, letterSpacing: '0.07em', textTransform: 'uppercase', padding: '6px 10px', justifyContent: 'center', ...(st === 'cancelled' ? { color: 'var(--c-hot-text)' } : {}) }}
              >{label(st)}</button>
            ))}
          </span>
        )}
      </span>
    )
  }
  const metaLabel: React.CSSProperties = {
    fontSize: 9, fontFamily: "'Archivo Black', sans-serif", fontWeight: 400,
    letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--c-fg-2)',
  }
  // "Thu, Aug 14" for the day cards / day sheet. T00:00:00 keeps the date in
  // local time — bare YYYY-MM-DD parses as UTC and shifts a day west of it.
  function weekdayDate(d: string) {
    if (!d) return 'No date'
    const dt = new Date(d + 'T00:00:00')
    return isNaN(dt.getTime()) ? d : dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  }

  // ── MOVE A DAY (Eli, 2026-09-16; mock docs/design-refs/wo-day-date-options
  //    .html — the card-size chip, on the card AND the sheet). The old sheet
  //    header had ‹ › (which step BETWEEN days — dead on a one-day WO) and an
  //    invisible native date input laid over the text that iPad Safari often
  //    refused to open. Now the date is a small chip: − / + move this day one
  //    day, and the date itself is a REAL, visible date input (Inter, no
  //    chrome) so the platform picker opens on every device. Every row of the
  //    day moves together (room + staff), and the day's blanket-rate bundle
  //    moves with it. Approved days show the date plain.
  function addDays(iso: string, n: number): string {
    const d = new Date(iso + 'T12:00:00')
    d.setDate(d.getDate() + n)
    return d.toISOString().slice(0, 10)
  }
  function moveDay(from: string, to: string) {
    if (!from || !to || from === to) return
    stRows.filter(r => (r.date || '') === from).forEach(r => updateStRow(r.id, { date: to }))
    setBundles(prev => prev.map(b => b.date === from ? { ...b, date: to } : b))
    if (daySheetDate === from) setDaySheetDate(to)
  }
  function renderDateChip(date: string, locked: boolean, size: 'card' | 'sheet') {
    const big = size === 'sheet'
    const btn: React.CSSProperties = {
      width: big ? 30 : 26, height: big ? 30 : 26, borderRadius: 99, border: 'none', font: 'inherit',
      fontFamily: "'DM Mono', ui-monospace, monospace", fontSize: big ? 14 : 13, fontWeight: 600,
      background: 'transparent', color: 'var(--c-fg-2)', cursor: 'pointer', display: 'inline-flex',
      alignItems: 'center', justifyContent: 'center', flexShrink: 0, padding: 0,
    }
    if (locked || readOnly || runner) {
      return <span style={{ fontSize: big ? 15 : 11.5, fontFamily: big ? undefined : 'Inter', fontWeight: 700, color: 'var(--c-fg-2)' }}>{weekdayDate(date)}</span>
    }
    return (
      <span
        onClick={e => e.stopPropagation()}
        style={{ display: 'inline-flex', alignItems: 'center', background: 'var(--c-wash2)', borderRadius: 99, flexShrink: 0 }}
      >
        <button type="button" aria-label="A day earlier" onClick={() => moveDay(date, addDays(date, -1))} style={btn}>−</button>
        <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', padding: '0 4px' }}>
          <span style={{ fontSize: big ? 13 : 11.5, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-fg)', whiteSpace: 'nowrap' }}>
            {weekdayDate(date)}<span style={{ fontSize: 8, color: 'var(--c-fg-3)', marginLeft: 4 }}>▾</span>
          </span>
          {/* A real date input, sized to the label, transparent text — the
              tap lands on the native control itself, not an overlay. */}
          <input
            type="date"
            value={date}
            aria-label="Change the date"
            onChange={e => moveDay(date, e.target.value)}
            onClick={e => { try { (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.() } catch { /* not every browser */ } }}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0.001, cursor: 'pointer', border: 'none', background: 'transparent', color: 'transparent', font: 'inherit', padding: 0, margin: 0, minWidth: 0, WebkitAppearance: 'none', appearance: 'none' }}
          />
        </span>
        <button type="button" aria-label="A day later" onClick={() => moveDay(date, addDays(date, 1))} style={btn}>+</button>
      </span>
    )
  }

  // ── Card-view helpers (Eli, 2026-08-15) ───────────────────────────────────
  // The equipment pills + Not-OK note, shared by the day cards and the day
  // sheet. The LIST view keeps its own §18 in-row copy untouched — these exist
  // so the card surfaces don't re-implement the cycle/note behaviour.
  function renderEquipPills(date: string, disabled: boolean) {
    if (!date) return null
    return (
      <div data-no-print="" style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
        {EQUIPMENT_ITEMS.map(eq => {
          const cond = equipRows.find(x => x.equipment === eq && x.date === date)?.condition ?? null
          const noteKey = `${eq}||${date}`
          const hasNote = !!(equipNotes[noteKey]?.note || (equipNotes[noteKey]?.photo_urls?.length ?? 0) > 0)
          return (
            <button
              key={eq}
              type="button"
              disabled={readOnly || disabled}
              onClick={e => { e.stopPropagation(); cycleEquip(eq, date) }}
              title={cond === null ? 'Not checked — tap to mark OK' : cond === 'ok' ? 'OK — tap if it was not' : 'Not OK — tap to clear back to not checked'}
              className={`c-eqpill${cond ? ` c-${cond === 'ok' ? 'ok' : 'bad'}` : ''}`}
            >
              <i />
              {eq}
              {cond === 'not_ok' && hasNote && <b>·</b>}
            </button>
          )
        })}
      </div>
    )
  }

  function renderEquipNoteBlock(date: string) {
    if (!date || !openNoteKey?.endsWith(`||${date}`)) return null
    const eq = openNoteKey.split('||')[0]
    const note = equipNotes[openNoteKey]
    return (
      <div data-no-print="" onClick={e => e.stopPropagation()} style={{ padding: '8px 12px', background: 'var(--c-wash2)', borderRadius: 12, marginTop: 8 }}>
        <div style={{ fontSize: 9, fontFamily: 'Inter, sans-serif', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--c-st-hot)', marginBottom: 6 }}>
          {eq} — what was wrong?
        </div>
        <textarea
          value={note?.note ?? ''}
          disabled={readOnly}
          onChange={e => setEquipNotes(prev => ({ ...prev, [openNoteKey]: { ...(prev[openNoteKey] ?? { id: '', photo_urls: [] }), note: e.target.value } }))}
          onBlur={e => upsertEquipNote(openNoteKey, eq, date, { note: e.target.value })}
          placeholder="Note about this issue…"
          style={{ width: '100%', background: 'transparent', borderRadius: 4, color: 'var(--c-fg)', fontFamily: 'Inter', fontSize: 11, padding: '5px 7px', resize: 'none', outline: 'none', boxSizing: 'border-box', minHeight: 52 }}
        />
        {(note?.photo_urls?.length ?? 0) > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
            {note!.photo_urls.map((url, i) => (
              <SignedImage key={i} path={url} link alt="" style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 6, display: 'block' }} />
            ))}
          </div>
        )}
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 6 }}>
          {!readOnly && (
            <button
              type="button"
              disabled={noteUploading}
              onClick={() => { pendingNoteKey.current = { key: openNoteKey, equipment: eq, date }; equipNoteFileRef.current?.click() }}
              style={{ fontSize: 10, fontFamily: 'Inter', color: noteUploading ? 'var(--c-fg-3)' : 'var(--c-fg-2)', background: 'none', cursor: noteUploading ? 'not-allowed' : 'pointer', padding: 0 }}
            >
              {noteUploading ? 'Uploading…' : '+ Photo'}
            </button>
          )}
          <button type="button" onClick={() => setOpenNoteKey(null)} style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-3)', background: 'none', cursor: 'pointer', padding: 0, marginLeft: 'auto' }}>
            Done
          </button>
        </div>
      </div>
    )
  }

  // ── Client panel wiring ─────────────────────────────────────────────────────
  // Map the WO's client fields onto the shared ClientPanel value, and route the
  // panel's patches back into WO state (marking each as a manual/dirty edit so
  // the liveForm sync won't clobber it).
  const clientValue: ClientPanelValue = {
    payment_type: wo?.payment_status === 'Billing' ? 'billing' : 'COD',
    cod_method: wo?.cod_method ?? '',
    client_name: wo?.client ?? '',
    artist: wo?.artist ?? '',
    label: wo?.label ?? '',
    ordered_by: wo?.ordered_by ?? '',
    phone: wo?.phone ?? '',
    email: wo?.email ?? '',
    client_db_id: wo?.client_id ?? null,
    is_srs: wo?.is_srs ?? false,
    anr_contact_id: wo?.anr_contact_id ?? null,
    anr_admin_contact_id: wo?.anr_admin_contact_id ?? null,
  }

  // ClientPanelValue key → WO key (for dirty tracking + state writes)
  const CLIENT_KEY_MAP: Record<keyof ClientPanelValue, keyof WO> = {
    payment_type: 'payment_status', cod_method: 'cod_method', client_name: 'client',
    artist: 'artist', label: 'label', ordered_by: 'ordered_by', phone: 'phone',
    email: 'email', client_db_id: 'client_id', is_srs: 'is_srs',
    anr_contact_id: 'anr_contact_id', anr_admin_contact_id: 'anr_admin_contact_id',
  }

  // SRS SAVES ON THE TAP (Eli, 2026-10-01: ticked SRS on Concord WO-1156 after
  // the fact and it "didn't populate"). As a dirty field it only reached the
  // row on Save, and a close-with-discard or a blocked save lost it silently.
  // It's a flag, not an edit to review — write it now, to the WO AND its
  // bookings (initWO ORs booking.is_srs back in, so an un-tick that left the
  // booking flagged never stuck). Not marked dirty: nothing left to save.
  async function writeSrsNow(on: boolean): Promise<void> {
    const woId = woIdRef.current
    if (!woId) return
    const [a, b] = await Promise.all([
      supabase.from('work_orders').update({ is_srs: on }).eq('id', woId),
      supabase.from('bookings').update({ is_srs: on }).eq('work_order_id', woId),
    ])
    if (dbResult('Saving SRS', a.error) && dbResult('Saving SRS on the session', b.error)) {
      toast(on ? 'SRS on — it’s on the SRS list.' : 'SRS off.')
    }
  }

  // LEAD PULL — only for a session with no lead behind it yet. Start Booking
  // from the CRM (`leadId`) already carried its notes; a saved session already
  // has its lead (`wo.lead_id`). Never in runner mode.
  const canPullLead = !runner && !readOnly && !leadId && !wo?.lead_id

  function sessionDatesNow(): string[] {
    const d = stRows.filter(r => r.studio !== '' && r.date).map(r => r.date)
    if (d.length === 0 && wo?.session_date) d.push(wo.session_date)
    return d
  }

  function applyLeadPull(lead: OpenLead, viaLead = false) {
    if (!wo) return
    const before = wo.booking_notes ?? ''
    const after = mergeLeadNotes(before, lead.notes)
    if (after !== before) {
      setWo(w => (w ? { ...w, booking_notes: mergeLeadNotes(w.booking_notes ?? '', lead.notes) } : w))
      setDirtyFields(prev => new Set(prev).add('booking_notes'))
    }
    setPulledLead({ id: lead.id, created_at: lead.created_at, viaLead, before, after })
    setLeadPick(null)
    toast(after !== before ? 'Booking notes pulled from the CRM lead.' : 'Linked to the CRM lead. It had no notes to pull.')
  }

  /** Client changed or cleared: let go of the lead, and take its notes back
   *  out only if nobody has touched them since. */
  function dropLeadPull() {
    leadLookupSeq.current++
    setLeadPick(null)
    const p = pulledLead
    if (!p) return
    setPulledLead(null)
    if (p.after !== p.before) setWo(w => (w && w.booking_notes === p.after ? { ...w, booking_notes: p.before } : w))
  }

  async function lookupLeadsFor(clientId: string, artist: string) {
    const seq = ++leadLookupSeq.current
    const leads = await fetchOpenLeadsForClient(clientId)
    if (seq !== leadLookupSeq.current || leads.length === 0) return
    // One lead that is clearly this booking pulls without a word. Anything
    // else is the list (Eli: "we should have the list") — it never guesses.
    if (leads.length === 1 && isClearMatch(leads[0], sessionDatesNow(), artist)) applyLeadPull(leads[0])
    else setLeadPick(leads)
  }

  /** From ClientPanel: a no-account lead was picked (or they backed out of its card). */
  function handleLeadPick(lead: OpenLead | null) {
    if (!canPullLead) return
    if (lead) applyLeadPull(lead, true)
    else dropLeadPull()
  }

  function handleClientChange(patch: Partial<ClientPanelValue>) {
    if (patch.client_db_id) setClientStop(false)
    if ('client_db_id' in patch && canPullLead) {
      const nextId = patch.client_db_id || null
      if (nextId !== (wo?.client_id ?? null)) {
        if (!nextId) dropLeadPull()
        // The lead picked from the search just got its account — keep it.
        else if (!pulledLead?.viaLead) { dropLeadPull(); lookupLeadsFor(nextId, String(patch.artist ?? wo?.artist ?? '')) }
      }
    }
    if ('is_srs' in patch && woIdRef.current) {
      const on = !!patch.is_srs
      setWo(w => (w ? { ...w, is_srs: on } : w))
      writeSrsNow(on)
      const rest = { ...patch }; delete rest.is_srs
      if (Object.keys(rest).length === 0) return
      patch = rest
    }
    setWo(w => {
      if (!w) return w
      const next: WO = { ...w }
      for (const [k, v] of Object.entries(patch) as [keyof ClientPanelValue, any][]) {
        if (k === 'payment_type') next.payment_status = v === 'billing' ? 'Billing' : 'COD'
        else (next as any)[CLIENT_KEY_MAP[k]] = v
      }
      return next
    })
    setDirtyFields(prev => {
      const n = new Set(prev)
      for (const k of Object.keys(patch) as (keyof ClientPanelValue)[]) n.add(CLIENT_KEY_MAP[k] as string)
      return n
    })
  }

  // ── Seed panel: bulk-append studio_time_rows for a date range ────────────────
  async function handleSeed() {
    const ready = seedGroups.filter(g => g.start && g.rooms.length > 0)
    if (!woIdRef.current || ready.length === 0) return
    const woId = woIdRef.current
    setSeedBusy(true)
    setSeedMsg(null)
    try {
      let added = 0
      let skipped = 0
      // What is already there, per (venue|letter, date). The seed lib's own
      // skipExisting is by DATE ALONE, which is right for one room and wrong
      // for five — the second room would be skipped on every day the first
      // room has. So the skip is done here, per room.
      const { data: existingRows } = await supabase
        .from('studio_time_rows').select('date, studio, location, sort_order').eq('work_order_id', woId)
      const have = new Set((existingRows ?? []).filter(r => r.studio).map(r => `${r.location || booking.location || ''}|${toStudioLetter(r.studio)}|${r.date}`))
      let sortBase = (existingRows ?? []).reduce((m, r) => Math.max(m, r.sort_order ?? 0), -1) + 1
      // Blanket days to create, per date → amount/OT (last group wins a date).
      const blanketByDate = new Map<string, { amount: number; ot: number }>()

      // Sequential, not Promise.all — inserts share the sort counter.
      for (const g of ready) {
        const dates = dateRange(g.start, g.end || g.start)
        const blanket = stripCurrency(g.blanket) ?? 0
        for (let ri = 0; ri < g.rooms.length; ri++) {
          const key = g.rooms[ri]
          const [venue, letter] = key.split('|')
          const roomDates = dates.filter(d => !have.has(`${venue}|${letter}|${d}`))
          skipped += dates.length - roomDates.length
          if (!roomDates.length) continue
          // Per-room rate (filled from room_rates when picked, editable). The
          // Hr type derives the hourly from the day figure — house law.
          const dayNum = stripCurrency(g.rateByRoom[key] || '') ?? 0
          const res = await seedStudioTimeRows({
            workOrderId: woId,
            studio: letter,
            // '' = the booking's own venue, the encoding a row stores.
            location: venue === (booking.location || '') ? '' : venue,
            dates: roomDates,
            fromTime: g.from,
            toTime: g.to,
            rateType: g.rateType,
            rate: g.rateType === 'hour' && dayNum > 0 ? String(hourlyFromDay(dayNum)) : '',
            rateDaily: g.rateType === 'day' && dayNum > 0 ? String(dayNum) : '',
            sortOrderStart: sortBase,
            // STAFF ONCE PER DAY. The first room carries the group's staff
            // line; every further room on the same day runs unstaffed rather
            // than repeating the same assistant five times on one card.
            engRate: ri === 0 && g.engOn && g.engRate ? g.engRate : undefined,
            engName: ri === 0 && g.engOn && g.engName.trim() ? g.engName.trim() : undefined,
            engRole: ri === 0 ? (g.engOn ? g.engRole : undefined) : 'none',
          }, { skipExisting: false })
          added += res.inserted
          sortBase += res.inserted
          roomDates.forEach(d => have.add(`${venue}|${letter}|${d}`))
        }
        if (blanket > 0) for (const d of dates) blanketByDate.set(d, { amount: blanket, ot: stripCurrency(g.blanketOt) ?? 0 })
        // A named 1ST engineer also becomes the WO-level fallback (legacy field,
        // used as the placeholder + card fallback). Assistants stay row-only.
        if (g.engOn && g.engName.trim() && g.engRole === 'engineer') {
          setDirtyFields(prev => new Set(prev).add('engineer'))
          setWo(w => w ? { ...w, engineer: g.engName.trim() } : w)
        }
      }

      // BLANKET DAYS (lib/woBundles). One bundle per date, upserted; then every
      // room row on that date joins it and its allocated share is WRITTEN —
      // this path saves to the database directly (unlike the local-first
      // rows), so the shares must land now, not on the next Save, or billing
      // reads rack until someone presses it.
      if (blanketByDate.size > 0) {
        const { error: bErr } = await supabase.from('wo_rate_bundles').upsert(
          Array.from(blanketByDate.entries()).map(([date, v]) => ({ work_order_id: woId, date, amount: v.amount, ot_amount: v.ot })),
          { onConflict: 'work_order_id,date' },
        )
        if (!dbResult('Saving blanket rates', bErr)) throw new Error('Blanket rates were not saved.')
        const [{ data: bRows }, { data: rowsNow }] = await Promise.all([
          supabase.from('wo_rate_bundles').select('*').eq('work_order_id', woId).in('date', Array.from(blanketByDate.keys())),
          supabase.from('studio_time_rows').select('id, date, studio, rate_daily, charge, ot_charge, ot_hours, row_rate_type, bundle_id').eq('work_order_id', woId).in('date', Array.from(blanketByDate.keys())),
        ])
        for (const b of bRows ?? []) {
          const members = (rowsNow ?? []).filter(r => r.date === b.date && (r.studio || '').trim())
          const racks = members.map(r => Number(r.rate_daily) || 0)
          const shares = proRataShares(Number(b.amount) || 0, racks)
          const otShares = proRataShares(Number(b.ot_amount) || 0, racks)
          for (let i = 0; i < members.length; i++) {
            const { error } = await supabase.from('studio_time_rows').update({
              bundle_id: b.id, row_rate_type: 'day', charge: shares[i], ot_charge: otShares[i] > 0 ? otShares[i] : null, ot_hours: 0,
            }).eq('id', members[i].id)
            if (!dbResult('Allocating blanket rate', error)) throw new Error('Blanket shares were not saved.')
          }
        }
        bundlesDirtyRef.current = false
        const { data: allB } = await supabase.from('wo_rate_bundles').select('*').eq('work_order_id', woId).order('date')
        if (allB) setBundles(allB.map(normalizeBundle))
      }

      const { data: reloaded } = await supabase.from('studio_time_rows')
        .select('*').eq('work_order_id', woId).order('date')
      setStRows((reloaded ?? []).map(normalizeStRow))
      originalStRowsRef.current = (reloaded ?? []).map(normalizeStRow)
      setSeedGroups([newSeedGroup()])
      // SAY WHAT HAPPENED. Dates already in the table are skipped, and a group
      // that added nothing (its dates were all covered) used to close the panel
      // looking like it had worked.
      if (added === 0) {
        setSeedMsg(`Nothing added — ${skipped === 1 ? 'that date is' : 'those dates are'} already in the table.`)
      } else {
        setSeedMsg(null)
        setSeedOpen(false)
      }
    } catch (e: any) {
      // THERE WAS NO CATCH HERE (2026-09-09). dateRange and seedStudioTimeRows
      // both throw, and an uncaught throw out of an async handler surfaces as
      // nothing at all — the panel just sits there having done nothing. The
      // range guard is useless if its message never reaches the person who
      // mistyped the date, so it lands in the panel where they are looking.
      setSeedMsg(e?.message || 'Could not add those days — nothing was saved.')
    } finally {
      setSeedBusy(false)
    }
  }

  // ── Render ────────────────────────────────────────────────────────────────

  if (loading) return (
    <div style={inline
      ? { position: 'static', background: 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }
      : { position: 'fixed', top: (isMobile || runner) ? 0 : 52, left: 0, right: 0, bottom: 0, zIndex: 10010, background: 'rgba(0,0,0,0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ color: 'var(--c-fg)', fontFamily: 'Inter', fontSize: 12 }}>Loading work order…</div>
    </div>
  )

  if (woMissing) return (
    <div style={inline
      ? { position: 'static', background: 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }
      : { position: 'fixed', top: (isMobile || runner) ? 0 : 52, left: 0, right: 0, bottom: 0, zIndex: 10010, background: 'rgba(0,0,0,0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ maxWidth: 360, padding: 24, background: 'var(--c-bg)', borderRadius: 12, textAlign: 'center' }}>
        <div style={{ color: 'var(--c-st-hot)', fontFamily: 'Inter', fontSize: 12, marginBottom: 14, lineHeight: 1.5 }}>{woMissing}</div>
        <button onClick={onClose} style={{ background: 'transparent', color: 'var(--c-fg)', borderRadius: 6, padding: '7px 18px', fontFamily: 'Inter', fontSize: 11, cursor: 'pointer' }}>Close</button>
      </div>
    </div>
  )

  if (!wo) return null

  // ── IMPORTED HISTORY (Eli, 2026-08-26): a past session imported from the
  // old WordPress calendar never shows the work order at all — there is no WO
  // and never will be. Just the session facts and a read-only notice.
  if (importedPast) {
    const b = booking as any
    const idTitle = b.label
      ? `${b.label}${b.artist ? ' — ' + b.artist : ''}`
      : (b.client_name || wo.client || '—')
    const times = [b.from_time, b.to_time].filter(Boolean).join(' – ')
    const dates = b.end_date && b.end_date !== b.start_date
      ? `${longDate(b.start_date)} – ${longDate(b.end_date)}`
      : longDate(b.start_date || '')
    const staff = [
      b.engineer_name ? `1ST-${b.engineer_name}` : null,
      b.assistant_name ? `2ND-${b.assistant_name}` : null,
    ].filter(Boolean).join(' · ')
    return (
      <div style={inline
        ? { position: 'static', background: 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }
        : { position: 'fixed', top: isMobile ? 0 : 52, left: 0, right: 0, bottom: 0, zIndex: 10010, background: 'rgba(0,0,0,0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
        onClick={e => { if (e.target === e.currentTarget) onClose() }}
      >
        <div className="c-sheet" style={{ width: '100%', maxWidth: 400, padding: 24, boxSizing: 'border-box' }} onClick={e => e.stopPropagation()}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <StatusBadge status={wo.session_status} />
            <span className="c-sub" style={{ textTransform: 'uppercase', letterSpacing: '0.06em', fontSize: 10 }}>
              Read only · imported from old calendar
            </span>
          </div>
          <div className="c-arch" style={{ fontSize: 20, marginBottom: 10 }}>{idTitle}</div>
          <div style={{ color: 'var(--c-fg)', fontFamily: 'Inter', fontSize: 13, lineHeight: 1.7 }}>
            <div>{[b.location, b.studio].filter(Boolean).join(' · ')}</div>
            <div>{dates}{times ? ` · ${times}` : ''}</div>
            {staff && <div className="c-sub" style={{ fontSize: 11 }}>{staff}</div>}
            {b.notes && <div className="c-sub" style={{ fontSize: 11, marginTop: 8 }}>{b.notes}</div>}
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18 }}>
            <button onClick={onClose} className="c-soft c-control c-raised">Close</button>
          </div>
        </div>
      </div>
    )
  }

  const woId = woIdRef.current
  const isCompleted = wo.status === 'completed'
  // Tour/Tech/Open-Hours → render the simplified "block" view (title + times only).
  const isBlock = BLOCK_STATUSES.includes(wo.session_status)
  // Runner-style section card (mobile only) — var(--c-bg) surface, var(--c-wash2) border,
  // radius 12, matching app/runner/[studio]/wo/[id]/page.tsx section cards.
  // Section containers are BANDS: one tone step, no depth, no border. Only the
  // outer sheet carves — nesting dents inside dents is what made this read muddy.
  const mCard: React.CSSProperties = { background: 'var(--c-wash)', borderRadius: 20, padding: 14, boxSizing: 'border-box' }
  // "Needs attention" variant — same band, warm status dot supplies the signal
  // rather than a coloured border (§5: colour is a fill, never an outline).
  const mCardOrange: React.CSSProperties = { background: 'var(--c-wash2)', borderRadius: 20, padding: 14, boxSizing: 'border-box' }

  // ── ADMIN DESKTOP, TWO COLUMNS (RULING 2026-08-18, task #11) ───────────────
  // mock: docs/design-refs/wo-compact-options.html — its header comment is the
  // ruling list and this layout is built to it.
  //
  //   WORDS LEFT (0.72fr) · NUMBERS RIGHT (1.28fr)
  //
  // `wide` is the ONE switch. Everything it gates is layout: where a block sits,
  // how tall a bin is, whether a hint renders. No saves, queries, realtime,
  // atomic RPCs, projections or lib/woPdf.ts behaviour changes with it — the PDF
  // is drawn from studio_time_rows on the server and never reads this DOM.
  //
  // Blocks (Tour/Tech/Open Hours) keep the old single column: they have no
  // numbers column to put beside anything. Mobile and runner keep the original
  // stack — see the `order` values below, which are what preserve it.
  const wide = !isMobile && !isBlock
  // THE OFFICE ON A PHONE GETS THE REAL FORM (v1.70.0, Eli 2026-12-30: "its not
  // really useful. we need to be able to have the full create form i think.
  // even tho we probably wont be doing this all from a phone, it should just
  // mirror"). Until now every phone got the runner's top: a read-only Session
  // Info card, with status, session type, client, Invoice / PO, food budget and
  // booking notes hidden (display: none), so a booking added from the phone
  // (v1.62.0) could not be given a client or a status. Those fields were always
  // mounted, only hidden, so showing them changes nothing about what saves.
  // Runner mode is untouched: the locked top IS the runner UI.
  const officePhone = isMobile && !runner
  // THE ADD FORM (v1.70.1). A booking being added from a phone and not saved
  // yet gets a shorter form in Eli's order: client name on top, status, the
  // client, then the rest, with Invoice / PO, food budget, Rentals and Session
  // notes left off. ONLY the add: "i just meant to change the input form for
  // adding not the phone WO all together" (Eli, 2026-12-30, after Claude had
  // applied it to every phone work order). Once saved, or for any existing
  // work order, the phone is what it was before Dec 30: the read-only Session
  // Info card. "i guess i dont want to change anything other than this input
  // form" (Eli, same day) — which takes back v1.70.0's editable top on every
  // phone work order. The editable top shows for phoneAdd and nothing else.
  const phoneAdd = officePhone && isDraft()

  // Column members carry an explicit flex `order` so that when the two column
  // wrappers collapse to `display: contents` (mobile / block), the children fall
  // back into EXACTLY the sequence they had before this layout existed. The
  // numbers are spaced so a block can be inserted without renumbering.
  const ORD = {
    letterhead: 20, sessionTop: 30, seed: 50, studioTime: 60, studioTotal: 65,
    equipFile: 70, rentals: 80, spacer: 90, sessionNotes: 100, payments: 110,
    needsAttention: 120, mobileComplete: 130,
  }

  // ── Itemized studio running total (pinned under the days bin) ──────────────
  // "Totals always computed from studio_time_rows — no view invents math."
  // Every figure below is either straight from computeWoTotals (already the
  // canonical source for stTotal / engTotal) or a REGROUPING of the very same
  // per-row function the totals use, engChargeForRow. Sum(staffLines) is
  // engTotal by construction; nothing here is a second implementation.
  const staffLines = (() => {
    const m = new Map<string, { role: 'engineer' | 'assistant'; name: string; total: number }>()
    for (const r of stRows) {
      const amt = engChargeForRow(r)
      if (!(amt > 0)) continue
      const name = (r.eng_name || '').trim() || 'TBD'
      const key = `${r.eng_role}|${name.toLowerCase()}`
      const cur = m.get(key)
      if (cur) cur.total += amt
      else m.set(key, { role: r.eng_role, name, total: amt })
    }
    return Array.from(m.values())
  })()
  const otHoursAll = stRows.reduce((s, r) => s + (parseFloat(r.ot_hours || '0') || 0), 0)
  const otChargeAll = stRows.reduce((s, r) => s + (r.ot_charge ?? 0), 0)
  const dayCount = new Set(stRows.filter(r => r.date).map(r => r.date)).size
  // "It grows only when it has content" — content means a note OR a photo.
  const naHasContent = !!(wo.needs_attention_notes || '').trim() || (wo.needs_attention_photos?.length ?? 0) > 0

  // Small shared bits of the words column.
  const kLabel: React.CSSProperties = {
    fontSize: 8, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.1em',
    textTransform: 'uppercase', color: 'var(--c-fg)', opacity: 0.42,
  }
  const internalTag: React.CSSProperties = {
    fontSize: 8, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.08em',
    textTransform: 'uppercase', color: 'var(--c-st-warm)', background: 'var(--c-wash2)',
    borderRadius: 5, padding: '2px 7px',
  }

  return (
    <div
      data-wo-portal=""
      style={inline
        ? { position: 'static', background: 'transparent' }
        : isMobile
        // top: 52 clears the Nav on mobile too. The Nav is z-index 99999 and is
        // deliberately ABOVE all modals (see CLAUDE.md), so a sheet starting at
        // top: 0 doesn't cover it — the Nav paints straight through the middle
        // of the sheet. The desktop branch below has always offset by 52 for
        // exactly this reason; the mobile branch just never carried it over.
        // The Nav is 52px tall on mobile as well (the 44px is the hamburger
        // button inside it, not the bar).
        // Runner routes have no Nav, so runner mode starts at top: 0.
        ? { position: 'fixed', top: runner ? 0 : 52, left: 0, right: 0, bottom: 0, zIndex: 10010, background: 'var(--c-bg)' }
        // DESKTOP: left: 176 clears the RAIL, not a top nav (fix 2026-08-18 —
        // Eli: "youll see the see-through issue"). The rail is 176px, sticky,
        // z 99999 and deliberately ABOVE modals; at maxWidth 1320 the sheet
        // reached under it and the rail's text painted through. top: 52 was
        // the OLD top-nav offset — the rail layout has no top bar, so it just
        // showed a strip of page above the sheet.
        : { position: 'fixed', top: 0, left: 176, right: 0, bottom: 0, zIndex: 10010, background: 'rgba(0,0,0,0.55)', overflowY: 'auto' }}
      onClick={inline || isMobile ? undefined : e => { if (e.target === e.currentTarget) handleCloseButton() }}
    >
      {/* THE STRIP ABOVE THE SHEET (v1.70.0, Eli's phone screenshot 2026-12-30).
          The sheet starts 52px down to clear the phone bar. But when the page
          underneath is scrolled, the bar is not there, and that strip showed a
          slice of the page instead: half of "Back to Dashboard" and half of the
          calendar's search box, above every work order. This paints the strip
          the sheet's own colour. It sits inside this layer (z 10010), so the
          real bar (z 99999) still shows on top of it whenever it is there. */}
      {isMobile && !runner && !inline && (
        <div aria-hidden="true" style={{ position: 'fixed', top: 0, left: 0, right: 0, height: 52, background: 'var(--c-bg)' }} />
      )}
      {isMobile && (
        <style>{`
          [data-wo-portal] input:not([type="checkbox"]):not([type="radio"]), [data-wo-portal] select, [data-wo-portal] textarea { min-height: 44px; }
          /* The Studio Time LIST is a table of inputs — the 44px tap-target
             rule inflated every row into a slab (Eli, 2026-08-16: "the list
             view is super padded"). Table cells get a tighter minimum; the
             cards/sheet keep the full-size wells for actual entry. */
          [data-wo-portal] [data-st-scroll] input:not([type="checkbox"]):not([type="radio"]), [data-wo-portal] [data-st-scroll] select { min-height: 30px; }
        `}</style>
      )}
      <div
        style={isMobile
          // height: '100%' rather than 100dvh — the fixed parent is now inset
          // 52px from the top, so 100dvh would overflow the viewport by exactly
          // the height of the Nav and push the footer buttons off-screen.
          ? { display: 'flex', flexDirection: 'column', height: '100%', padding: 0, boxSizing: 'border-box' }
          // wide: 8px top, not 20 — with the title band gone the sheet should
          // start just under the Nav (Eli: "i need that realestate").
          : { display: 'flex', justifyContent: 'center', alignItems: 'flex-start', minHeight: '100%', padding: wide ? '8px 16px 16px' : '20px 16px', boxSizing: 'border-box' }}
        onClick={inline || isMobile ? undefined : e => { if (e.target === e.currentTarget) { readOnly ? onClose() : handleCloseButton() } }}
      >
      <div
        style={isMobile
          ? { width: '100vw', height: '100%', maxWidth: 'none', minWidth: 0, margin: 0, display: 'flex', flexDirection: 'column' }
          // WIDER FOR THE TWO-COLUMN ADMIN LAYOUT (2026-08-18). 920 was sized for
          // a single stacked column; the numbers column alone has to hold the
          // 14-column studio-time table (~850px) with every cell still typeable,
          // which is the standing rule for this screen. 1320 puts the table
          // inside its column with no sideways scroll on a normal laptop and
          // still leaves margin on a 1440 display. Blocks keep 920 — they have
          // one column of content and would just be a wide empty sheet.
          : { width: '100%', maxWidth: wide ? 1320 : 920, minWidth: 780, marginBottom: 20, alignSelf: 'flex-start',
              display: 'flex', flexDirection: 'column', maxHeight: wide ? 'calc(100vh - 26px)' : 'calc(100vh - 42px)' }}
        className="c-sheet"
        onClick={e => e.stopPropagation()}
      >

        {/* ── HEADER ────────────────────────────────────────────────────────── */}
        {/* NO TITLE BAND ON THE WIDE ADMIN LAYOUT (Eli, 2026-08-18: "def too
            much padding at the top… starts 2 inches from top of the page. i
            need that realestate"). The letterhead IS the header — a band
            reading "Work Order · WO-x" above a letterhead reading WO-x said
            everything twice and spent a row doing it. Blocks keep the band
            (they have no letterhead); read-only wide is fine too — the action
            bar below carries its Close and Download PDF. */}
        {isMobile ? (
          /* Mobile: matches the Runner Hub WO header (back arrow + title + sub) */
          <div style={{ background: 'var(--c-bg)', padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 12, position: 'sticky', top: 0, zIndex: 10, flexShrink: 0 }}>
            <button onClick={() => handleCancel()} disabled={saving} aria-label="Close" className="c-control c-raised" style={{ width: 34, height: 34, borderRadius: 99, background: 'var(--c-bg)', color: 'var(--c-fg)', cursor: saving ? 'default' : 'pointer', fontSize: 15, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>←</button>
            <div style={{ minWidth: 0 }}>
              {/* THE CLIENT IS THE TITLE while ADDING on a phone (v1.70.1, Eli
                  2026-12-30: "thinking client name should be top"). It fills
                  in as the client is picked; the WO number drops to the small
                  line. Every other phone work order keeps "Work Order · WO-x". */}
              <div className="c-arch" style={{ fontSize: 16, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {phoneAdd
                  ? (wo.client || booking.client_name || 'New booking')
                  : <>Work Order{wo.wo_number ? ` · ${wo.wo_number}` : ''}</>}
              </div>
              <div className="c-sub" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {phoneAdd
                  ? <>{wo.wo_number || 'Work order'} · {longDate(booking.start_date || wo.session_date || '')}</>
                  : <>{(booking.client_name || wo.client || '—')} · {longDate(booking.start_date || wo.session_date || '')}</>}
              </div>
            </div>
            {/* WO history (Eli, 2026-09-01) — same gate as desktop. */}
            {resolvedWoId && !runner && (
              <button
                type="button"
                onClick={() => setHistOpen(true)}
                aria-label="History"
                title="History — every change, and the original work order"
                style={{ marginLeft: 'auto', background: 'none', color: 'var(--c-fg-3)', fontSize: 16, cursor: 'pointer', padding: '6px 8px', flexShrink: 0 }}
              >⟲</button>
            )}
          </div>
        ) : wide ? null : (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 22px 12px', position: 'sticky', top: 0, background: 'var(--c-bg)', zIndex: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="c-arch" style={{ fontSize: 15 }}>
                Work Order{wo.wo_number ? ` · ${wo.wo_number}` : ''}
              </span>
              {/* Open / Completed is an INTERNAL state — never on the client's
                  printed WO. data-no-print is the existing hook for that. */}
              <span data-no-print="">
                <StatusBadge status={wo.status} />
              </span>
            </div>
            {/* NO ACTIONS IN THE TITLE BAR (Eli, 2026-08-13: "there are a
                million buttons up here. the top cancel and close can go").
                Correct — once the action bar moved to the top, this pair sat
                directly above a second row containing the same two words, so
                the screen offered Cancel twice and Close twice. The action bar
                below is the only place actions live now.
                Read-only keeps its single Close: there is no action bar then. */}
            {readOnly && (
              <button onClick={onClose} className="c-soft c-control c-raised">
                Close
              </button>
            )}
          </div>
        )}

        {/* ── ACTIONS + WARNINGS, AT THE TOP (RULING 2026-08-13) ───────────
            Eli: "move the red banner to the top and move all buttons to the
            top not the bottom. that was a bad call for me."

            The footer was argued for on the grounds that the click which
            triggers a warning happens down there. Wrong for this screen: the
            work order is long, you scroll it, and a bar pinned under a metre
            of table is a bar you have to go looking for. At the top it sits
            beside the title — the one place you always pass through.

            Rendered in place rather than restyled: this is the SAME markup,
            moved. Nothing about what the buttons do changed. */}
        {/* ── MISSING TIMES BANNER (RULING 2026-08-10) ──────────────────────
            Sits directly above the footer rather than at the top of the body:
            the click that triggers it is down here, and on a long WO a
            top-of-page error would appear somewhere you aren't looking.
            Fill, not border — Law 1. Hot is the sanctioned critical colour. */}
        {/* WHO'S THIS SESSION FOR? (2026-09-18) — the confirmed-needs-a-client
            stop, same banner slot as the times error. One button, which
            scrolls the client block into view. */}
        {holdDayList && wo && (
          <RemoveHoldModal
            woNumber={wo.wo_number || ''}
            title={[wo.label || wo.client, wo.artist].filter(Boolean).join(' · ')}
            days={holdDayList}
            blocked={holdBlocked()}
            busy={holdBusy}
            onClose={() => { if (!holdBusy) setHoldDayList(null) }}
            onRemove={doRemoveHold}
          />
        )}
        {clientStop && (
          <div
            data-no-print=""
            role="alert"
            style={{
              flexShrink: 0,
              background: 'color-mix(in srgb, var(--c-st-hot) 16%, transparent)',
              color: 'var(--c-fg)', fontFamily: 'Inter', fontSize: 11.5, lineHeight: 1.5,
              padding: isMobile ? '10px 16px' : '10px 22px',
              display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
            }}
          >
            <span style={{ width: 20, height: 20, borderRadius: 99, background: 'var(--c-st-hot)', color: 'var(--c-hot-text)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 12, flexShrink: 0 }}>!</span>
            <span style={{ flex: 1, minWidth: 200 }}>
              <b style={{ fontFamily: "'Archivo Black', sans-serif", fontWeight: 400 }}>Who&apos;s this session for?</b>{' '}
              A session or hold needs a client on file — that&apos;s how billing, COD collection and the CRM know who to chase. Regulars are a two-letter search away.
            </span>
            <button
              type="button"
              onClick={() => { setClientStop(false); clientPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }}
              style={{ background: 'var(--c-st-hot)', color: 'var(--c-hot-text)', border: 'none', borderRadius: 99, padding: '7px 13px', fontSize: 9.5, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', cursor: 'pointer', fontFamily: 'Inter' }}
            >Find or add the client</button>
          </div>
        )}
        {mergeNotice && (
          <div
            data-no-print=""
            role="status"
            style={{
              flexShrink: 0, display: 'flex', alignItems: 'center', gap: 10,
              background: 'color-mix(in srgb, var(--c-st-warm) 16%, transparent)',
              color: 'var(--c-fg)', fontFamily: 'Inter', fontSize: 11, lineHeight: 1.5,
              padding: isMobile ? '8px 16px' : '8px 22px',
            }}
          >
            <span style={{ flex: 1 }}>{mergeNotice}</span>
            <button type="button" className="c-x" onClick={() => setMergeNotice(null)} style={{ fontSize: 12, boxShadow: 'none' }} aria-label="Dismiss">✕</button>
          </div>
        )}
        {timeErrorMsg && (
          <div
            data-no-print=""
            role="alert"
            style={{
              flexShrink: 0,
              background: 'color-mix(in srgb, var(--c-st-hot) 16%, transparent)',
              color: 'var(--c-fg)',
              fontFamily: 'Inter',
              fontSize: 11,
              lineHeight: 1.5,
              padding: isMobile ? '10px 16px' : '10px 22px',
            }}
          >
            {timeErrorMsg}
          </div>
        )}

        {/* ── STAFF LINE WITH NO RATE (RULING 2026-08-13) ───────────────────
            A WARNING, not a block, and it is LIVE — it appears the moment the
            condition exists rather than waiting for you to press Complete,
            because the whole point is to catch a typo before the work order is
            signed off, not after. The rate is hand-typed on every line now that
            the old inherited default is gone, so a forgotten one is the
            likeliest way a session quietly under-bills.
            Hot is sanctioned for missing information (§5). Suppressed while the
            times banner is up — that error names the same rows and has to be
            fixed first. */}
        {/* RUNNER LIVE MISSING-TIMES WARNING (RULING 2026-08-10, ported from
            the deleted runner page): WARNS, never blocks — a runner mid-session
            often genuinely has no end time yet, and blocking Save/Submit would
            cost everything else they typed. The hard stop stays on the admin
            side (Complete WO refuses, same lib/woValidation rule, so the two
            sides can't disagree about what "done" means). Recomputed live, so
            it clears itself as rows fill in. */}
        {runner && !timeErrorMsg && woNeedsTimes(booking.status) && (() => {
          // Only days that have HAPPENED (2026-09-03). On a three-week
          // session the later mornings are set day by day, so tomorrow's
          // blank row is not a missing time — it is a time nobody knows yet.
          const problems = findMissingTimes(stRows, opsToday())
          if (problems.length === 0) return null
          return (
            <div role="alert" style={{ flexShrink: 0, background: 'color-mix(in srgb, var(--c-st-hot) 12%, transparent)', color: 'var(--c-fg)', fontFamily: 'Inter', fontSize: 11, lineHeight: 1.5, padding: '10px 16px' }}>
              {problems.length === 1 ? 'One row is missing times:' : `${problems.length} rows are missing times:`}{' '}
              {/* Capped (problemsDetail) — a 30-day WO's banner was the page. */}
              <span style={{ opacity: 0.8 }}>{problemsDetail(problems)}</span>
            </div>
          )
        })()}

        {/* The rate warnings are the OFFICE's to act on — rates are locked in
            runner mode, so showing a runner a problem they cannot fix would
            just train them to ignore banners. */}
        {!runner && !timeErrorMsg && dupStaffWarning && (
          <div
            data-no-print=""
            role="status"
            style={{
              flexShrink: 0,
              background: 'color-mix(in srgb, var(--c-st-hot) 12%, transparent)',
              color: 'var(--c-fg)',
              fontFamily: 'Inter',
              fontSize: 11,
              lineHeight: 1.5,
              padding: isMobile ? '10px 16px' : '10px 22px',
            }}
          >
            {dupStaffWarning}
          </div>
        )}

        {!runner && !timeErrorMsg && !dupStaffWarning && engRateWarning && (
          <div
            data-no-print=""
            role="status"
            style={{
              flexShrink: 0,
              background: 'color-mix(in srgb, var(--c-st-hot) 12%, transparent)',
              color: 'var(--c-fg)',
              fontFamily: 'Inter',
              fontSize: 11,
              lineHeight: 1.5,
              padding: isMobile ? '10px 16px' : '10px 22px',
            }}
          >
            {engRateWarning}
          </div>
        )}

        {/* ── FOOTER ───────────────────────────────────────────────────────── */}
        {/* Padding is top-of-screen padding now — the old value carried
            `env(safe-area-inset-bottom)` to clear the iPhone home indicator,
            which at the top of the sheet just added dead space. Sticky, so the
            actions stay reachable while the work order scrolls under them. */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: isMobile ? 'stretch' : 'flex-end', flexWrap: isMobile ? 'wrap' : 'nowrap', gap: isMobile ? 8 : 10, padding: isMobile ? '4px 16px 12px' : wide ? '12px 22px 10px' : '0 22px 12px', flexShrink: 0, background: 'var(--c-bg)', zIndex: 9, ...(wide ? { position: 'sticky', top: 0 } : {}) }}>
          {/* Document + destructive actions live HERE, not in the title bar.
              Nothing to export for a block — no WO body, so the PDF would be a
              header over an empty page. */}
          {/* PRINT IS GONE (ruling 2026-08-11). It and Export PDF both opened the
              browser's print dialogue — a page you save by hand, at whatever
              margins the browser chose, that cannot be stapled to an invoice.
              One button now, and it produces a real drawn PDF via
              /api/wo-package. Deleting the print path is also what keeps the
              work order's layout described in ONE place instead of two. */}
          {/* DOWNLOAD IS A BILLING ACT, NOT A WORK-ORDER ACT (Eli, 2026-08-13:
              "i just want save, cancel, complete WO"). The PDF still exists —
              it is on every row of /billing, which is where packages get sent
              from and the only place they are archived. Keeping it here made a
              document button compete with the two controls that actually
              advance the session.
              READ-ONLY keeps it: with no Save and no Complete, downloading is
              the only thing that screen can do. */}
          {!isBlock && readOnly && (
            <button onClick={exportPdf} disabled={exporting} className="c-soft c-control c-raised" style={{ cursor: exporting ? 'default' : 'pointer', ...(isMobile ? { display: 'none' } : {}) }}>
              {exporting ? 'Building…' : 'Download PDF'}
            </button>
          )}
          {/* Delete, moved down from the header. It keeps its two-step confirm —
              a one-click delete next to Close & Save would be a bad neighbour.
              BLOCKS ONLY (Eli, 2026-10-05: "get rid of the delete button
              that's on the WOs. only a delete button from the billing hub").
              This button deleted the WHOLE work order behind whichever card
              was open — it is how WO-1240, a week of invoiced sessions, went.
              A session is now deleted from the billing hub and nowhere else.
              Tour / Tech / Open hours / Tenant never reach the hub, so they
              keep this. Do not widen it back to sessions.
              A TENTATIVE session has "Remove hold" instead (2026-10-07), just
              below — a different act with its own pop-up, not this button. */}
          {!readOnly && onDelete && isBlock && (
            confirmDeleteSession ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginRight: 'auto' }}>
                <span style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-2)' }}>Delete block?</span>
                <button onClick={() => { setConfirmDeleteSession(false); onDelete() }} className="c-pill c-fill-hot c-control c-raised-chip" style={{ cursor: 'pointer' }}>
                  Delete
                </button>
                <button onClick={() => setConfirmDeleteSession(false)} className="c-soft c-control c-raised">
                  Keep
                </button>
              </div>
            ) : (
              <button
                onClick={() => setConfirmDeleteSession(true)}
                disabled={saving}
                className="c-soft c-control c-raised"
                style={{ marginRight: 'auto', color: 'var(--c-st-hot)', cursor: saving ? 'default' : 'pointer', ...(isMobile ? { display: 'none' } : {}) }}
              >
                Delete
              </button>
            )
          )}
          {/* REMOVE HOLD (Eli, 2026-10-07) — tentative sessions only, in the
              slot the old Delete sat in. It never deletes on the click: it
              opens a pop-up with nothing ticked, and the whole hold only goes
              when every day was ticked on purpose. Confirmed and cancelled
              sessions never show it; the database refuses them regardless.
              Desktop only, like the block's Delete beside it. */}
          {!readOnly && !runner && !isBlock && canRemoveHold && wo.session_status === 'tentative' && !!woIdRef.current && (
            <button
              onClick={() => openRemoveHold()}
              disabled={saving || holdOpening}
              className="c-soft c-control c-raised"
              title="Take this hold off the calendar — all of it, or just the days you pick"
              style={{ marginRight: 'auto', color: 'var(--c-st-hot)', cursor: (saving || holdOpening) ? 'default' : 'pointer', ...(isMobile ? { display: 'none' } : {}) }}
            >
              {holdOpening ? 'Saving…' : 'Remove hold'}
            </button>
          )}
          {!readOnly && (
          <>
          {/* DOUBLED + FLAT ON DESKTOP (Eli, 2026-08-18: "doubel the size of
              the close/save pills… none of the old carved or raised buttons").
              Mobile keeps the raised classes and its own sizing untouched —
              the className fork below is what protects it. */}
          <button onClick={() => handleCancel()} disabled={saving} className={isMobile ? 'c-soft c-control c-raised' : 'c-soft c-control'} style={{ cursor: saving ? 'default' : 'pointer', ...(isMobile ? { flex: '1 1 0', minHeight: 48, fontSize: 12 } : { fontSize: 12, padding: '12px 26px', borderRadius: 99, boxShadow: '1.5px 1.5px 4px rgba(0,0,0,.25)' }) }}>
            Cancel
          </button>
          {/* Blocks (Tour / Tech / Open Hours) have no work order to complete —
              they're calendar occupancy, not billable work. The mobile twin of
              this button is already inside the !isBlock branch above. */}
          {/* COMPLETE ⇄ REOPEN (Eli 2026-08-24, reversing the 2026-08-11
              removal of Re-open). Before completion this is Complete WO — the
              primary act that starts billing. After completion the SAME button
              becomes Reopen WO: the office hit Complete by accident and the
              only undo was SQL, which is exactly the "stranded with no way
              back" the reopen path always warned about. The 08-11 slip-risk
              concern is answered by handleComplete's confirm, not by absence.
              Saving an edit to a completed WO is what the Save button is for. */}
          {!isBlock && (
          <button
            // Complete SAVES AND CLOSES (fix, 2026-08-11) — see handleComplete.
            onClick={() => handleComplete()}
            disabled={completing || saving}
            className={`c-control ${isCompleted ? 'c-soft' : 'c-pill c-fill-booked'}`}
            style={{ padding: '12px 26px', fontSize: 12, cursor: (completing || saving) ? 'default' : 'pointer', opacity: (completing || saving) ? 0.4 : 1, boxShadow: '1.5px 1.5px 4px rgba(0,0,0,.25)', ...(isMobile ? { display: 'none' } : {}) }}
            title={isCompleted ? 'Reopen this work order' : undefined}
          >
            {completing ? (isCompleted ? 'Reopening…' : 'Completing…') : isCompleted ? 'Reopen WO' : 'Complete WO'}
          </button>
          )}
          {/* SAVE (Eli, 2026-08-13; prompt removed 2026-08-18). It was "Close"
              once, and until today it still carried Close's dirty-check — so
              pressing SAVE with changes asked "save or discard?", a question
              that answers itself when the button you pressed says Save. Now it
              calls handleClose() directly: saves and closes, no dialog. The
              confirm dialog survives ONLY on the backdrop-click path
              (handleCloseButton), where intent genuinely is ambiguous. */}
          <button onClick={() => handleClose()} disabled={saving} className={isMobile ? 'c-btn c-control c-raised-primary' : 'c-btn c-control'} style={{ cursor: saving ? 'default' : 'pointer', opacity: saving ? 0.7 : 1, ...(isMobile ? { flex: '2 1 0', minHeight: 48, fontSize: 12 } : { fontSize: 12, padding: '12px 32px', boxShadow: '1.5px 1.5px 4px rgba(0,0,0,.3)' }) }}>
            {saving ? 'Saving…' : 'Save'}
          </button>
          </>
          )}
          {/* THE ONLY DIALOGUE ON THIS SCREEN, and it only appears when there
              is something to lose. Three ways out, all named for the outcome
              rather than for Yes/No — "Discard" has to say what it discards or
              nobody reads it in time. */}
          {/* LEAD PULL — the list, when the client has more than one open lead
              (Eli, 2026-12-21). "None of these" leaves the session as a new
              booking; the save then writes its own CRM line as before. */}
          {leadPick && wo && (() => {
            const dates = sessionDatesNow()
            const firstRow = stRows.find(r => r.studio !== '' && r.date === dates[0])
            const day = dates[0] ? new Date(`${dates[0]}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : ''
            const room = firstRow ? roomCode(firstRow.studio, firstRow.location) : ''
            return (
              <LeadPickModal
                clientName={wo.label || wo.client || ''}
                leads={leadPick}
                sessionDates={dates}
                sessionLabel={[day, room].filter(Boolean).join(' · ')}
                onPick={l => applyLeadPull(l)}
                onNone={() => setLeadPick(null)}
              />
            )
          })()}

          {confirmClose && (
            <div style={{ position: 'fixed', inset: 0, zIndex: 10005, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}
                 onClick={() => setConfirmClose(false)}>
              <div className="c-panel" style={{ maxWidth: 380, width: '100%' }} onClick={e => e.stopPropagation()}>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>{isDraft() ? 'This booking isn’t saved yet' : 'You’ve made changes'}</div>
                <div style={{ fontSize: 11.5, opacity: 0.6, marginBottom: 14, lineHeight: 1.5 }}>
                  {isDraft()
                    ? 'Save it to put it on the calendar, or close without booking anything?'
                    : 'Save them to this work order, or throw them away and leave it as it was?'}
                </div>
                <button className="c-bact c-bblock" onClick={() => { setConfirmClose(false); handleClose() }}>{isDraft() ? 'Save booking' : 'Save and close'}</button>
                <button className="c-bact c-bblock" onClick={() => { setConfirmClose(false); handleCancel() }}>{isDraft() ? 'Don’t book' : 'Discard my changes'}</button>
                <button className="c-bact c-bmuted c-bblock" onClick={() => setConfirmClose(false)}>Keep editing</button>
              </div>
            </div>
          )}

          {/* ── FOOD BUDGET EXPENSE REPORT (2026-08-24, mock wo-food-budget.html)
              The paper sheet, live: Date · Place of Business · Amount (incl.
              tip), one row per receipt + a photo per row. Rows write
              IMMEDIATELY (never through the WO's batched save) so a runner's
              receipts survive anything. The budget amount is set HERE, not on
              the WO row. Rendered into the invoice PDF package with the
              receipt photos as pages. */}
          {showExpenses && wo && (
            <div style={{ position: 'fixed', inset: 0, zIndex: 10006, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: isMobile ? 0 : 20 }}
                 onClick={e => { if (e.target === e.currentTarget) setShowExpenses(false) }}>
              <div className="c-panel" style={{
                width: 580, maxWidth: '100%', maxHeight: isMobile ? '100dvh' : '88vh',
                overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12,
                ...(isMobile ? { height: '100dvh', borderRadius: 0 } : {}),
              }}>
                {/* Header — the paper sheet's title block */}
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontFamily: "'Archivo Black', sans-serif", fontSize: 15, letterSpacing: '-0.01em' }}>
                    {[wo.label || wo.client, wo.artist].filter(Boolean).join(' / ') || 'Session'}
                  </div>
                  <div style={{ fontSize: 10.5, opacity: 0.5, marginTop: 2 }}>
                    Food Budget{wo.invoice_number ? ` · INV ${wo.invoice_number}` : ''}
                  </div>
                </div>

                {/* Budget bar — Budget is EDITABLE here (and only here) */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                  <div style={{ background: 'var(--c-wash)', borderRadius: 12, padding: '9px 12px', textAlign: 'center' }}>
                    <input
                      className="c-mono"
                      value={wo.food_amount}
                      disabled={readOnly}
                      inputMode="decimal"
                      placeholder="$0.00"
                      onChange={e => {
                        setDirtyFields(prev => new Set(prev).add('food_amount'))
                        setWo(w => w ? { ...w, food_amount: e.target.value } : w)
                      }}
                      onBlur={e => {
                        const n = parseFloat(e.target.value.replace(/[^0-9.-]/g, ''))
                        if (!isNaN(n)) setWo(w => w ? { ...w, food_amount: n.toFixed(2) } : w)
                      }}
                      style={{ width: '100%', textAlign: 'center', background: 'transparent', border: 'none', outline: 'none', color: 'var(--c-fg)', fontFamily: "'Archivo Black', sans-serif", fontSize: 16, letterSpacing: '-0.02em' }}
                    />
                    <div style={{ fontSize: 9, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', opacity: 0.45, marginTop: 1 }}>Budget</div>
                  </div>
                  <div style={{ background: 'var(--c-wash)', borderRadius: 12, padding: '9px 12px', textAlign: 'center' }}>
                    <div style={{ fontFamily: "'Archivo Black', sans-serif", fontSize: 16, letterSpacing: '-0.02em' }}>${foodSpent.toFixed(2)}</div>
                    <div style={{ fontSize: 9, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', opacity: 0.45, marginTop: 1 }}>Spent</div>
                  </div>
                  <div style={{ background: 'var(--c-wash)', borderRadius: 12, padding: '9px 12px', textAlign: 'center' }}>
                    <div style={{ fontFamily: "'Archivo Black', sans-serif", fontSize: 16, letterSpacing: '-0.02em', color: foodRemaining < 0 ? 'var(--c-st-hot)' : 'var(--c-st-booked)' }}>
                      {foodRemaining < 0 ? `−$${Math.abs(foodRemaining).toFixed(2)}` : `$${foodRemaining.toFixed(2)}`}
                    </div>
                    <div style={{ fontSize: 9, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', opacity: 0.45, marginTop: 1 }}>
                      {foodRemaining < 0 ? 'Over budget' : 'Remaining'}
                    </div>
                  </div>
                </div>
                {/* THE BILL (Eli, 2026-09-17): receipts + the service fee (45% default). The
                    tiles above are the runner's view (budget vs spent); this
                    line is what the label is charged, and what the package prints. */}
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 14, flexWrap: 'wrap', margin: '8px 2px 12px', fontSize: 11, fontFamily: 'Inter', color: 'var(--c-fg-2)' }}>
                  <span>Receipts <b className="c-mono" style={{ color: 'var(--c-fg)' }}>${foodSpent.toFixed(2)}</b></span>
                  <span style={{ opacity: 0.4 }}>+</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    Service fee
                    {/* Adjustable per WO (Eli): whole percent, blank = default. */}
                    <input
                      value={wo?.food_fee_pct ?? ''}
                      onChange={e => setWo(w => w ? { ...w, food_fee_pct: e.target.value.replace(/[^0-9.]/g, '') } : w)}
                      placeholder={String(FOOD_SERVICE_FEE_PCT)}
                      inputMode="decimal"
                      disabled={readOnly}
                      className="c-tin c-tin-mono"
                      style={{ width: 40, textAlign: 'center', fontSize: 11, padding: '2px 4px' }}
                      title={`Service fee percent — blank means ${FOOD_SERVICE_FEE_PCT}%`}
                    />%
                    <b className="c-mono" style={{ color: 'var(--c-fg)' }}>${foodFee.toFixed(2)}</b>
                  </span>
                  <span style={{ opacity: 0.4 }}>=</span>
                  <span style={{ fontWeight: 800, color: 'var(--c-fg)' }}>Billed <b className="c-mono" style={{ fontFamily: "'Archivo Black', sans-serif", fontSize: 13, marginLeft: 2 }}>${foodBilled.toFixed(2)}</b></span>
                </div>

                {/* Rows — the sheet's columns */}
                <div>
                  <div style={{ display: 'grid', gridTemplateColumns: '64px 1fr 96px 40px 26px', gap: 8, padding: '0 8px 5px', fontSize: 9, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', opacity: 0.45 }}>
                    <span>Date</span><span>Place of business</span><span style={{ textAlign: 'right' }}>Amt incl. tip</span><span>Rcpt</span><span />
                  </div>
                  {expenses.length === 0 && (
                    <div style={{ fontSize: 11, opacity: 0.45, padding: '6px 8px' }}>No expenses yet.</div>
                  )}
                  {expenses.map(e => (
                    <div key={e.id} style={{ display: 'grid', gridTemplateColumns: '64px 1fr 96px 40px 26px', gap: 8, alignItems: 'center', background: 'var(--c-wash)', borderRadius: 10, padding: '6px 8px', marginBottom: 4 }}>
                      <input value={e.date} disabled={readOnly}
                        onChange={ev => editExpense(e.id, { date: ev.target.value })}
                        onBlur={() => saveExpense(e.id)}
                        className="c-mono"
                        style={{ background: 'var(--c-wash2)', border: 'none', borderRadius: 7, padding: '6px 7px', color: 'var(--c-fg)', fontSize: 11, outline: 'none', width: '100%', textAlign: 'center' }} />
                      <input value={e.place} disabled={readOnly} placeholder="Place"
                        onChange={ev => editExpense(e.id, { place: ev.target.value })}
                        onBlur={() => saveExpense(e.id)}
                        style={{ background: 'var(--c-wash2)', border: 'none', borderRadius: 7, padding: '6px 9px', color: 'var(--c-fg)', font: 'inherit', fontSize: 12, outline: 'none', width: '100%' }} />
                      <input value={e.amount} disabled={readOnly} placeholder="$0.00" inputMode="decimal"
                        onChange={ev => editExpense(e.id, { amount: ev.target.value })}
                        onBlur={ev => {
                          const n = parseFloat(ev.target.value.replace(/[^0-9.-]/g, ''))
                          if (!isNaN(n)) editExpense(e.id, { amount: `$${n.toFixed(2)}` })
                          // saveExpense reads state on the next tick's value; write directly.
                          supabase.from('wo_expenses').update({
                            date: e.date, place: e.place,
                            amount: !isNaN(n) ? `$${n.toFixed(2)}` : ev.target.value,
                          }).eq('id', e.id).then(({ error }) => { dbResult('Saving expense', error) })
                        }}
                        className="c-mono"
                        style={{ background: 'var(--c-wash2)', border: 'none', borderRadius: 7, padding: '6px 7px', color: 'var(--c-fg)', fontSize: 11, outline: 'none', width: '100%', textAlign: 'right' }} />
                      <button
                        type="button"
                        onClick={() => {
                          if (e.receipt_path) { viewReceipt(e.receipt_path, e.id); return }
                          if (readOnly) return
                          pendingExpenseId.current = e.id
                          expenseFileRef.current?.click()
                        }}
                        title={e.receipt_path ? 'View receipt' : 'Attach receipt photo'}
                        style={{
                          width: 34, height: 28, border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 12,
                          padding: 0, overflow: 'hidden',
                          background: e.receipt_path ? 'color-mix(in srgb, var(--c-st-booked) 22%, transparent)' : 'var(--c-wash2)',
                          opacity: rcptUploading === e.id ? 0.4 : e.receipt_path ? 1 : 0.6,
                          // The attached state wears a teal ring so a thumbnail
                          // that happens to be dark still reads as "photo here".
                          boxShadow: e.receipt_path ? 'inset 0 0 0 1.5px var(--c-st-booked)' : undefined,
                        }}
                      >
                        {/* The button IS the thumbnail once a photo exists —
                            the icon only while uploading / signing / empty. */}
                        {rcptUploading === e.id
                          ? '…'
                          : e.receipt_path
                            ? (isPdfPath(e.receipt_path)
                              ? <span style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: '.04em' }}>PDF</span>
                              : rcptBroken[e.receipt_path]
                                // A file the browser can't draw (an old HEIC upload) — say
                                // so, and tapping it opens Replace / Remove.
                                ? <span title="This receipt can't be shown — tap to replace it" style={{ fontSize: 13, color: 'var(--c-st-hot)', fontWeight: 800 }}>!</span>
                                : rcptThumbs[e.receipt_path]
                                  // eslint-disable-next-line @next/next/no-img-element
                                  ? <img src={rcptThumbs[e.receipt_path]} alt="Receipt"
                                      onError={() => setRcptBroken(prev => ({ ...prev, [e.receipt_path!]: true }))}
                                      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                                  : '🧾')
                            : '📷'}
                      </button>
                      {!readOnly ? (
                        <button type="button" className="c-x" onClick={() => deleteExpense(e.id)} title="Delete expense" style={{ fontSize: 13 }}>×</button>
                      ) : <span />}
                    </div>
                  ))}
                  {!readOnly && (
                    <button type="button" onClick={addExpense} style={{ marginTop: 6, width: '100%', minHeight: 38, background: 'var(--c-wash)', border: 'none', borderRadius: 10, color: 'var(--c-fg)', opacity: 0.65, font: 'inherit', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                      + Add expense
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button type="button" className="c-btn c-control" onClick={() => setShowExpenses(false)} style={{ cursor: 'pointer' }}>Done</button>
                </div>
              </div>
            </div>
          )}

          {/* Receipt lightbox */}
          {receiptPreview && (
            <div style={{ position: 'fixed', inset: 0, zIndex: 10008, background: 'rgba(0,0,0,0.82)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, padding: 16 }}
                 onClick={() => setReceiptPreview(null)}>
              {receiptPreview.pdf
                ? <iframe src={receiptPreview.url} title="Receipt" onClick={ev => ev.stopPropagation()}
                    style={{ width: 'min(94vw, 760px)', height: '78vh', border: 'none', borderRadius: 8, background: '#fff' }} />
                : rcptBroken[receiptPreview.path]
                  ? <div onClick={ev => ev.stopPropagation()} style={{ color: '#fff', fontSize: 13, maxWidth: 360, textAlign: 'center', lineHeight: 1.5 }}>
                      This receipt was saved in a format the browser can't show (usually an iPhone HEIC photo). Tap <b>Replace</b> and pick it again — it's converted automatically now.
                    </div>
                  // eslint-disable-next-line @next/next/no-img-element
                  : <img src={receiptPreview.url} alt="Receipt" style={{ maxWidth: '94vw', maxHeight: '78vh', borderRadius: 8 }}
                      onError={() => setRcptBroken(prev => ({ ...prev, [receiptPreview.path]: true }))} />}
              <div style={{ display: 'flex', gap: 8 }} onClick={ev => ev.stopPropagation()}>
                {receiptPreview.pdf && (
                  <a className="c-btn c-control" href={receiptPreview.url} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>Open in new tab</a>
                )}
                {!readOnly && (
                  <>
                    <button type="button" className="c-btn c-control" onClick={() => replaceReceipt(receiptPreview.expenseId)}>Replace</button>
                    <button type="button" className="c-btn c-control" style={{ color: 'var(--c-st-hot)' }} onClick={() => removeReceipt(receiptPreview.expenseId)}>Remove</button>
                  </>
                )}
                <button type="button" className="c-btn c-control" onClick={() => setReceiptPreview(null)}>Close</button>
              </div>
            </div>
          )}

          {/* Hidden receipt file input — camera-first on phones */}
          <input
            ref={expenseFileRef}
            type="file"
            accept="image/*,.heic,.heif,application/pdf,.pdf"
            capture="environment"
            style={{ display: 'none' }}
            onChange={e => { const f = e.target.files?.[0]; if (f) uploadReceipt(f) }}
          />
          {readOnly && (
            <button onClick={onClose} className="c-soft c-control c-raised" style={{ ...(isMobile ? { flex: '1 1 0', minHeight: 48, fontSize: 12 } : {}) }}>
              Close
            </button>
          )}
        </div>

        {/* ── SCROLLABLE BODY ──────────────────────────────────────────────── */}
        <div style={isMobile
          ? { padding: '16px 14px', display: 'flex', flexDirection: 'column', gap: 20, flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch' }
          // wide: mock density — the popup itself should barely scroll; the
          // bins do the scrolling (Eli, 2026-08-18: "so much scrolling now").
          : { padding: wide ? '10px 22px 18px' : '24px 28px', display: 'flex', flexDirection: 'column', gap: wide ? 14 : 24, flex: 1, minHeight: 0, overflowY: 'auto' }}>

          {/* SESSION INFO — every phone's top, read-only (mirrors the Runner WO
              card). The one exception is a booking being ADDED from a phone
              (phoneAdd, v1.70.1), which gets the editable session top below
              instead; showing both would say everything twice. */}
          {isMobile && !phoneAdd && (() => {
            const contactPhone = booking.phone || wo.phone
            const sessionRows: [string, any][] = [
              [wo.payment_status === 'Billing' ? 'Label / A&R' : 'Client',
                wo.payment_status === 'Billing'
                  ? [booking.label || wo.label, booking.client_name || wo.client].filter(Boolean).join(' / ')
                  : (booking.client_name || wo.client)],
              ['Artist', booking.artist || wo.artist],
              ['Engineer', booking.engineer_name || wo.engineer],
              // "August 17th, 2026", not the raw DB date (Eli, 2026-08-16);
              // multi-day sessions show the full range.
              ['Date', (() => {
                const dStart = booking.start_date || wo.session_date
                if (!dStart) return ''
                const dEnd = booking.end_date && booking.end_date !== dStart ? booking.end_date : null
                return dEnd ? `${longDate(dStart)} – ${longDate(dEnd)}` : longDate(dStart)
              })()],
              ['Time', [booking.from_time, booking.to_time].filter(Boolean).join(' – ')],
              ['Studio', booking.studio || (wo.studios ?? []).join(', ')],
              // Billing pipeline + live balance chip — a runner takes COD at the
              // desk, so an outstanding balance is a fact they must see up top.
              ['Billing', wo.payment_status],
            ]
            return (
              <div style={mCard}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                  <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--c-fg-2)' }}>Session Info</div>
                  {/* The locked-top marker (Eli: "lock the client block at the
                      top"). In runner mode this card is the WHOLE top — the
                      editable META/client panel never renders — so the chip is
                      the truthful label, not a decoration. */}
                  {runner && <span style={{ fontSize: 8.5, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--c-fg-3)' }}>🔒 Set by the office</span>}
                </div>
                {sessionRows.filter(([, v]) => v).map(([l, v]) => (
                  <div key={l} style={{ display: 'flex', gap: 8, marginBottom: 5, alignItems: 'center' }}>
                    <span style={{ fontSize: 10, color: 'var(--c-fg-2)', fontFamily: 'Inter', minWidth: 60 }}>{l}</span>
                    <span style={{ fontSize: 11, color: 'var(--c-fg)', fontFamily: 'Inter' }}>{v}</span>
                    {/* COD ONLY (Eli 2026-08-24): hot means "collect at the
                        desk". A label session with an open invoice is normal
                        billing-hub business, not an alarm — painting it red
                        teaches people to ignore red. */}
                    {l === 'Billing' && balanceDue > 0 && wo.payment_status === 'COD' && (
                      <span style={{ fontSize: 8.5, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', background: 'var(--c-st-hot)', color: 'var(--c-hot-text, #fff4f2)', borderRadius: 99, padding: '2px 8px' }}>Balance due</span>
                    )}
                  </div>
                ))}
                {/* FOOD BUDGET on the phone/runner card (2026-08-24) — the
                    runner FILLS the expense report, so the way in lives here.
                    The on/off is the office's; runners get the amount + the
                    balance bubble that opens the report. */}
                {wo.food_budget && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.04em', background: 'var(--c-st-booked)', color: 'var(--c-chip-ink)', borderRadius: 99, padding: '6px 14px' }}>
                      Food budget{foodBudgetNum > 0 && <span className="c-mono" style={{ fontWeight: 400, marginLeft: 7 }}>${foodBudgetNum.toFixed(2)}</span>}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowExpenses(true)}
                      style={{ border: 'none', font: 'inherit', cursor: 'pointer', fontSize: 10.5, padding: '6px 14px', borderRadius: 99, background: 'var(--c-wash2)', color: 'var(--c-fg)', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    >
                      <span className="c-mono" style={{ color: foodRemaining < 0 ? 'var(--c-st-hot)' : 'var(--c-st-booked)', fontWeight: foodRemaining < 0 ? 700 : 400 }}>
                        {foodRemaining < 0 ? `$${Math.abs(foodRemaining).toFixed(2)} over` : `$${foodRemaining.toFixed(2)} left`}
                      </span>
                      <span style={{ opacity: 0.5 }}>›</span>
                    </button>
                  </div>
                )}
                {/* A&R / client contact number — calling is always allowed even
                    when the block is locked (Eli, 2026-08-15). */}
                {contactPhone && (
                  <div style={{ display: 'flex', gap: 8, marginBottom: 5, alignItems: 'center' }}>
                    <span style={{ fontSize: 10, color: 'var(--c-fg-2)', fontFamily: 'Inter', minWidth: 60 }}>Phone</span>
                    <a href={`tel:${contactPhone.replace(/[^0-9+]/g, '')}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'var(--c-wash2)', borderRadius: 99, padding: '2px 10px', fontSize: 10.5, fontFamily: 'Inter', color: 'var(--c-fg)', textDecoration: 'none' }}>
                      📞 {contactPhone}
                    </a>
                  </div>
                )}
              </div>
            )
          })()}

          {/* ══ TWO COLUMNS · words left, numbers right ═════════════════════════
              On mobile and for block events both wrappers go `display: contents`,
              so every child below drops straight back into the body's flex column
              in its original sequence (that is what the ORD numbers guarantee).
              Nothing about the mobile render changes. */}
          <div style={wide
            ? { display: 'grid', gridTemplateColumns: '0.72fr 1.28fr', gap: 13, alignItems: 'stretch', minHeight: 0 }
            : { display: 'contents' }}>

          {/* ══ WORDS COLUMN ══════════════════════════════════════════════════ */}
          <div style={wide
            ? { display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }
            : { display: 'contents' }}>

          {/* LETTERHEAD — OPEN SPACE, TOP-LEFT (ruling 2026-08-18). Was a centred
              three-line masthead with the invoice number floated opposite it, which
              spent a full band of the sheet on branding and put the WO's own number
              nowhere. Now: who we are on the left, WHICH work order on the right,
              at size, with the invoice number under it. No box — real padding is
              what makes a letterhead read as a letterhead.
              Invoice # is deliberately in TWO places (mock ruling): here, always
              visible, and editable in the Invoice/PO/Food row below. */}
          <div style={{ order: ORD.letterhead, textAlign: wide ? 'left' : 'center', paddingBottom: wide ? 2 : 20, display: (isMobile || isBlock) ? 'none' : 'block' }}>
            {wide ? (
              <div style={{ padding: '2px 4px 6px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14 }}>
                <div style={{ minWidth: 0 }}>
                  <div className="c-arch" style={{ fontSize: 17, letterSpacing: '-0.02em' }}>Paramount Recording</div>
                  <div style={{ fontFamily: 'Inter', fontSize: 10, color: 'var(--c-fg-2)', marginTop: 7, lineHeight: 1.7 }}>
                    6245 Santa Monica Blvd, Hollywood, CA 90038<br />
                    (323) 465-4000 · booking@paramountrecording.com
                  </div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div className="c-arch" style={{ fontSize: 24, letterSpacing: '-0.02em' }}>{wo.wo_number || 'WO'}</div>
                  <div style={{ fontFamily: "'DM Mono', ui-monospace, monospace", fontSize: 11, color: 'var(--c-fg-2)', marginTop: 2 }}>
                    Invoice #{wo.invoice_number || '—'}
                  </div>
                  {/* Status + Complete, as the mock draws them (Eli, 2026-08-18
                      — "copy the mock exactly"). I had left Complete out on the
                      2026-08-13 "million buttons up here" ruling, since the
                      action bar already has one; overruled. Same handler as the
                      action bar's button, same disabled rule, so the two can
                      never disagree about what Complete means. */}
                  <div data-no-print="" style={{ marginTop: 7, display: 'flex', gap: 6, justifyContent: 'flex-end', alignItems: 'center' }}>
                    {/* WO history (Eli, 2026-09-01) — the paper original, back.
                        Gated on resolvedWoId: a WO-less block has no history. */}
                    {resolvedWoId && !runner && (
                      <button
                        type="button"
                        onClick={() => setHistOpen(true)}
                        title="History — every change, and the original work order"
                        style={{ background: 'none', color: 'var(--c-fg-3)', fontSize: 10, fontWeight: 800, letterSpacing: '0.05em', cursor: 'pointer', padding: '4px 6px' }}
                      >⟲ HISTORY</button>
                    )}
                    <StatusBadge status={wo.status} />
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => handleComplete()}
                        disabled={completing || saving}
                        className={`c-pill c-control ${isCompleted ? 'c-fill-booked' : ''}`}
                        // c-pill has no background of its own — the fill classes
                        // supply it — so the un-completed state painted black on
                        // black (Eli, 2026-08-18: "complete is black and cant
                        // see"). Wash2 + fg, same recipe as the mock's pill.
                        style={{ cursor: (completing || saving) ? 'default' : 'pointer', opacity: (completing || saving) ? 0.4 : 1, ...(isCompleted ? {} : { background: 'var(--c-wash2)', color: 'var(--c-fg)' }) }}
                        title={isCompleted ? 'Reopen this work order' : 'Complete this work order'}
                      >
                        {completing ? (isCompleted ? 'Reopening…' : 'Completing…') : isCompleted ? '↺ Reopen' : '✓ Complete'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div style={{ fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, fontSize: 15, color: 'var(--c-fg)', letterSpacing: '0.06em', textTransform: 'uppercase' }}>Paramount Recording Group</div>
                <div style={{ fontFamily: 'Inter', fontSize: 10, color: 'var(--c-fg-2)', marginTop: 3 }}>Paramount · Encore · Ameraycan · Wilder · Track</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
                  <span style={{ fontFamily: 'Inter', fontSize: 10, color: 'var(--c-fg-2)' }}>Recording Studios (323) 465-4000</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontFamily: 'Inter', fontSize: 10, color: 'var(--c-fg-2)' }}>Invoice #</span>
                    <span style={{ fontFamily: 'DM Mono', fontSize: 11, color: 'var(--c-fg)', minWidth: 60 }}>{wo.invoice_number || '—'}</span>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* SESSION-LEVEL TOP — status bar + session type + billing + client panel.
              No per-day schedule here (studios / dates / times / rates / engineers
              live ONLY in the Studio Time table — see docs/WO-SPEC.md §3). Hidden on
              a phone; the read-only SESSION INFO card above replaces it there.
              Except while ADDING from a phone (phoneAdd): then it shows, in a
              card like every other phone section. */}
          <div style={isMobile && !phoneAdd ? { display: 'none' } : { order: ORD.sessionTop, display: 'flex', flexDirection: 'column', gap: wide ? 12 : 16, minWidth: 0, ...(phoneAdd ? mCard : {}) }}>

            {/* Status — ONE housing (§8). This was six separate raised pills; the
                selected one now presses IN and fills with its own status colour,
                which is sanctioned here because the field IS status (§5). */}
            {/* STATUS + SESSION TYPE BACK ABOVE THE CONTACT CARD (Eli,
                2026-08-24 — reversing his own 2026-08-18 ruling that put them
                under it). Wide order is now: status (1) → type (2) → client
                card (3) → Invoice/PO (4) → Food budget (5) → notes (6). */}
            {/* c-seg-tiny on wide (Eli, 2026-08-18: "sesstoin status is two
                rows") — six pills at the tiny size fit the words column on one
                line. Non-wide keeps the full-size seg. */}
            {/* EIGHT NOW (Tenant, 2026-09-28): the housing wraps to two rows of
                four — see .c-seg-status. One line was the rule at seven. */}
            {/* ALL SEVEN VISIBLE, ONE LINE, NO SCROLL (Eli, 2026-09-03).
                The 2026-08-26 version scrolled sideways when Lockout made it
                seven, which hid Lockout itself at the non-wide width — the
                status you cannot see is the status nobody sets. `c-seg-status`
                (globals.css) fits them at every width by tightening padding and
                tracking; the horizontal scroll is deliberately gone. */}
            <div className={`c-seg c-seg-status${wide ? ' c-seg-tiny' : ''}`} style={{ order: wide || (officePhone && !isBlock) ? 1 : undefined, alignSelf: 'stretch', whiteSpace: 'nowrap' }}>
              {/* MIXED (2026-09-19): when day cards disagree with the session,
                  the bar stops claiming one status. Tapping any status here is
                  "all days" — it writes session_status AND clears every day's
                  own override. Set a single day on its card. */}
              {mixedSummary && (
                <button type="button" disabled className="c-on" title={Object.entries(mixedSummary).map(([k, n]) => `${n} ${k}`).join(' · ')} style={{ cursor: 'default', background: 'linear-gradient(90deg, var(--c-st-booked) 0 55%, var(--c-wash2) 55%)', color: 'var(--c-chip-ink)' }}>
                  Mixed
                </button>
              )}
              {SESSION_STATUSES.map(([val, lbl]) => {
                const on = !mixedSummary && wo.session_status === val
                return (
                  <button key={val} type="button" disabled={readOnly}
                    className={on ? `c-on ${statusFillClass(val)}` : ''}
                    onClick={() => {
                      setDirtyFields(prev => new Set(prev).add('session_status'))
                      setWo(w => w ? { ...w, session_status: val } : w)
                      setStRows(prev => prev.some(r => r.day_status) ? prev.map(r => ({ ...r, day_status: null as StRow['day_status'] })) : prev)
                    }}
                    style={{ cursor: readOnly ? 'default' : 'pointer' }}>
                    {lbl}
                  </button>
                )
              })}
            </div>
            {mixedSummary && (
              <div style={{ order: wide || (officePhone && !isBlock) ? 1 : undefined, fontSize: 10.5, fontFamily: 'Inter', color: 'var(--c-fg-3)', marginTop: -4 }}>
                {Object.entries(mixedSummary).map(([k, n]) => `${n} ${k}`).join(' · ')} — set a day on its card, or tap a status above to set every day.
              </div>
            )}

            {/* BLOCK view — Tour/Tech/Open-Hours: just a title + dates + times */}
            {isBlock && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 560 }}>
                <div style={{ fontSize: 11, color: 'var(--c-fg-3)', fontFamily: 'Inter' }}>
                  {SESSION_STATUSES.find(([v]) => v === wo.session_status)?.[1]} block — no work order or billing, just a calendar event.
                </div>
                <div>
                  <div style={{ ...metaLabel, marginBottom: 6 }}>Title</div>
                  <input value={wo.client} onChange={e => { setDirtyFields(prev => new Set(prev).add('client')); setWo(w => w ? { ...w, client: e.target.value } : w) }} placeholder="Name this block" className="c-input c-inset2" />
                </div>
                <div style={{ display: 'flex', gap: 12 }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ ...metaLabel, marginBottom: 6 }}>Start date</div>
                    <input type="date" value={blockStart} onChange={e => setBlockStart(e.target.value)} className="c-input c-inset2" />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ ...metaLabel, marginBottom: 6 }}>End date</div>
                    <input type="date" value={blockEnd} onChange={e => setBlockEnd(e.target.value)} className="c-input c-inset2" />
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 12 }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ ...metaLabel, marginBottom: 6 }}>From</div>
                    <TimeInput value={wo.from_time} onChange={v => { setDirtyFields(prev => new Set(prev).add('from_time')); setWo(w => w ? { ...w, from_time: v } : w) }} className="c-input c-inset2" />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ ...metaLabel, marginBottom: 6 }}>To</div>
                    <TimeInput value={wo.to_time} onChange={v => { setDirtyFields(prev => new Set(prev).add('to_time')); setWo(w => w ? { ...w, to_time: v } : w) }} className="c-input c-inset2" />
                  </div>
                </div>
              </div>
            )}

            {/* ONE COLUMN ON ADMIN DESKTOP (2026-08-18). This was a 0.85fr/1fr
                pair — session meta beside the client card — which is the shape
                that has to go when the whole sheet becomes words-left /
                numbers-right: the client card IS the words column's anchor and
                cannot sit in a sub-column of it.
                Order on the desktop stack: Session Type → ★ locked contact card
                → Invoice/PO/Food → Booking notes. `display: contents` on the old
                left-hand wrapper is what lets the three meta blocks interleave
                with the client card without moving any of their markup. */}
            {!isBlock && (
            /* `display: contents` on BOTH this and the wrapper below is what
               lets the status bar (a sibling above, outside this block) sit
               between the client card and the Invoice row. Everything inside
               becomes a direct flex child of the session top, so one `order`
               scale covers all five. */
            /* THE PHONE'S ORDER (v1.70.1), on the same `order` scale desktop
               uses, so both wrappers dissolve on a phone too.
               · Any phone work order: desktop's order. status 1 → session
                 type 2 → client 3 → Invoice / PO 4 → food budget 5 → notes 6.
               · ADDING (phoneAdd), Eli 2026-12-30: "client name should be
                 top. then its status, and then client section and then the
                 rest. and lets remove invoice, po, food budget, rentals and
                 session notes." The client name is the sheet's title; then
                 status 1 → client 2 → session type 3 → booking notes 6.
                 Invoice / PO and food budget are hidden, not removed: they
                 stay mounted so the first save never blanks them. */
            <div style={wide || officePhone
              ? { display: 'contents' }
              : { display: 'grid', gridTemplateColumns: '0.85fr 1fr', gap: 20, alignItems: 'stretch' }}>

              {/* Left — session type + meta + notes. NO container of its own:
                  the wells carve into the sheet directly. It used to be a
                  c-bg box sitting inside the sheet, which put a surface between
                  panel and control for no reason (§8: panel → control, nothing
                  between). */}
              <div style={wide || officePhone ? { display: 'contents' } : { display: 'flex', flexDirection: 'column', gap: 18 }}>
                <div style={{ order: wide ? 2 : phoneAdd ? 3 : officePhone ? 2 : 4 }}>
                  <div style={{ ...metaLabel, marginBottom: 8 }}>Session Type</div>
                  {/* ONE housing (§8) — was three loose pills. Tiny on wide,
                      same reason as the status seg above. */}
                  <div className={wide ? 'c-seg c-seg-wrap c-seg-tiny' : 'c-seg c-seg-wrap'}>
                    {SESSION_TYPES.map(([val, lbl]) => (
                      <button key={val} type="button" disabled={readOnly}
                        className={wo.session_type === val ? 'c-on' : ''}
                        onClick={() => { setDirtyFields(prev => new Set(prev).add('session_type')); setWo(w => w ? { ...w, session_type: val } : w) }}
                        style={{ cursor: readOnly ? 'default' : 'pointer' }}>
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                {/* ONE SLIM ROW (§8 IdWell). Invoice #, PO # and Food budget were
                    three full-width rows with labels stacked above — three lines
                    and the panel's whole width spent on about five characters
                    each. They now share a line at their natural widths, and the
                    reclaimed height all goes to Booking Notes below. */}
                {/* ONE ROW, THREE SAME-SIZE FIELDS, directly under the contact
                    card (mock ruling 2026-08-18). PO gets 1.35 rather than a
                    true third because it is the only one of the three carrying a
                    second control — the Not req'd toggle — and starving that
                    field to make the row arithmetically equal would cost the
                    thing the row is for. */}
                <div style={wide
                  ? { order: 4, display: 'grid', gridTemplateColumns: '1fr 1.35fr', gap: 8, alignItems: 'center', background: 'var(--c-wash)', borderRadius: 12, padding: '10px 12px' }
                  : phoneAdd ? { display: 'none' }
                  : { order: officePhone ? 4 : undefined, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  {/* MOCK VALUES, NOT HOUSE COMPONENTS (2026-08-18). These were
                      three loose wells with inline `Inv #` / `PO #` / `Food $`
                      prefixes. The mock stacks a small-caps label ABOVE each
                      field and sits the whole row in one tinted block — copied
                      exactly. The `display: contents` wrappers keep the
                      non-wide (phone) render as three bare flex children. */}
                  <div style={wide ? { minWidth: 0 } : { display: 'contents' }}>
                  {wide && <div style={{ ...kLabel, marginBottom: 3 }}>Invoice #</div>}
                  <div className="c-well" style={wide ? { minWidth: 0 } : { flex: '0 1 132px', minWidth: 118 }}>
                    {!wide && <span className="c-pfx">Inv #</span>}
                    <input
                      className="c-mono"
                      value={wo.invoice_number}
                      disabled={readOnly}
                      placeholder="—"
                      onChange={e => { setDirtyFields(prev => new Set(prev).add('invoice_number')); setWo(w => w ? { ...w, invoice_number: e.target.value } : w) }}
                    />
                  </div>
                  </div>
                  {/* PO NUMBERS ARE LONG (Eli, 2026-08-13). A label's PO can run
                      well past ten characters, and this was sized off Inv #,
                      which never does. It gets the widest basis on the row. */}
                  <div style={wide ? { minWidth: 0 } : { display: 'contents' }}>
                  {wide && <div style={{ ...kLabel, marginBottom: 3 }}>PO #</div>}
                  <div className="c-well" style={wide ? { minWidth: 0 } : { flex: '1 1 210px', minWidth: 160 }}>
                    {!wide && <span className="c-pfx">PO #</span>}
                    <input
                      className="c-mono"
                      value={wo.po_number}
                      disabled={readOnly || wo.no_po_needed}
                      placeholder={wo.no_po_needed ? '' : '—'}
                      onChange={e => { setDirtyFields(prev => new Set(prev).add('po_number')); setWo(w => w ? { ...w, po_number: e.target.value } : w) }}
                    />
                    {/* THE FIELD ANSWERS ITS OWN QUESTION (RULING 2026-08-13,
                        option A). This was a separate "PO req'd Yes/No" segment
                        with a floating label — a full field's width spent on a
                        yes/no, sitting beside the field it was about.

                        The rule it serves is unchanged and still load-bearing:
                        approval waits in Awaiting PO until there is a PO number
                        OR this is set. It is the one thing PRSFlo cannot work
                        out for itself, so it stays visible on EVERY work order
                        — never behind a disclosure — because Eli wants the
                        habit of answering it. */}
                    <button
                      type="button"
                      disabled={readOnly}
                      className={`c-poreq${wo.no_po_needed ? ' c-on' : ''}`}
                      title={wo.no_po_needed
                        ? 'This job does not need a PO — approval is not waiting on one'
                        : 'Mark this job as not needing a PO'}
                      onClick={() => {
                        setDirtyFields(prev => new Set(prev).add('no_po_needed'))
                        setWo(w => w ? { ...w, no_po_needed: !w.no_po_needed } : w)
                      }}
                    >
                      Not req&apos;d
                    </button>
                  </div>
                  </div>
                </div>

                {/* FOOD BUDGET — TWO BUBBLES (Eli 2026-08-24, mock
                    wo-top-rework.html; supersedes the 08-13 "just an amount"
                    ruling now that the expense report exists). Bubble 1 IS the
                    on/off and carries the amount when on; bubble 2 is the live
                    balance and opens the expense report, where the amount is
                    actually set. */}
                <div style={wide
                  ? { order: 5, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }
                  : phoneAdd ? { display: 'none' }
                  : { order: officePhone ? 5 : undefined, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => {
                      setDirtyFields(prev => new Set(prev).add('food_budget'))
                      setWo(w => w ? { ...w, food_budget: !w.food_budget } : w)
                    }}
                    className="c-pill c-control"
                    style={{
                      cursor: readOnly ? 'default' : 'pointer', border: 'none', font: 'inherit',
                      fontSize: 10.5, fontWeight: 800, letterSpacing: '0.04em', padding: '7px 16px', borderRadius: 99,
                      background: wo.food_budget ? 'var(--c-st-booked)' : 'var(--c-wash)',
                      color: wo.food_budget ? 'var(--c-chip-ink)' : 'var(--c-fg)',
                      opacity: wo.food_budget ? 1 : 0.55,
                    }}
                    title={wo.food_budget ? 'Turn the food budget off' : 'Turn a food budget on for this session'}
                  >
                    Food budget
                    {wo.food_budget && foodBudgetNum > 0 && (
                      <span className="c-mono" style={{ fontWeight: 400, marginLeft: 8 }}>${foodBudgetNum.toFixed(2)}</span>
                    )}
                  </button>
                  {wo.food_budget && (
                    <button
                      type="button"
                      onClick={() => setShowExpenses(true)}
                      className="c-pill c-control"
                      style={{
                        cursor: 'pointer', border: 'none', font: 'inherit', fontSize: 10.5,
                        padding: '7px 16px', borderRadius: 99, background: 'var(--c-wash2)', color: 'var(--c-fg)',
                        display: 'inline-flex', alignItems: 'center', gap: 7,
                      }}
                      title="Open the expense report"
                    >
                      <span className="c-mono" style={{
                        color: foodRemaining < 0 ? 'var(--c-st-hot)' : 'var(--c-st-booked)',
                        fontWeight: foodRemaining < 0 ? 700 : 400,
                      }}>
                        {foodRemaining < 0
                          ? `$${Math.abs(foodRemaining).toFixed(2)} over`
                          : `$${foodRemaining.toFixed(2)} left`}
                      </span>
                      <span style={{ opacity: 0.5 }}>›</span>
                    </button>
                  )}
                </div>

                {/* Booking notes — internal/ops notes about the booking; never printed */}
                {/* THE THREE NOTE BOXES MUST NOT READ AS ONE KIND (mock ruling).
                    Booking notes and Needs attention are INTERNAL: orange tag,
                    wash2 tint. Session notes is what the client's session was —
                    it stays plain. On admin desktop the three are compact and
                    ordered Booking → Session → Needs attention, and any of them
                    may shrink as the column needs; on mobile this box keeps its
                    full 190px, which is where it is actually typed into. */}
                <div data-no-print="" style={wide
                  ? { order: 6, display: 'flex', flexDirection: 'column', background: 'var(--c-wash2)', borderRadius: 12, padding: '9px 12px' }
                  : officePhone ? { order: 6, display: 'flex', flexDirection: 'column' }
                  : { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                  <div style={{ ...metaLabel, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                    Booking Notes
                    <span style={wide ? internalTag : { fontSize: 8, fontFamily: 'Inter', fontWeight: 700, letterSpacing: '0.06em', color: 'var(--c-st-warm)', borderRadius: 3, padding: '1px 5px', textTransform: 'uppercase' }}>Internal{wide ? '' : ' only'}</span>
                    {/* LEAD PULL (2026-12-21): says where the notes came from. */}
                    {pulledLead && (
                      <span style={{ marginLeft: 'auto', fontSize: 10, fontFamily: "'DM Mono', monospace", fontWeight: 600, letterSpacing: 0, textTransform: 'none', color: 'var(--c-st-booked)', whiteSpace: 'nowrap' }}>
                        From CRM lead · {leadShortDate(pulledLead.created_at)}
                      </span>
                    )}
                  </div>
                  {/* Absorbs everything the meta row gave back — the notes are the
                      only field here anyone writes a paragraph into, so they get
                      the height rather than leaving it as dead panel. */}
                  <textarea
                    className="c-area"
                    value={wo.booking_notes}
                    disabled={readOnly}
                    onChange={e => { setDirtyFields(prev => new Set(prev).add('booking_notes')); setWo(w => w ? { ...w, booking_notes: e.target.value } : w) }}
                    placeholder="Ops notes about the booking — arrival, payment, past experience… never on the invoice."
                    style={wide ? { minHeight: 62, background: 'transparent', boxShadow: 'none', padding: 0 } : officePhone ? { minHeight: 96 } : { flex: 1, minHeight: 190 }}
                  />
                </div>
              </div>

              {/* ★ THE LOCKED CONTACT CARD — the anchor of the words column.
                  In `wide` it renders LABEL-as-hero for label clients (person
                  for COD), the artist well sized to its content, and A&R beside
                  Admin with ellipsizing emails and icon actions. Same component,
                  same state, same saves — only its arrangement differs. */}
              <div ref={clientPanelRef} style={wide ? { order: 3, minWidth: 0, display: 'flex', flexDirection: 'column' } : { order: phoneAdd ? 2 : officePhone ? 3 : undefined, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                <ClientPanel value={clientValue} onChange={handleClientChange} readOnly={readOnly} layout={wide ? 'wide' : 'stack'} leadSearch={canPullLead} onLeadPick={handleLeadPick} />
              </div>
            </div>
            )}
          </div>

          {/* Session notes → Needs attention, the bottom of the WORDS column
              (mock ruling): Booking notes (internal) → Session notes (plain) →
              Needs attention (internal), each smaller than the last. */}
          {!isBlock && (<>

          {/* SESSION NOTES — the whole session, in the client's terms. Plain: no
              orange tag, no wash2 tint. It is the one of the three notes boxes
              that is NOT internal, and it has to look unlike the other two. */}
          <div style={{ order: ORD.sessionNotes, display: 'flex', flexDirection: 'column', gap: 16, ...(isMobile ? mCard : {}), ...(phoneAdd ? { display: 'none' } : {}) }}>
            <div>
              <SectionHeader carved title="Session Notes" />
              <textarea value={wo.session_notes} onChange={e => { setDirtyFields(prev => new Set(prev).add('session_notes')); setWo(w => w ? { ...w, session_notes: e.target.value } : w) }}
                style={{ width: '100%', minHeight: wide ? 58 : 90, background: 'var(--c-wash)', borderRadius: 5, color: 'var(--c-fg)', fontFamily: 'Inter', fontSize: 11, padding: '8px 10px', outline: 'none', resize: 'vertical', lineHeight: 1.6, boxSizing: 'border-box' }} />
            </div>
            {wo.payment_status === 'COD' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 9, fontFamily: 'Inter', color: 'var(--c-fg-3)', lineHeight: 1.8, padding: '10px 12px', background: 'var(--c-wash)', borderRadius: 5 }}>
                  By signing below, I acknowledge that I am authorized to approve charges for this session. I accept responsibility for all associated costs and understand that payment is due in full at the time of service unless otherwise agreed. I also acknowledge that Paramount Recording is not responsible for any media, personal items, or equipment left behind.
                  <br /><br />
                  <em>No Tapes, CDs, DVDs, Thumb Drives, Computer Drives or other Recording Media will be released until payment in full is received.</em>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '80px 1fr', gap: 8, alignItems: 'center' }}>
                  <div style={metaLabel}>Date</div>
                  <span style={{ fontSize: 11, fontFamily: 'Inter', color: 'var(--c-fg)' }}>{new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '80px 1fr', gap: 8, alignItems: 'center' }}>
                  <div style={metaLabel}>Print Name</div>
                  <input value={wo.print_name} onChange={e => { setDirtyFields(prev => new Set(prev).add('print_name')); setWo(w => w ? { ...w, print_name: e.target.value } : w) }} className="c-tin" />
                </div>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <div style={metaLabel}>Signature</div>
                    {!readOnly && <button type="button" onClick={clearAdminSignature} style={{ background: 'none', borderRadius: 4, padding: '2px 8px', color: 'var(--c-fg-2)', fontSize: 10, cursor: 'pointer', fontFamily: 'Inter' }}>Clear</button>}
                  </div>
                  {!readOnly && (
                  <canvas
                    ref={adminCanvasRef}
                    width={700}
                    height={200}
                    onMouseDown={startAdminDraw}
                    onMouseMove={continueAdminDraw}
                    onMouseUp={endAdminDraw}
                    onMouseLeave={endAdminDraw}
                    onTouchStart={startAdminDraw}
                    onTouchMove={continueAdminDraw}
                    onTouchEnd={endAdminDraw}
                    style={{ width: '100%', height: 100, background: 'var(--c-bg)', borderRadius: 6, display: 'block', touchAction: 'none', cursor: 'crosshair' }}
                  />
                  )}
                  {wo.signature_data && <div style={{ fontSize: 9, color: 'var(--c-fg-3)', fontFamily: 'Inter', marginTop: 4 }}>Signature captured ✓</div>}
                </div>
              </div>
            )}
          </div>

          {/* NEEDS ATTENTION — internal only, never printed.
              ONE STRIP, PINNED TO THE COLUMN BOTTOM (mock ruling 2026-08-18).
              It was a full section with a 80px textarea always standing open at
              the very bottom of the work order — about a third of the words
              column spent on a field that is empty on most sessions. It is now
              `margin-top: auto` so it hugs the bottom of the column, collapsed
              to a single labelled strip, and GROWS ONLY WHEN IT HAS CONTENT:
              open the row (or have notes/photos already) and the full editable
              textarea and photo tools are right there. Nothing was removed. */}
          <div data-no-print="" style={wide
            ? { order: ORD.needsAttention, marginTop: 'auto', background: 'var(--c-wash2)', borderRadius: 12, padding: '7px 12px' }
            : { order: ORD.needsAttention, ...(isMobile ? mCardOrange : { paddingTop: 20 }) }}>
            <div style={wide
              ? { display: 'flex', alignItems: 'baseline', gap: 8 }
              : { marginBottom: 8 }}>
              <span style={wide
                ? kLabel
                : { fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, fontSize: 10, color: 'var(--c-st-warm)', letterSpacing: '0.12em', textTransform: 'uppercase' }}>
                Needs Attention{wide ? '' : ' / Runner Notes'}
              </span>
              {wide && <span style={internalTag}>Internal</span>}
              {wide && (
                <button
                  type="button"
                  onClick={() => setNaOpen(o => !o)}
                  className="c-x"
                  style={{ marginLeft: 'auto', fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-2)', background: 'none', boxShadow: 'none', cursor: 'pointer', padding: 0, opacity: 1 }}
                >
                  {naHasContent || naOpen ? (naOpen ? 'Hide' : 'Show') : '+ Add'}
                </button>
              )}
            </div>
            {(!wide || naOpen || naHasContent) && (
            <>
            <textarea
              value={wo.needs_attention_notes}
              onChange={e => { setDirtyFields(prev => new Set(prev).add('needs_attention_notes')); setWo(w => w ? { ...w, needs_attention_notes: e.target.value } : w) }}
              placeholder={runner ? "Raise a flag — only if something's wrong: broken, missing, damaged, unsafe, a client problem. Internal; never on the PDF." : "Internal notes only — never appears on the PDF export…"}
              style={{ width: '100%', minHeight: wide ? 46 : 80, marginTop: wide ? 6 : 0, background: 'var(--c-wash)', borderRadius: 5, color: 'var(--c-fg)', fontFamily: 'Inter', fontSize: 11, padding: '8px 10px', outline: 'none', resize: 'vertical', lineHeight: 1.6, boxSizing: 'border-box' }}
            />
            {wo.needs_attention_photos?.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                {wo.needs_attention_photos.map((url, i) => (
                  <div key={i} style={{ position: 'relative' }}>
                    <SignedImage path={url} link linkStyle={{ display: 'block', flexShrink: 0 }} alt="" style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 6, display: 'block' }} />
                    {!readOnly && (
                      <button type="button" onClick={() => deleteNAPhoto(url)} aria-label="Remove photo" style={{ position: 'absolute', top: -6, right: -6, width: 20, height: 20, borderRadius: 99, background: 'var(--c-wash2)', color: 'var(--c-fg-2)', fontSize: 11, lineHeight: 1, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>×</button>
                    )}
                  </div>
                ))}
              </div>
            )}
            {/* Photo attach — ported from the runner page; writes immediately
                (like the equipment note photos), not on Save. */}
            {!readOnly && (
              <>
                <input data-no-print="" ref={naFileRef} type="file" accept="image/*" style={{ display: 'none' }}
                  onChange={e => { const f = e.target.files?.[0]; if (f) uploadNAPhoto(f) }} />
                <button
                  type="button"
                  disabled={naUploading}
                  onClick={() => naFileRef.current?.click()}
                  style={{ marginTop: 8, fontSize: 10, fontFamily: 'Inter', color: naUploading ? 'var(--c-fg-3)' : 'var(--c-fg-2)', background: 'none', cursor: naUploading ? 'not-allowed' : 'pointer', padding: 0 }}
                >
                  {naUploading ? 'Uploading…' : '+ Add photo'}
                </button>
              </>
            )}
            </>
            )}
          </div>

          </>)}

          </div>{/* ══ end WORDS column ══ */}

          {/* ══ NUMBERS COLUMN ══════════════════════════════════════════════════
              Studio-time bin → pinned itemized total → rentals bin → payments
              and totals. The two bins scroll INDEPENDENTLY and each announces
              itself; everything below them is pinned. */}
          {!isBlock && (
          <div style={wide
            ? { display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }
            : { display: 'contents' }}>

          {/* SEED — bulk-append studio-time rows for a date range (WO-SPEC §6) */}
          {!readOnly && !runner && (
            <div style={{ order: ORD.seed, borderRadius: 12, overflow: 'hidden' }}>
              <button type="button" onClick={() => setSeedOpen(o => !o)} style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', background: 'var(--c-wash)', cursor: 'pointer', color: 'var(--c-fg-2)' }}>
                <span style={{ fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase' }}>+ Seed — add multiple days</span>
                <span style={{ fontSize: 10 }}>{seedOpen ? '▲' : '▼'}</span>
              </button>
              {seedOpen && (
                <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {seedGroups.map((seed, gi) => (
                    <div
                      key={seed.id}
                      style={{
                        display: 'flex', flexDirection: 'column', gap: 12,
                        // Groups after the first are visually separated so the
                        // panel reads as a list of shapes, not one long form.
                        ...(gi > 0 ? { borderTop: '1px solid var(--c-wash2)', paddingTop: 12 } : {}),
                      }}
                    >
                      {seedGroups.length > 1 && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ ...metaLabel, marginBottom: 0 }}>Group {gi + 1}</span>
                          <div style={{ flex: 1 }} />
                          <button
                            type="button"
                            onClick={() => setSeedGroups(prev => prev.filter(g => g.id !== seed.id))}
                            title="Remove this group"
                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--c-fg)', opacity: 0.4, fontSize: 14, padding: '0 2px' }}
                          >×</button>
                        </div>
                      )}
                      {/* Note: plain <div> wrappers, NOT <label> — a <label> forwards
                          clicks to its first control, which broke the Day/Hr toggle. */}
                      {/* ROOMS, PLURAL (2026-09-14; mock wo-seed-rooms-and-rates-
                          options.html §2). Chips, every room at every venue, the
                          same `venue|letter` vocabulary as the row cell. Picking a
                          room fills its rate from room_rates (editable below);
                          five rooms × two days is one press. A room is never
                          typed (CLAUDE.md, WO-1140). */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <span style={metaLabel}>Rooms</span>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
                          {STUDIO_LOCATIONS.map(l => (
                            <span key={l.name} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginRight: 6 }}>
                              <span style={{ fontSize: 8.5, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.06em', color: 'var(--c-fg-3)' }}>{STUDIO_SHORT[l.name] ?? l.name}</span>
                              {l.rooms.map(room => {
                                const letter = toStudioLetter(room)
                                const key = `${l.name}|${letter}`
                                const on = seed.rooms.includes(key)
                                return (
                                  <button key={key} type="button" onClick={() => toggleSeedRoom(seed.id, key)} style={{ padding: '4px 9px', borderRadius: 99, fontSize: 10, fontFamily: 'Inter', fontWeight: 700, cursor: 'pointer', background: on ? 'var(--c-fg)' : 'var(--c-wash2)', color: on ? 'var(--c-bg)' : 'var(--c-fg-2)' }}>{letter}</button>
                                )
                              })}
                            </span>
                          ))}
                        </div>
                        {/* Each picked room's rate — from the table, editable.
                            Hr type shows the hourly (day ÷ 10) beside it. */}
                        {seed.rooms.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                            {seed.rooms.map(key => {
                              const [venue, letter] = key.split('|')
                              const v = seed.rateByRoom[key] || ''
                              const dayNum = stripCurrency(v) ?? 0
                              return (
                                <span key={key} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: 'var(--c-wash)', borderRadius: 9, padding: '3px 6px 3px 9px' }}>
                                  <span style={{ fontSize: 10, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-fg-2)' }}>{roomCode(letter, venue)}</span>
                                  <input
                                    value={v}
                                    onChange={e => patchSeed(seed.id, { rateByRoom: { ...seed.rateByRoom, [key]: e.target.value } })}
                                    onBlur={e => patchSeed(seed.id, { rateByRoom: { ...seed.rateByRoom, [key]: e.target.value ? formatCurrency(e.target.value) : '' } })}
                                    placeholder="$/day"
                                    className="c-tin c-tin-mono c-tin-show"
                                    style={{ width: 72, ...(v ? {} : { background: 'color-mix(in srgb, var(--c-st-warm) 20%, transparent)', borderRadius: 5 }) }}
                                  />
                                  {seed.rateType === 'hour' && dayNum > 0 && <span style={{ fontSize: 9.5, fontFamily: "'DM Mono', ui-monospace, monospace", color: 'var(--c-fg-3)' }}>${hourlyFromDay(dayNum)}/hr</span>}
                                </span>
                              )
                            })}
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(126px, 1fr))', gap: 10 }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                          <span style={metaLabel}>Start date</span>
                          <input type="date" value={seed.start} onChange={e => patchSeed(seed.id, { start: e.target.value })} className="c-input c-inset2" />
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                          <span style={metaLabel}>End date</span>
                          <input type="date" value={seed.end} onChange={e => patchSeed(seed.id, { end: e.target.value })} className="c-input c-inset2" />
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                          <span style={metaLabel}>From</span>
                          <TimeInput value={seed.from} onChange={v => patchSeed(seed.id, { from: v })} className="c-input c-inset2" />
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                          <span style={metaLabel}>To</span>
                          <TimeInput value={seed.to} onChange={v => patchSeed(seed.id, { to: v })} className="c-input c-inset2" />
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                          <span style={metaLabel}>Type</span>
                          {/* Rates live on the room chips above; this only says
                              Day or Hr (hourly = day ÷ 10, house law). */}
                          <div style={{ display: 'flex', borderRadius: 4, overflow: 'hidden', alignSelf: 'flex-start' }}>
                            {(['day', 'hour'] as const).map(rt => (
                              <button key={rt} type="button" onClick={() => patchSeed(seed.id, { rateType: rt })} style={{ padding: '7px 12px', fontSize: 10, fontFamily: 'Inter', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', background: seed.rateType === rt ? 'var(--c-fg)' : 'var(--c-wash2)', color: seed.rateType === rt ? 'var(--c-bg)' : 'var(--c-fg-2)' }}>{rt === 'day' ? 'Day' : 'Hr'}</button>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* BLANKET RATE / DAY — optional. Every day of the range
                          becomes a bundle over the picked rooms (lib/woBundles);
                          OT is the typed whole-day figure. Blank = plain rows. */}
                      {(() => {
                        const amt = stripCurrency(seed.blanket) ?? 0
                        const racks = seed.rooms.map(k => stripCurrency(seed.rateByRoom[k] || '') ?? 0)
                        const rackTotal = racks.reduce((a, b) => a + b, 0)
                        const off = amt > 0 && rackTotal > 0 ? parseFloat(((1 - amt / rackTotal) * 100).toFixed(2)) : null
                        let days = 0
                        try { days = seed.start ? dateRange(seed.start, seed.end || seed.start).length : 0 } catch { days = 0 }
                        return (
                          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap', borderTop: '1px solid var(--c-wash2)', paddingTop: 10 }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                              <span style={metaLabel}>Blanket rate / day</span>
                              <input value={seed.blanket} onChange={e => patchSeed(seed.id, { blanket: e.target.value })} onBlur={e => patchSeed(seed.id, { blanket: e.target.value ? formatCurrency(e.target.value) : '' })} placeholder="none — rooms at their own rates" className="c-input c-inset2" style={{ width: 200, fontFamily: "'DM Mono', ui-monospace, monospace" }} />
                            </div>
                            {amt > 0 && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                <span style={metaLabel}>OT (whole day)</span>
                                <input value={seed.blanketOt} onChange={e => patchSeed(seed.id, { blanketOt: e.target.value })} onBlur={e => patchSeed(seed.id, { blanketOt: e.target.value ? formatCurrency(e.target.value) : '' })} placeholder="$0" className="c-input c-inset2" style={{ width: 90, fontFamily: "'DM Mono', ui-monospace, monospace" }} />
                              </div>
                            )}
                            {amt > 0 && (
                              <span style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-2)', paddingBottom: 8 }}>
                                {seed.rooms.length} room{seed.rooms.length === 1 ? '' : 's'}
                                {rackTotal > 0 ? ` · rack $${rackTotal.toLocaleString('en-US')}` : ''}
                                {off != null ? ` · ${off >= 0 ? `${off}% off rack` : `${Math.abs(off)}% over rack`}` : ''}
                                {days > 1 ? ` · ${days} days = $${(amt * days).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ''}
                              </span>
                            )}
                          </div>
                        )
                      })()}

                      {/* Staff — off by default; toggle on to add an engineer (1ST) or assistant (2ND) + rate */}
                      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                          <span style={metaLabel}>Eng / Asst</span>
                          <button type="button" onClick={() => patchSeed(seed.id, { engOn: !seed.engOn })} style={{ padding: '4px 18px', borderRadius: 4, fontSize: 10, fontFamily: 'Inter', fontWeight: 700, cursor: 'pointer', background: seed.engOn ? 'var(--c-wash2)' : 'transparent', color: seed.engOn ? 'var(--c-fg)' : 'var(--c-fg-2)' }}>
                            {seed.engOn ? 'Yes' : 'No'}
                          </button>
                        </div>
                        {seed.engOn && (
                          <>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                              <span style={metaLabel}>Role</span>
                              <div style={{ display: 'flex', borderRadius: 4, overflow: 'hidden' }}>
                                {(['engineer', 'assistant'] as const).map(role => (
                                  <button key={role} type="button" onClick={() => patchSeed(seed.id, { engRole: role })} style={{ padding: '4px 10px', fontSize: 10, fontFamily: 'Inter', fontWeight: 700, cursor: 'pointer', background: seed.engRole === role ? 'var(--c-fg)' : 'var(--c-wash2)', color: seed.engRole === role ? 'var(--c-bg)' : 'var(--c-fg-2)' }}>
                                    {role === 'engineer' ? '1ST' : '2ND'}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: '0 1 220px' }}>
                              <span style={metaLabel}>{seed.engRole === 'assistant' ? 'Assistant name' : 'Engineer name'}</span>
                              <input list="wo-eng-roster" value={seed.engName} onChange={e => patchSeed(seed.id, { engName: e.target.value })} className="c-input c-inset2" />
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, width: 80 }}>
                              <span style={metaLabel}>Rate</span>
                              <input value={seed.engRate} onChange={e => patchSeed(seed.id, { engRate: e.target.value })} className="c-input c-inset2" />
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  ))}

                  <div>
                    <button
                      type="button"
                      onClick={() => setSeedGroups(prev => [...prev, newSeedGroup(prev[prev.length - 1])])}
                      style={{ padding: '6px 14px', borderRadius: 6, fontSize: 10.5, fontFamily: 'Inter', fontWeight: 700, cursor: 'pointer', background: 'var(--c-wash2)', color: 'var(--c-fg)' }}
                    >+ Add another group</button>
                  </div>

                  {seedMsg && (
                    <div role="alert" style={{ fontSize: 10.5, fontFamily: 'Inter', color: 'var(--c-st-hot)' }}>{seedMsg}</div>
                  )}

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <span style={{ fontSize: 10, color: 'var(--c-fg-3)', fontFamily: 'Inter' }}>Appends one row per day; dates already in the table are skipped.</span>
                    {(() => {
                      const readyGroups = seedGroups.filter(g => g.start && g.rooms.length > 0)
                      const ready = readyGroups.length
                      const can = ready > 0 && !seedBusy
                      // SAY WHAT IT WILL MAKE before it is pressed: rows, and
                      // blanket days when a price is typed.
                      let rows = 0, days = 0, blanketDays = 0
                      for (const g of readyGroups) {
                        let n = 0
                        try { n = dateRange(g.start, g.end || g.start).length } catch { n = 0 }
                        days += n; rows += n * g.rooms.length
                        if ((stripCurrency(g.blanket) ?? 0) > 0) blanketDays += n
                      }
                      const label = seedBusy ? 'Adding…'
                        : ready === 0 ? 'Add rows'
                        : `Add · ${days} day${days === 1 ? '' : 's'} · ${rows} row${rows === 1 ? '' : 's'}${blanketDays > 0 ? ` · ${blanketDays} blanket day${blanketDays === 1 ? '' : 's'}` : ''}`
                      return (
                        <button type="button" disabled={!can} onClick={handleSeed} style={{ padding: '7px 16px', borderRadius: 6, fontSize: 11, fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, whiteSpace: 'nowrap', cursor: can ? 'pointer' : 'default', background: ready > 0 ? 'var(--c-fg)' : 'var(--c-wash)', color: ready > 0 ? 'var(--c-bg)' : 'var(--c-fg-3)' }}>
                          {label}
                        </button>
                      )
                    })()}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STUDIO TIME TABLE — unified per-row Day/Hr toggle */}
          <div style={isMobile ? { order: ORD.studioTime, ...mCard } : { order: ORD.studioTime, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            {/* VIEW TOGGLE (Eli, 2026-08-15 — Finder-style, mock
                docs/design-refs/runner-wo-views.html): list = the §16 day
                blocks, cards = one day one card. Sits beside the section
                header; batch edit (admin's bulk mode) keeps its slot in the
                header itself. */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <SectionHeader
                  carved
                  title={wide && dayCount > 0 ? `Studio Time · ${dayCount} day${dayCount === 1 ? '' : 's'}` : 'Studio Time'}
                  action={!readOnly && !runner && stView !== 'cards' && stRows.some(r => r.date && (r.studio || '').trim())
                    ? { label: batchOpen ? 'Close batch edit' : 'Batch edit', onClick: () => setBatchOpen(v => !v) }
                    : undefined}
                />
              </div>
              {/* Monthly split control — admin only, needs dated studio rows.
                  Small popover: monthly total + the deal's OT rate, applied
                  together (monthlies include 12h/day; beyond = OT). */}
              {!readOnly && !runner && stRows.some(r => r.date && (r.studio || '').trim()) && (
                <div style={{ position: 'relative', flexShrink: 0, marginBottom: 12 }}>
                  <button type="button" onClick={() => monthlyOpen ? closeMonthly() : openMonthly()} title="Monthly lockout: split a flat monthly amount across the month's day rows to the cent" style={{ fontSize: 10, fontFamily: 'Inter', color: monthlyOpen ? 'var(--c-fg)' : 'var(--c-fg-2)', background: 'none', cursor: 'pointer', padding: 0 }}>Monthly</button>
                  {monthlyOpen && (
                    <div className="c-sheet" style={{ position: 'absolute', top: 'calc(100% + 10px)', right: 0, zIndex: 40, width: 300, padding: 20, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 14, background: 'var(--c-bg)', borderRadius: 16 }}>
                      <div className="c-arch" style={{ fontSize: 14 }}>Monthly lockout</div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                        <div>
                          <div style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-2)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 5 }}>Start date</div>
                          <input type="date" value={monthlyStart} onChange={e => setMonthlyStart(e.target.value)} className="c-input c-inset2" style={{ width: '100%', boxSizing: 'border-box' }} />
                        </div>
                        <div>
                          <div style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-2)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 5 }}>End date</div>
                          <input type="date" value={monthlyEnd} onChange={e => setMonthlyEnd(e.target.value)} className="c-input c-inset2" style={{ width: '100%', boxSizing: 'border-box' }} />
                        </div>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                        <div>
                          <div style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-2)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 5 }}>Monthly total</div>
                          <input
                            autoFocus
                            value={monthlyAmt}
                            onChange={e => setMonthlyAmt(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') applyMonthlySplit(); if (e.key === 'Escape') closeMonthly() }}
                            placeholder="19,500"
                            className="c-input c-inset2"
                            style={{ width: '100%', boxSizing: 'border-box' }}
                          />
                        </div>
                        <div>
                          <div style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-2)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 5 }}>OT rate / hr</div>
                          <input
                            value={monthlyOt}
                            onChange={e => setMonthlyOt(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') applyMonthlySplit(); if (e.key === 'Escape') closeMonthly() }}
                            placeholder="per deal"
                            className="c-input c-inset2"
                            style={{ width: '100%', boxSizing: 'border-box' }}
                          />
                        </div>
                      </div>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 }}>
                          <span style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-2)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Daily times</span>
                          {/* 24hr lockout: no clocks on the rows, no OT ever. */}
                          <button
                            type="button"
                            onClick={() => setMonthlyNA(v => !v)}
                            title="24-hour lockout — no daily times, no OT"
                            className={monthlyNA ? 'c-pill c-fill-dead' : ''}
                            style={{ fontSize: 10, fontFamily: 'Inter', color: monthlyNA ? undefined : 'var(--c-fg-3)', background: monthlyNA ? undefined : 'none', cursor: 'pointer', padding: monthlyNA ? '3px 10px' : 0, letterSpacing: '0.04em' }}
                          >N/A</button>
                        </div>
                        {monthlyNA ? (
                          <div style={{ fontSize: 11, fontFamily: 'Inter', color: 'var(--c-fg-3)' }}>24-hour lockout — no daily times, no OT.</div>
                        ) : (
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                            <TimeInput value={monthlyFrom} onChange={setMonthlyFrom} placeholder="from" className="c-input c-inset2" style={{ width: '100%', boxSizing: 'border-box' }} />
                            <TimeInput value={monthlyTo} onChange={setMonthlyTo} placeholder="to" className="c-input c-inset2" style={{ width: '100%', boxSizing: 'border-box' }} />
                          </div>
                        )}
                      </div>
                      {/* STAFF — the monthly's own question (2026-09-03). A
                          lockout is rent, and rent normally has nobody on it,
                          so No staff leads and the created days carry no empty
                          staff lines. Mustard is the exception: Assistant here
                          gives every day its 2ND slot for the runner to fill.
                          Per-day changes stay on the day card (× / + Add). */}
                      <div>
                        <div style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-2)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 5 }}>Staff</div>
                        <div className="c-seg c-seg-tiny" style={{ alignSelf: 'flex-start' }}>
                          {([[false, 'No staff'], [true, 'Assistant']] as const).map(([val, lbl]) => (
                            <button
                              key={lbl}
                              type="button"
                              onClick={() => setMonthlyStaff(val)}
                              className={monthlyStaff === val ? 'c-on' : ''}
                              style={{ cursor: 'pointer' }}
                            >{lbl}</button>
                          ))}
                        </div>
                        <div style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-3)', marginTop: 5 }}>
                          {monthlyStaff
                            ? 'Every day gets a 2ND line for the runner to fill in.'
                            : 'No staff lines on these days. Add one on a day card if a day needs it.'}
                        </div>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14, alignItems: 'center', marginTop: 2 }}>
                        <button type="button" onClick={closeMonthly} style={{ fontSize: 11, fontFamily: 'Inter', color: 'var(--c-fg-3)', background: 'none', cursor: 'pointer', padding: 0 }}>Cancel</button>
                        <button type="button" onClick={applyMonthlySplit} className="c-soft c-control c-raised" style={{ cursor: 'pointer', fontSize: 12, padding: '8px 18px' }}>Apply</button>
                      </div>
                    </div>
                  )}
                </div>
              )}
              <div className="c-seg c-seg-tiny" style={{ flexShrink: 0, marginBottom: 12 }}>
                {(['list', 'cards'] as const).map(v => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => { setStView(v); setDaySheetDate(null) }}
                    className={stView === v ? 'c-on' : ''}
                    title={v === 'list' ? 'List view' : 'Card view'}
                    style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px' }}
                  >
                    {v === 'list' ? (
                      <svg width="12" height="10" viewBox="0 0 14 12" fill="none"><rect y="0" width="14" height="2" rx="1" fill="currentColor"/><rect y="5" width="14" height="2" rx="1" fill="currentColor"/><rect y="10" width="14" height="2" rx="1" fill="currentColor"/></svg>
                    ) : (
                      <svg width="12" height="10" viewBox="0 0 14 12" fill="none"><rect width="14" height="5" rx="1.5" fill="currentColor"/><rect y="7" width="14" height="5" rx="1.5" fill="currentColor"/></svg>
                    )}
                    {/* The mock labels the toggle. Two bare icons make you learn
                        which is which; on a phone the icon alone is the right
                        call for the room it saves, so the words are desktop-only. */}
                    {wide && <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase' }}>{v}</span>}
                  </button>
                ))}
              </div>
            </div>
            <datalist id="wo-eng-roster">
              {engRoster.map(n => <option key={n} value={n} />)}
            </datalist>

            {/* ── BATCH EDIT ──────────────────────────────────────────────────
                Change many days at once: choose the scope, tick only the fields
                you mean, apply once. Nothing is written until the WO is saved, so
                Cancel reverts the whole thing.
                Replaced per-cell fill-down arrows — bulk editing reads better as a
                deliberate mode than as 120 tiny buttons scattered through a table. */}
            {batchOpen && !readOnly && stView !== 'cards' && (() => {
              const targets = batchTargets()
              const skipped = batchLockedSkipped()
              const nDays = new Set(targets.map(r => r.date)).size
              const anyField = Object.values(batchOn).some(Boolean)
              const lbl: React.CSSProperties = { fontSize: 10, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.11em', textTransform: 'uppercase', color: 'var(--c-fg-3)' }
              // Was a hand-written duplicate of the well recipe. Deleted per F-22:
              // one implementation, in CSS. `c-input c-inset2` IS that recipe.
              const bInpCls = 'c-input c-inset2'
              const rowS: React.CSSProperties = { display: 'grid', gridTemplateColumns: '128px 1fr', gap: 10, alignItems: 'center' }
              // §8: a segmented control is ONE housing. These were pairs of
              // individually-raised pills sitting inside the already-raised batch
              // panel — bubbles in bubbles. The housing is what says "these two
              // are the choices for one field".
              const scopeBtn = (_on: boolean): React.CSSProperties => ({ cursor: 'pointer' })
              const scopeCls = (on: boolean) => (on ? 'c-on' : '')
              // One checkbox + label per field; unticked fields are never written,
              // so a blank input can't wipe a column by accident.
              const check = (k: BatchField, text: string) => (
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', ...lbl, color: batchOn[k] ? 'var(--c-fg)' : 'var(--c-fg-3)' }}>
                  <input type="checkbox" checked={batchOn[k]} onChange={e => setBatchOn(p => ({ ...p, [k]: e.target.checked }))} style={{ cursor: 'pointer', accentColor: 'var(--c-fg)', width: 13, height: 13 }} />
                  {text}
                </label>
              )
              return (
                <div style={{ background: 'var(--c-wash2)', borderRadius: 6, padding: 12, marginBottom: 8, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {/* Scope */}
                  <div style={rowS}>
                    <span style={lbl}>Apply to</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <div className="c-seg c-seg-tiny">
                        <button type="button" onClick={() => setBatchScope('all')} className={scopeCls(batchScope === 'all')} style={scopeBtn(batchScope === 'all')}>All days</button>
                        <button type="button" onClick={() => setBatchScope('range')} className={scopeCls(batchScope === 'range')} style={scopeBtn(batchScope === 'range')}>Date range</button>
                      </div>
                      {batchScope === 'range' && (
                        <>
                          <input type="date" value={batchFrom} onChange={e => setBatchFrom(e.target.value)} className={bInpCls} style={{ width: 140 }} />
                          <span style={{ color: 'var(--c-fg-3)', fontSize: 11 }}>–</span>
                          <input type="date" value={batchTo} onChange={e => setBatchTo(e.target.value)} className={bInpCls} style={{ width: 140 }} />
                        </>
                      )}
                    </div>
                  </div>

                  <div style={{ height: 1, background: 'var(--c-wash2)' }} />

                  {/* Room */}
                  <div style={rowS}>
                    {check('room', 'Room')}
                    <select
                      value={`${batchVals.location || booking.location || ''}|${batchVals.studio}`}
                      disabled={!batchOn.room}
                      onChange={e => { const [loc, room] = e.target.value.split('|'); setBatchVals(v => ({ ...v, location: loc, studio: room })) }}
                      className={bInpCls} style={{ opacity: batchOn.room ? 1 : 0.45 }}
                    >
                      <option value={`${booking.location || ''}|`}>— select room —</option>
                      {STUDIO_LOCATIONS.map(l => l.rooms.map(room => {
                        const letter = toStudioLetter(room)
                        return <option key={`${l.name}|${letter}`} value={`${l.name}|${letter}`}>{STUDIO_SHORT[l.name] ?? l.name} {letter}</option>
                      }))}
                    </select>
                  </div>

                  {/* Times */}
                  <div style={rowS}>
                    {check('from', 'Start time')}
                    <div style={{ maxWidth: 160, opacity: batchOn.from ? 1 : 0.45 }}>
                      <TimeInput value={batchVals.from_time} onChange={v => setBatchVals(s2 => ({ ...s2, from_time: v }))} className={bInpCls} disabled={!batchOn.from} />
                    </div>
                  </div>
                  <div style={rowS}>
                    {check('to', 'End time')}
                    <div style={{ maxWidth: 160, opacity: batchOn.to ? 1 : 0.45 }}>
                      <TimeInput value={batchVals.to_time} onChange={v => setBatchVals(s2 => ({ ...s2, to_time: v }))} className={bInpCls} disabled={!batchOn.to} />
                    </div>
                  </div>

                  {/* Rate + type */}
                  <div style={rowS}>
                    {check('rate', 'Rate')}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, opacity: batchOn.rate ? 1 : 0.45 }}>
                      <div className="c-seg c-seg-tiny">
                        <button type="button" disabled={!batchOn.rate} onClick={() => setBatchVals(v => ({ ...v, rateType: 'hour' }))} className={scopeCls(batchVals.rateType === 'hour')} style={scopeBtn(batchVals.rateType === 'hour')}>/ hr</button>
                        <button type="button" disabled={!batchOn.rate} onClick={() => setBatchVals(v => ({ ...v, rateType: 'day' }))} className={scopeCls(batchVals.rateType === 'day')} style={scopeBtn(batchVals.rateType === 'day')}>/ day</button>
                      </div>
                      <input value={batchVals.rate} disabled={!batchOn.rate} onChange={e => setBatchVals(v => ({ ...v, rate: e.target.value }))} placeholder={batchVals.rateType === 'day' ? '$0/day' : '$0/hr'} className={bInpCls} style={{ maxWidth: 130 }} />
                    </div>
                  </div>

                  {/* OT */}
                  <div style={rowS}>
                    {/* Batch OT still exists for DAY rows — an hourly row
                        ignores it (updateStRow zeroes OT on hourly), so this
                        cannot reintroduce the WO-1121 double-bill. */}
                    {check('ot_hours', 'OT hours (day rows)')}
                    <input value={batchVals.ot_hours} disabled={!batchOn.ot_hours} onChange={e => setBatchVals(v => ({ ...v, ot_hours: e.target.value }))} placeholder="0" className={bInpCls} style={{ maxWidth: 130, opacity: batchOn.ot_hours ? 1 : 0.45 }} />
                  </div>
                  <div style={rowS}>
                    {check('ot_rate', 'OT rate')}
                    <input value={batchVals.ot_rate} disabled={!batchOn.ot_rate} onChange={e => setBatchVals(v => ({ ...v, ot_rate: e.target.value }))} placeholder="$0" className={bInpCls} style={{ maxWidth: 130, opacity: batchOn.ot_rate ? 1 : 0.45 }} />
                  </div>

                  {/* Staff */}
                  <div style={rowS}>
                    {check('staff', 'Staff')}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, opacity: batchOn.staff ? 1 : 0.45 }}>
                      <div className="c-seg c-seg-tiny">
                        <button type="button" disabled={!batchOn.staff} onClick={() => setBatchVals(v => ({ ...v, staffRole: 'engineer' }))} className={scopeCls(batchVals.staffRole === 'engineer')} style={scopeBtn(batchVals.staffRole === 'engineer')}>1ST</button>
                        <button type="button" disabled={!batchOn.staff} onClick={() => setBatchVals(v => ({ ...v, staffRole: 'assistant' }))} className={scopeCls(batchVals.staffRole === 'assistant')} style={scopeBtn(batchVals.staffRole === 'assistant')}>2ND</button>
                      </div>
                      <input list="wo-eng-roster" value={batchVals.staffName} disabled={!batchOn.staff} onChange={e => setBatchVals(v => ({ ...v, staffName: e.target.value }))} placeholder="Name (blank = unassign)" className={bInpCls} style={{ maxWidth: 220 }} />
                    </div>
                  </div>

                  {/* Session notes */}
                  <div style={rowS}>
                    {check('notes', 'Session info')}
                    <textarea value={batchVals.session_info} disabled={!batchOn.notes} onChange={e => setBatchVals(v => ({ ...v, session_info: e.target.value.replace(/[\r\n]+/g, ' ') }))} rows={2} placeholder="Applies the same note to every day in scope" className="c-area" style={{ minHeight: 64, opacity: batchOn.notes ? 1 : 0.45 }} />
                  </div>

                  <div style={{ height: 1, background: 'var(--c-wash2)' }} />

                  {/* Footer: what will happen, stated plainly before you commit. */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 11, fontFamily: 'Inter', color: 'var(--c-fg-2)' }}>
                      {nDays === 0
                        ? 'No days in range.'
                        : `Will change ${nDays} day${nDays === 1 ? '' : 's'}${skipped > 0 ? ` · skipping ${skipped} approved` : ''}.`}
                      {!anyField && nDays > 0 && <span style={{ color: 'var(--c-fg-3)' }}> Tick a field to enable.</span>}
                    </span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" onClick={() => setBatchOpen(false)} style={{ padding: '6px 14px', borderRadius: 5, background: 'transparent', color: 'var(--c-fg-2)', fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, fontSize: 11, cursor: 'pointer' }}>Cancel</button>
                      <button
                        type="button"
                        onClick={applyBatch}
                        disabled={!anyField || nDays === 0}
                        style={{ padding: '6px 16px', borderRadius: 5, background: 'var(--c-fg)', color: 'var(--c-bg)', fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, fontSize: 11, cursor: (!anyField || nDays === 0) ? 'default' : 'pointer', opacity: (!anyField || nDays === 0) ? 0.45 : 1 }}
                      >
                        Apply to {nDays} day{nDays === 1 ? '' : 's'}
                      </button>
                    </div>
                  </div>
                </div>
              )
            })()}
            {/* LIST gets the horizontal-scroll container (880px grid on a
                phone); CARDS deliberately does NOT — cards are plain full-width
                blocks, and rendering them inside an overflow-x container is
                what clipped their right corners square (Eli's screenshot,
                2026-08-16). The shared footer sits below both. */}
            {stView !== 'cards' ? (
            /* The relative wrapper is OUTSIDE the horizontal scroller on
               purpose: the fade and the "↓ N more" pill must stay put over the
               bin, not slide away when a wide table is scrolled sideways. */
            <div style={{ position: 'relative' }}>
            <div style={{ overflowX: 'auto', overflowY: 'hidden', WebkitOverflowScrolling: 'touch' }}>
              {/* Header: Studio | Date | Session Info | From | To | Hrs | Type | Rate | OT Hrs | OT Rate | OT Chg | Total | Lock | Del */}
              {/* ST_MINW: the 14 columns add up to 848px at their minimums. The
                  header and the row scroller both carry it so that when the
                  numbers column is narrower than that, ONE horizontal scrollbar
                  — the outer container's — moves the header and the rows
                  together. Without it the inner scroller (overflow-y: auto
                  computes overflow-x to auto) grows a second scrollbar and the
                  header stops lining up with the cells under it. */}
              <div style={{ display: 'grid', gridTemplateColumns: '58px 58px minmax(150px, 1fr) 66px 66px 38px 48px 68px 44px 62px 60px 74px 34px 22px', paddingBottom: 5, minWidth: isMobile ? 880 : (wide ? ST_MINW : undefined) }}>
                {/* `right` marks the money columns — header and value share an
                    alignment, or the column reads as two ragged edges. */}
                {([['Studio'], ['Date'], ['Session Info'], ['From'], ['To'], ['Hrs'], ['Type'],
                   ['Rate'], ['OT Hrs'], ['OT Rate'], ['OT Chg', 'right'], ['Total', 'right'], [''], ['']] as [string, string?][])
                  .map(([h, align], i) => <div key={i} style={align === 'right' ? thR : thS}>{h}</div>)}
              </div>
              {/* BIN 1 — the days. Scrolls ALONE (mock ruling): it is capped so
                  the rentals bin and the money below it stay on screen, and it
                  gets its own <ScrollHints> so a day below the fold announces
                  itself instead of hiding. Shorter cap on admin desktop because
                  the column has three more things under it that must stay
                  pinned; mobile keeps its original 420. */}
              <div ref={stBinRef} data-st-scroll="" style={{ maxHeight: wide ? ST_BIN_H : 420, overflowY: 'auto', minWidth: isMobile ? 880 : (wide ? ST_MINW : undefined) }}>
                {stRows.map((r, rowIdx) => {
                  // ── DAY BLOCK (RULING 2026-08-13, spec §16) ──────────────
                  // A day and every staff line under it sit in ONE wash block,
                  // with a gap between days. The zebra stripe is retired here:
                  // it banded by DAY, but the question you ask at a row is "who
                  // was on this?" — and the staff line answered it from a band
                  // that said nothing about belonging. A studio line and its
                  // staff lines are one fact and now look like one.
                  //
                  // Grouped by DATE, not by row, so a standalone staff row
                  // (studio '') joins the day it belongs to rather than
                  // floating as its own block. Undated rows group together at
                  // whatever position they hold.
                  //
                  // Done as corner radii on the existing per-row wrapper rather
                  // than by restructuring the loop into nested maps: the row
                  // body below is ~300 lines of money-bearing markup, and
                  // re-nesting it to gain the same pixels would be a large
                  // diff over a small idea.
                  const dayKey = r.date || '(none)'
                  const firstOfDay = rowIdx === 0 || (stRows[rowIdx - 1].date || '(none)') !== dayKey
                  const lastOfDay = rowIdx === stRows.length - 1 || (stRows[rowIdx + 1].date || '(none)') !== dayKey
                  const isEngOnly = r.studio === ''
                  const isDayRow = r.row_rate_type === 'day'
                  const engName = wo?.engineer || liveForm?.engineer_name || booking.engineer_name || ''
                  // The ROW's rate, full stop — see the note on woTotals above.
                  // It used to fall back to the booking's dead engineer_rate,
                  // which made this cell display a charge that billing and the
                  // invoice would never produce.
                  const engRateDisplay = r.eng_rate || ''
                  const engRateNum = parseFloat((engRateDisplay ?? '').replace(/[^0-9.]/g, '')) || 0
                  const engHrs = calcHours(r.eng_from_time || r.from_time, r.eng_to_time || r.to_time)
                  const engCharge = engHrs != null && engHrs > 0 && engRateNum > 0 ? parseFloat((engHrs * engRateNum).toFixed(2)) : null
                  const rowTotal = (r.charge ?? 0) + (r.ot_charge ?? 0)
                  const toggleStyle = (active: boolean): React.CSSProperties => ({
                    fontSize: 9, fontFamily: 'Inter', fontWeight: 700, padding: '2px 5px',
                    borderRadius: 3, cursor: 'pointer',
                    background: active ? 'var(--c-fg)' : 'var(--c-wash)',
                    color: active ? 'var(--c-bg)' : 'var(--c-fg-2)',
                  })
                  const rowHrs = r.total_hours ?? calcHours(r.from_time, r.to_time)
                  const otHrsNum = parseFloat(r.ot_hours ?? '0') || 0

                  // Missing-times highlight. A tint, not a border — Law 1. Hot is
                  // sanctioned for critical/missing-info (spec §5, ruling 2026-07-31).
                  const hasTimeError = timeErrorRows.has(r.id)
                  return (
                    <div
                      key={r.id}
                      style={{
                        // The block's fill. A missing-times row overrides it
                        // with the hot tint — that has to stay louder than the
                        // grouping, or the one row you must fix disappears into
                        // its day.
                        background: hasTimeError
                          ? 'color-mix(in srgb, var(--c-st-hot) 12%, transparent)'
                          : 'var(--c-wash)',
                        borderTopLeftRadius: firstOfDay ? 12 : 0,
                        borderTopRightRadius: firstOfDay ? 12 : 0,
                        borderBottomLeftRadius: lastOfDay ? 12 : 0,
                        borderBottomRightRadius: lastOfDay ? 12 : 0,
                        marginBottom: lastOfDay ? 7 : 0,
                        overflow: 'hidden',
                      }}
                    >
                      {/* ── THE DAY HEADER OWNS THE PRICE (Option B, ruled
                          2026-09-03; docs/design-refs/wo-blanket-rate-options
                          .html; lib/woBundles). A slim strip on the first row
                          of a multi-room day: WHOLE BUILDING toggle, the rate
                          per day, and the readout (rooms · % off rack · shares
                          balance). Every room row under it becomes a member and
                          its Total becomes its allocated share. A one-room day
                          has nothing to bundle and shows nothing. Runner sees
                          the price read-only — the office set it. */}
                      {firstOfDay && r.date && (() => {
                        const b = bundles.find(x => x.date === r.date)
                        // Any dated day, one room or five (Eli, 2026-09-14 on
                        // WO-1076: the second room was not on the WO yet, and a
                        // switch gated on two rooms was invisible). Rates and
                        // bookings "change on a dime" — the control is always
                        // there on the admin side.
                        if (!b && (runner || readOnly)) return null
                        const ro = b ? bundleReadout(b, stRows) : null
                        const balanced = ro ? Math.abs(ro.shareSum - ro.amount) < 0.005 && Math.abs(ro.otShareSum - ro.otAmount) < 0.005 : false
                        return (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '6px 12px 4px', borderBottom: b ? '1px solid var(--c-wash2)' : 'none' }}>
                            {(runner || readOnly) ? (
                              <span style={{ fontSize: 9, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--c-fg)' }}>Blanket rate</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setDayBundle(r.date, !b)}
                                title={b ? 'Back to each room at its own rate' : 'One price for every room on this day'}
                                style={{ ...toggleStyle(!!b), letterSpacing: '0.06em', textTransform: 'uppercase', fontSize: 8.5 }}
                              >Blanket rate</button>
                            )}
                            {b && ro && (
                              <>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-2)' }}>
                                  Rate / day
                                  {(runner || readOnly)
                                    ? <span className="c-tnum" style={{ color: 'var(--c-fg)', fontWeight: 700 }}>{b.amount || '—'}</span>
                                    : <input
                                        value={b.amount}
                                        onChange={e => setBundleAmount(b.id, e.target.value)}
                                        onBlur={e => setBundleAmount(b.id, e.target.value ? formatCurrency(e.target.value) : '')}
                                        placeholder="$0/day"
                                        className="c-tin c-tin-mono c-tin-show"
                                        style={{ width: 84, fontWeight: 700 }}
                                      />}
                                </span>
                                {/* OT BY THE HOUR (Eli, 2026-11-05) — covered
                                    hours + OT rate; hours from the booked times.
                                    No rack, no % off rack, no per-room shares on
                                    screen — the split is for Financials only. */}
                                <BlanketOt b={b} rows={stRows.filter(x => x.date === b.date && (x.studio || '').trim())}
                                  editable={!runner && !readOnly} onField={p => setBundleField(b.id, p)} onOt={v => setBundleOt(b.id, v)} />
                                {!runner && !readOnly && ro.amount > 0 && new Set(stRows.filter(x => x.date && (x.studio || '').trim()).map(x => x.date)).size > 1 && (
                                  <button type="button" onClick={() => applyBundleToAllDays(b)} title="Put this rate, covered hours and OT rate on every day of the session" style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-2)', background: 'none', cursor: 'pointer', padding: 0, textDecoration: 'underline' }}>→ all days</button>
                                )}
                                {ro.amount === 0 && !runner && (
                                  <span style={{ marginLeft: 'auto', fontSize: 10, fontFamily: 'Inter', color: 'var(--c-st-warm)', fontWeight: 700 }}>type the day's price</span>
                                )}
                              </>
                            )}
                          </div>
                        )
                      })()}
                      {/* Runner mode: a day admin locked is the office's — the
                          whole row goes inert (the lock/delete cells' own
                          pointerEvents:auto is neutralised by the runner
                          branches below, so nothing inside re-enables). */}
                      {!isEngOnly && <div style={{ display: 'grid', gridTemplateColumns: '58px 58px minmax(150px, 1fr) 66px 66px 38px 48px 68px 44px 62px 60px 74px 34px 22px', background: r.admin_locked ? 'var(--c-wash2)' : undefined, ...(runner && r.admin_locked ? { pointerEvents: 'none' as const, opacity: 0.62 } : {}) }}>
                        {/* Studio */}
                        <div style={cellS}>
                          <select
                            value={`${r.location || booking.location || ''}|${toStudioLetter(r.studio)}`}
                            onChange={e => {
                              const [loc, room] = e.target.value.split('|')
                              updateStRow(r.id, { location: loc === (booking.location || '') ? '' : loc, studio: room, ...rateFillFor(r, loc, room) })
                            }}
                            className="c-tin" style={{ padding: '2px 2px', fontSize: 10 }}
                          >
                            {!STUDIO_LOCATIONS.some(l => l.name === (r.location || booking.location)) && (
                              /* NEVER A BARE ROOM LETTER (ruling 2026-08-13,
                                 restated in the WO-reorg mock): every venue has
                                 a Studio A, so the fallback option names the
                                 venue too — PRS B / ARS A / ERS B / TRS North —
                                 via lib/studios' roomCode, the same map the PDF
                                 prints from. */
                              <option value={`${r.location || booking.location || ''}|${toStudioLetter(r.studio)}`}>{roomCode(toStudioLetter(r.studio), r.location || booking.location) || toStudioLetter(r.studio) || '—'}</option>
                            )}
                            {STUDIO_LOCATIONS.map(l => l.rooms.map(room => {
                              const letter = toStudioLetter(room)
                              return <option key={`${l.name}|${letter}`} value={`${l.name}|${letter}`}>{STUDIO_SHORT[l.name] ?? l.name} {letter}</option>
                            }))}
                          </select>
                        </div>
                        {/* Date — transparent overlay opens native picker, auto-sorts on pick.
                            showPicker() so ANY click in the cell opens it (the invisible
                            input alone only reacts on the browser's calendar-icon zone). */}
                        <div
                          key={r.id + '-date'}
                          style={{ ...cellS, color: 'var(--c-fg-2)', fontSize: 10, position: 'relative', cursor: 'pointer' }}
                          onClick={e => { try { ((e.currentTarget as HTMLElement).querySelector('input[type="date"]') as any)?.showPicker?.() } catch {} }}
                        >
                          <span style={{ pointerEvents: 'none' }}>{shortDate(r.date)}</span>
                          {/* Submit-state dot: warm = submitted, booked = approved (§5). */}
                          {(r.status === 'submitted' || r.status === 'approved') && (
                            <span title={`${r.status === 'approved' ? 'Approved' : 'Submitted'}${r.submitted_by_name ? ` · ${r.submitted_by_name}` : ''}${r.submitted_at ? ` · ${new Date(r.submitted_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' })}` : ''}`} style={{ position: 'absolute', top: 3, right: 2, width: 5, height: 5, borderRadius: 99, background: r.status === 'approved' ? 'var(--c-st-booked)' : 'var(--c-st-warm)' }} />
                          )}
                          {/* Moving a row's DATE is a schedule act — office only. */}
                          {!runner && <input
                            type="date"
                            value={r.date || ''}
                            onChange={e => {
                              const newDate = e.target.value
                              setStRows(prev => prev
                                .map(row => row.id === r.id ? { ...row, date: newDate } : row)
                                .sort((a, b) => (a.date || 'zzzz').localeCompare(b.date || 'zzzz'))
                                .map((row, i) => ({ ...row, sort_order: i }))
                              )
                            }}
                            style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer', width: '100%', height: '100%' }}
                          />}
                        </div>
                        {/* Session Info — click to edit via popover */}
                        <div
                          data-si-cell=""
                          style={{ ...cellS, cursor: 'pointer', overflow: 'hidden' }}
                          onClick={e => {
                            e.stopPropagation()
                            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
                            setSiPopoverRowId(r.id)
                            setSiPopoverText(r.session_info || '')
                            setSiPopoverPos({ top: rect.bottom + 4, left: rect.left })
                          }}
                        >
                          <span data-si-input="" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', width: '100%', color: r.session_info ? 'var(--c-fg)' : 'var(--c-fg-3)', fontSize: 11 }}>
                            {r.session_info || '—'}
                          </span>
                          {r.session_info && <span data-si-print="" style={{ display: 'none' }}>{r.session_info}</span>}
                        </div>
                        {siPopoverRowId === r.id && siPopoverPos && (
                          <>
                            <div style={{ position: 'fixed', inset: 0, zIndex: 199 }} onClick={() => setSiPopoverRowId(null)} />
                            {/* OPAQUE (2026-09-03). --c-wash is a translucent
                                tint meant to sit ON a surface; as a floating
                                panel's own background it let the table read
                                straight through the notes. Surface + shadow. */}
                            <div style={{ position: 'fixed', top: siPopoverPos.top, left: siPopoverPos.left, width: 280, zIndex: 200, background: 'var(--c-srf, var(--c-bg))', boxShadow: 'var(--c-softsh)', borderRadius: 8, padding: 12 }} onClick={e => e.stopPropagation()}>
                              {/* Session info is ONE LINE of data (it prints in a
                                  one-line PDF cell) — the textarea is only for
                                  comfortable soft-wrap editing, so line breaks are
                                  stripped as they're typed or pasted. */}
                              <textarea
                                value={siPopoverText}
                                onChange={e => setSiPopoverText(e.target.value.replace(/[\r\n]+/g, ' '))}
                                autoFocus
                                rows={4}
                                style={{ width: '100%', background: 'transparent', outline: 'none', resize: 'vertical', color: 'var(--c-fg)', fontFamily: 'Inter', fontSize: 11, lineHeight: 1.5, marginBottom: 8, boxSizing: 'border-box' }}
                                placeholder="Session notes…"
                              />
                              <div style={{ display: 'flex', gap: 6 }}>
                                <button onClick={() => { updateStRow(r.id, { session_info: oneLine(siPopoverText) }); setSiPopoverRowId(null) }} style={{ flex: 1, background: 'var(--c-fg)', color: 'var(--c-bg)', borderRadius: 5, padding: '5px 0', fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, fontSize: 11, cursor: 'pointer' }}>Save</button>
                                <button onClick={() => setSiPopoverRowId(null)} style={{ flex: 1, background: 'var(--c-wash2)', color: 'var(--c-fg-2)', borderRadius: 5, padding: '5px 0', fontFamily: "'Archivo Black', sans-serif", fontSize: 11, cursor: 'pointer' }}>Close</button>
                              </div>
                            </div>
                          </>
                        )}
                        {/* From / To */}
                        <div style={cellIn}><TimeInput value={r.from_time} onChange={v => updateStRow(r.id, { from_time: v })} className="c-tin c-tin-mono" /></div>
                        <div style={cellIn}><TimeInput value={r.to_time} onChange={v => updateStRow(r.id, { to_time: v })} className="c-tin c-tin-mono" /></div>
                        {/* Total Hrs — always auto-calc */}
                        <div style={{ ...cellS, color: 'var(--c-fg-2)', fontSize: 10 }}>{rowHrs != null ? `${rowHrs}h` : '—'}</div>
                        {/* Rate Type toggle — office's call; frozen for runners */}
                        <div style={{ ...cellS, gap: 2, padding: '3px 4px' }} title={r.bundle_id ? 'Blanket-rate day — one price for the day' : undefined}>
                          <button style={{ ...toggleStyle(isDayRow), cursor: (runner || r.bundle_id) ? 'default' : 'pointer' }} disabled={runner || !!r.bundle_id} onClick={() => !runner && !r.bundle_id && !isDayRow && toggleRowRateType(r.id)}>Day</button>
                          <button style={{ ...toggleStyle(!isDayRow), cursor: (runner || r.bundle_id) ? 'default' : 'pointer', opacity: r.bundle_id ? 0.4 : 1 }} disabled={runner || !!r.bundle_id} onClick={() => !runner && !r.bundle_id && isDayRow && toggleRowRateType(r.id)}>Hr</button>
                        </div>
                        {/* Rate — LOCKED IN RUNNER MODE (Eli: "lock rates").
                            Read-only text, not a disabled input: hidden nothing,
                            promised nothing. */}
                        <div style={cellS}>
                          {runner
                            ? <span className="c-tnum" style={{ fontSize: 10, color: 'var(--c-fg-2)' }}>{(isDayRow ? r.rate_daily : r.rate) || '—'}</span>
                            : isDayRow
                            ? <input value={r.rate_daily} onChange={e => updateStRow(r.id, { rate_daily: e.target.value })} className="c-tin" placeholder="$0/day" />
                            : <input value={r.rate} onChange={e => updateStRow(r.id, { rate: e.target.value })} className="c-tin c-tin-mono" placeholder="$0/hr" />
                          }
                        </div>
                        {/* OT Hrs — DAY ROWS ONLY (WO-1121, 2026-09-10).
                            An hourly row has no overtime: it bills the clock,
                            so a long session is simply more hours. The cell used
                            to be an editable input here, which is how the
                            double-bill could be typed back in by hand even after
                            the auto-derivation was removed. A day rate buys a
                            12-hour window, so only there does "past the window"
                            mean anything — and it is derived, never typed. */}
                        <div style={cellS}>
                          {isDayRow ? (
                            <span style={{ fontSize: 10, color: 'var(--c-fg-2)' }}>{otHrsNum > 0 ? `${otHrsNum}h` : '—'}</span>
                          ) : otHrsNum > 0 || (r.ot_charge ?? 0) > 0 ? (
                            // LEGACY OT ON AN HOURLY ROW. Nothing creates these
                            // any more, and we do not clear them — this is money
                            // already invoiced. But it still counts toward the
                            // row total, so it must be VISIBLE: showing "n/a"
                            // over a live charge would hide the very thing that
                            // made WO-1121 wrong. Warm, with the explanation on
                            // hover, and no way to edit it into existence.
                            <span
                              style={{ fontSize: 10, color: 'var(--c-st-warm)', fontWeight: 700, cursor: 'help' }}
                              title={'Legacy overtime, billed under the old rule that double-counted an hourly overrun. Left as invoiced — clear it by hand only if this invoice is being corrected.'}
                            >{otHrsNum}h ⚠</span>
                          ) : (
                            <span
                              style={{ fontSize: 10, color: 'var(--c-fg-3)' }}
                              title="Hourly rows bill the clock — a long session is simply more hours. Overtime applies to day rates only, past 12 hours."
                            >n/a</span>
                          )}
                        </div>
                        {/* OT Rate — editable (auto-populated but overridable); a rate, so locked for runners */}
                        <div style={cellS}>
                          {runner
                            ? <span className="c-tnum" style={{ fontSize: 10, color: 'var(--c-fg-2)' }}>{r.ot_rate || '—'}</span>
                            : <input value={r.ot_rate ?? ''} onChange={e => updateStRow(r.id, { ot_rate: e.target.value })} className="c-tin c-tin-mono" placeholder="$0" />}
                        </div>
                        {/* OT Charge — computed read-only */}
                        <div className="c-tnum" style={{ ...cellS, justifyContent: 'flex-end', color: (r.ot_charge ?? 0) > 0 ? 'var(--c-fg)' : 'var(--c-fg-2)' }}>
                          {(r.ot_charge ?? 0) > 0 ? `$${r.ot_charge!.toFixed(2)}` : '—'}
                        </div>
                        {/* Total Charge = charge + OT charge */}
                        <div className="c-tnum" style={{ ...cellS, justifyContent: 'flex-end', gap: 4, color: rowTotal > 0 ? 'var(--c-fg)' : 'var(--c-fg-2)', fontWeight: rowTotal > 0 ? 600 : 400 }} title={r.bundle_id ? 'Allocated share of the blanket rate (pro-rata by rack). Rate column is rack.' : undefined}>
                          {r.bundle_id && <span style={{ fontSize: 8, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.06em', color: 'var(--c-fg-3)' }}>SHARE</span>}
                          {rowTotal > 0 ? `$${rowTotal.toFixed(2)}` : '—'}
                        </div>
                        {/* Lock pill — always clickable even when WO is completed.
                            Except for runners: the lock is the OFFICE's act, so
                            runner mode shows the state and can't flip it. */}
                        <div style={{ ...cellS, justifyContent: 'center', pointerEvents: runner ? 'none' : 'auto' }}>
                          <button
                            type="button"
                            disabled={runner}
                            onClick={() => !runner && handleToggleLock(r.id, r.admin_locked)}
                            style={{
                              fontSize: 8, fontFamily: 'Inter', fontWeight: 700, padding: '2px 5px',
                              borderRadius: 3, cursor: runner ? 'default' : 'pointer', whiteSpace: 'nowrap',
                              background: r.admin_locked ? 'var(--c-st-booked)' : 'var(--c-wash)',
                              color: r.admin_locked ? 'var(--c-bg)' : 'var(--c-fg-3)',
                            }}
                            title={r.admin_locked
                              ? 'Reviewed. Click to reopen this day.'
                              : rescueIdsForDay(r.date).includes(r.id)
                                ? 'The runner never submitted this day — reviewing it submits it in your name'
                                : 'Mark this day reviewed'}
                          >{r.admin_locked ? '🔒' : '✓'}</button>
                        </div>
                        {/* Delete row — confirm pops open to the LEFT of the ×, next
                            to the cursor (the × is at the far-right edge). */}
                        <div style={{ ...cellS, justifyContent: 'center', pointerEvents: runner ? 'none' : 'auto', position: 'relative' }}>
                          {!readOnly && !runner && (
                            <>
                              <button type="button" onClick={() => setConfirmDeleteRowId(confirmDeleteRowId === r.id ? null : r.id)} style={{ fontSize: 13, fontFamily: 'Inter', color: confirmDeleteRowId === r.id ? 'var(--c-st-hot)' : 'var(--c-fg-3)', background: 'none', cursor: 'pointer', padding: 0, lineHeight: 1 }}>×</button>
                              {confirmDeleteRowId === r.id && (
                                <>
                                  <div onClick={() => setConfirmDeleteRowId(null)} style={{ position: 'fixed', inset: 0, zIndex: 190 }} />
                                  <div style={{ position: 'absolute', right: '130%', top: '50%', transform: 'translateY(-50%)', zIndex: 191, display: 'flex', alignItems: 'center', gap: 8, background: 'var(--c-wash)', borderRadius: 6, padding: '5px 9px', whiteSpace: 'nowrap', boxShadow: '0 6px 20px rgba(0,0,0,0.45)' }}>
                                    <span style={{ fontSize: 10, color: 'var(--c-fg-2)', fontFamily: 'Inter' }}>Delete row?</span>
                                    <button type="button" onClick={() => deleteStRow(r.id)} style={{ fontSize: 10, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-bg)', background: 'var(--c-st-hot)', borderRadius: 4, cursor: 'pointer', padding: '3px 10px' }}>Delete</button>
                                    <button type="button" onClick={() => setConfirmDeleteRowId(null)} style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-2)', background: 'var(--c-wash2)', borderRadius: 4, cursor: 'pointer', padding: '3px 10px' }}>Cancel</button>
                                  </div>
                                </>
                              )}
                            </>
                          )}
                        </div>
                      </div>}
                      {!isEngOnly && pendingLockedEdits[r.id] && (
                        <div style={{ padding: '5px 12px', background: 'var(--c-wash)', display: 'flex', alignItems: 'center', gap: 8, fontSize: 10, fontFamily: 'Inter', color: 'var(--c-st-booked)' }}>
                          <span>Editing a locked row —</span>
                          <button
                            type="button"
                            onClick={() => { handleToggleLock(r.id, true); setPendingLockedEdits(p => { const n = { ...p }; delete n[r.id]; return n }) }}
                            style={{ padding: '2px 8px', borderRadius: 3, background: 'var(--c-wash2)', color: 'var(--c-st-booked)', fontSize: 9, fontFamily: 'Inter', fontWeight: 700, cursor: 'pointer' }}
                          >Update</button>
                          <button
                            type="button"
                            onClick={() => { const orig = pendingLockedEdits[r.id]; setStRows(prev => prev.map(row => row.id === r.id ? orig : row)); setPendingLockedEdits(p => { const n = { ...p }; delete n[r.id]; return n }) }}
                            style={{ padding: '2px 8px', borderRadius: 3, background: 'transparent', color: 'var(--c-fg-2)', fontSize: 9, fontFamily: 'Inter', cursor: 'pointer' }}
                          >Revert</button>
                        </div>
                      )}
                      {r.eng_visible !== false && (
                        <>
                          <div style={{ display: 'grid', gridTemplateColumns: '58px 58px minmax(150px, 1fr) 66px 66px 38px 48px 68px 44px 62px 60px 74px 34px 22px', ...(runner && r.admin_locked ? { pointerEvents: 'none' as const, opacity: 0.62 } : {}) }}>
                            {/* 1ST/2ND role toggle — engineer vs assistant (every session has one OR the other) */}
                            <div style={{ ...cellS, paddingTop: 2, paddingBottom: 2 }}>
                              <button
                                type="button"
                                disabled={readOnly}
                                onClick={() => updateStRow(r.id, { eng_role: r.eng_role === 'assistant' ? 'engineer' : 'assistant' })}
                                title={r.eng_role === 'assistant' ? 'Assistant (2nd) — click to switch to Engineer' : 'Engineer (1st) — click to switch to Assistant'}
                                style={{ fontSize: 8, fontFamily: 'Inter', fontWeight: 700, letterSpacing: '0.04em', padding: 0, borderRadius: 3, cursor: readOnly ? 'default' : 'pointer', background: 'transparent', color: r.eng_role === 'assistant' ? 'var(--c-st-warm)' : 'var(--c-fg)' }}
                              >
                                {r.eng_role === 'assistant' ? '2ND' : '1ST'}
                              </button>
                            </div>
                            {/* Date picker — uses r.date for eng-only rows; shared with main row for studio rows */}
                            <div
                              key={r.id + '-eng-date'}
                              style={{ ...cellS, color: 'var(--c-fg-2)', fontSize: 10, position: 'relative', cursor: isEngOnly ? 'pointer' : 'default' }}
                              onClick={e => { try { ((e.currentTarget as HTMLElement).querySelector('input[type="date"]') as any)?.showPicker?.() } catch {} }}
                            >
                              <span style={{ pointerEvents: 'none' }}>{shortDate(r.date)}</span>
                              {isEngOnly && !runner && (
                                <input
                                  type="date"
                                  value={r.date || ''}
                                  onChange={e => {
                                    const newDate = e.target.value
                                    setStRows(prev => prev
                                      .map(row => row.id === r.id ? { ...row, date: newDate } : row)
                                      .sort((a, b) => (a.date || 'zzzz').localeCompare(b.date || 'zzzz'))
                                      .map((row, i) => ({ ...row, sort_order: i }))
                                    )
                                  }}
                                  style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer', width: '100%', height: '100%' }}
                                />
                              )}
                            </div>
                            <div style={{ ...cellIn, paddingTop: 2, paddingBottom: 2 }}>
                              <input
                                list="wo-eng-roster"
                                value={r.eng_name || ''}
                                onChange={e => updateStRow(r.id, { eng_name: e.target.value })}
                                placeholder={engName || (r.eng_role === 'assistant' ? 'Assistant…' : 'Engineer…')}
                                className="c-tin" style={{ fontSize: 10, color: 'var(--c-fg)' }}
                              />
                            </div>
                            <div style={cellIn}><TimeInput value={r.eng_from_time || r.from_time} onChange={v => updateStRow(r.id, { eng_from_time: v })} className="c-tin c-tin-mono" /></div>
                            <div style={cellIn}><TimeInput value={r.eng_to_time || r.to_time} onChange={v => updateStRow(r.id, { eng_to_time: v })} className="c-tin c-tin-mono" /></div>
                            <div style={{ ...cellS, color: 'var(--c-fg-2)', fontSize: 10 }}>{engHrs != null ? `${engHrs}h` : '—'}</div>
                            <div style={cellS} />
                            <div style={cellS}>
                              {runner
                                ? <span className="c-tnum" style={{ fontSize: 10, color: 'var(--c-fg-2)' }}>{(r.eng_rate || engRateDisplay) || '—'}</span>
                                : (
                                  // "$/hr" placeholder + warm tint when an ENGINEER
                                  // is named with no rate (Eli, 2026-08-18: the
                                  // blank cell gave no hint it was an input, and a
                                  // rated engineer with no rate bills $0).
                                  // Assistants excluded — they're never rated.
                                  <input
                                    value={r.eng_rate || engRateDisplay}
                                    onChange={e => updateStRow(r.id, { eng_rate: e.target.value })}
                                    placeholder="$/hr"
                                    className="c-tin c-tin-mono"
                                    style={{
                                      width: 64,
                                      ...(r.eng_role !== 'assistant' && (r.eng_name || '').trim() && !(r.eng_rate || engRateDisplay)
                                        ? { background: 'color-mix(in srgb, var(--c-st-warm) 20%, transparent)', borderRadius: 5 }
                                        : {}),
                                    }}
                                  />
                                )}
                            </div>
                            <div style={cellS} />
                            <div style={cellS} />
                            <div style={{ ...cellS, justifyContent: 'flex-end' }} />
                            <div className="c-tnum" style={{ ...cellS, justifyContent: 'flex-end', color: engCharge != null ? 'var(--c-fg)' : 'var(--c-fg-2)', fontWeight: engCharge != null ? 600 : 400 }}>
                              {engCharge != null ? `$${engCharge.toFixed(2)}` : '—'}
                            </div>
                            {/* Eng lock — office act; runner sees state only */}
                            <div style={{ ...cellS, justifyContent: 'center', pointerEvents: runner ? 'none' : 'auto' }}>
                              <button type="button" disabled={runner} onClick={() => !runner && handleToggleLock(r.id, r.admin_locked)} style={{ fontSize: 8, fontFamily: 'Inter', fontWeight: 700, padding: '2px 5px', borderRadius: 3, cursor: runner ? 'default' : 'pointer', whiteSpace: 'nowrap', background: r.admin_locked ? 'var(--c-st-booked)' : 'var(--c-wash)', color: r.admin_locked ? 'var(--c-bg)' : 'var(--c-fg-3)' }}>{r.admin_locked ? '🔒' : '✓'}</button>
                            </div>
                            {/* Eng delete × */}
                            <div style={{ ...cellS, justifyContent: 'center', pointerEvents: runner ? 'none' : 'auto' }}>
                              {!readOnly && !runner && <button type="button" onClick={() => setConfirmClearEngId(r.id)} style={{ fontSize: 13, fontFamily: 'Inter', color: 'var(--c-fg-3)', background: 'none', cursor: 'pointer', padding: 0, lineHeight: 1 }}>×</button>}
                            </div>
                          </div>
                          {confirmClearEngId === r.id && (
                            <div style={{ padding: '5px 12px', background: 'var(--c-wash)', display: 'flex', alignItems: 'center', gap: 8, fontSize: 10, fontFamily: 'Inter', color: 'var(--c-st-warm)' }}>
                              <span>Delete engineer row?</span>
                              <button type="button" onClick={() => isEngOnly ? deleteStRow(r.id) : clearEngRow(r.id)} style={{ padding: '2px 8px', borderRadius: 3, background: 'var(--c-wash2)', color: 'var(--c-st-warm)', fontSize: 9, fontFamily: 'Inter', fontWeight: 700, cursor: 'pointer' }}>Y</button>
                              <button type="button" onClick={() => setConfirmClearEngId(null)} style={{ padding: '2px 8px', borderRadius: 3, background: 'transparent', color: 'var(--c-fg-2)', fontSize: 9, fontFamily: 'Inter', cursor: 'pointer' }}>N</button>
                            </div>
                          )}
                        </>
                      )}

                      {/* ── EQUIPMENT, THE DAY'S THIRD LINE (§18) ───────────
                          Rendered on the LAST row of each date, so it closes the
                          day block rather than splitting the studio row from its
                          staff. Undated rows get nothing — there is no night to
                          report on.

                          NEVER PRINTS. Equipment condition is internal; it is
                          not in lib/woPdf.ts and must not be added there. */}
                      {lastOfDay && r.date && (
                        <div data-no-print="" style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap', padding: '3px 12px 8px' }}>
                          <span style={{ fontSize: 8.5, fontFamily: 'Inter, sans-serif', fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--c-fg)', opacity: 0.38, marginRight: 2 }}>
                            Equipment
                          </span>
                          {EQUIPMENT_ITEMS.map(eq => {
                            const cond = equipRows.find(x => x.equipment === eq && x.date === r.date)?.condition ?? null
                            const noteKey = `${eq}||${r.date}`
                            const hasNote = !!(equipNotes[noteKey]?.note || (equipNotes[noteKey]?.photo_urls?.length ?? 0) > 0)
                            return (
                              <button
                                key={eq}
                                type="button"
                                disabled={readOnly}
                                onClick={() => cycleEquip(eq, r.date)}
                                title={cond === null ? 'Not checked — tap to mark OK' : cond === 'ok' ? 'OK — tap if it was not' : 'Not OK — tap to clear back to not checked'}
                                className={`c-eqpill${cond ? ` c-${cond === 'ok' ? 'ok' : 'bad'}` : ''}`}
                              >
                                <i />
                                {eq}
                                {cond === 'not_ok' && hasNote && <b>·</b>}
                              </button>
                            )
                          })}
                        </div>
                      )}

                      {/* The Not-OK note, for whichever item on THIS day is open. */}
                      {lastOfDay && r.date && openNoteKey?.endsWith(`||${r.date}`) && (() => {
                        const eq = openNoteKey.split('||')[0]
                        const note = equipNotes[openNoteKey]
                        return (
                          <div data-no-print="" style={{ padding: '8px 12px', background: 'var(--c-wash2)', borderRadius: 12, margin: '0 8px 8px' }}>
                            <div style={{ fontSize: 9, fontFamily: 'Inter, sans-serif', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--c-st-hot)', marginBottom: 6 }}>
                              {eq} — what was wrong?
                            </div>
                            <textarea
                              value={note?.note ?? ''}
                              disabled={readOnly}
                              onChange={e => setEquipNotes(prev => ({ ...prev, [openNoteKey]: { ...(prev[openNoteKey] ?? { id: '', photo_urls: [] }), note: e.target.value } }))}
                              onBlur={e => upsertEquipNote(openNoteKey, eq, r.date, { note: e.target.value })}
                              placeholder="Note about this issue…"
                              style={{ width: '100%', background: 'transparent', borderRadius: 4, color: 'var(--c-fg)', fontFamily: 'Inter', fontSize: 11, padding: '5px 7px', resize: 'none', outline: 'none', boxSizing: 'border-box', minHeight: 52 }}
                            />
                            {(note?.photo_urls?.length ?? 0) > 0 && (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                                {note.photo_urls.map((url, i) => (
                                  <SignedImage key={i} path={url} link alt="" style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 6, display: 'block' }} />
                                ))}
                              </div>
                            )}
                            <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 6 }}>
                              {!readOnly && (
                                <button
                                  type="button"
                                  disabled={noteUploading}
                                  onClick={() => { pendingNoteKey.current = { key: openNoteKey, equipment: eq, date: r.date }; equipNoteFileRef.current?.click() }}
                                  style={{ fontSize: 10, fontFamily: 'Inter', color: noteUploading ? 'var(--c-fg-3)' : 'var(--c-fg-2)', background: 'none', cursor: noteUploading ? 'not-allowed' : 'pointer', padding: 0 }}
                                >
                                  {noteUploading ? 'Uploading…' : '+ Photo'}
                                </button>
                              )}
                              <button type="button" onClick={() => setOpenNoteKey(null)} style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-3)', background: 'none', cursor: 'pointer', padding: 0, marginLeft: 'auto' }}>
                                Done
                              </button>
                            </div>
                          </div>
                        )
                      })()}
                    </div>
                  )
                })}
              </div>
            </div>
            {wide && <ScrollHints targetRef={stBinRef} unit="row" />}
            </div>
            ) : (
              /* ── CARD VIEW — one day, one card (Eli, 2026-08-15; mock
                  docs/design-refs/runner-wo-views.html phone 2). A day, its
                  staff and its condition are ONE FACT (§16/§18) — the card is
                  the same block, stood upright for a phone. Tap → the day
                  sheet. All edits go through the sheet; the card itself only
                  cycles equipment pills. Locked days (admin_locked, runner
                  mode) render dimmed with no sheet. */
              /* BIN 1, cards flavour — same bin, same cap, same hints. The
                 toggle changes what a day looks like, never where it lives or
                 what scrolls. */
              <div style={{ position: 'relative' }}>
              <div ref={stBinRef} data-st-cards="" style={wide ? { maxHeight: ST_BIN_H, overflowY: 'auto', paddingRight: 4 } : undefined}>
                {(() => {
                  // CHRONOLOGICAL, ALWAYS (Eli, 2026-09-28: "day cards on the WO
                  // are not showing up in chronological order… the order we add
                  // them"). This used to walk stRows in sort_order and merge only
                  // CONSECUTIVE same-date rows, so a day added after the fact sat
                  // at the bottom — and a day whose rows were not adjacent split
                  // into two cards. Now: group by date, dates ascending, undated
                  // last. Rows inside a card keep their sort_order.
                  const byDate = new Map<string, StRow[]>()
                  for (const r of stRows) {
                    const key = r.date || ''
                    const arr = byDate.get(key)
                    if (arr) arr.push(r)
                    else byDate.set(key, [r])
                  }
                  const groups: { date: string; rows: StRow[] }[] = Array.from(byDate, ([date, rows]) => ({ date, rows }))
                    .sort((x, y) => (x.date || 'zzzz').localeCompare(y.date || 'zzzz'))
                  return groups.map(g => {
                    const studioRows = g.rows.filter(r => r.studio !== '')
                    // DUPLICATE ROW (Eli, 2026-11-11). Two rows on one date in
                    // one room is never right — it was WO #35040's stray
                    // tentative card. The database refuses new ones; an old
                    // one is SHOWN, in red, with its own ×, never tidied away.
                    const seenRoom = new Set<string>()
                    const dupeRows = studioRows.filter(r => {
                      // Same room AND same start = identical row (the index's
                      // key since 2026-11-11 14:30). Same room, different
                      // start is a split shift and is fine.
                      const k = `${toStudioLetter(r.studio)}|${r.from_time || ''}`
                      if (seenRoom.has(k)) return true
                      seenRoom.add(k); return false
                    })
                    // THE SLOT SHOWS EVEN WHEN EMPTY (2026-08-20). This used to
                    // require a name or a rate, which hid the legitimate
                    // "engineer, TBD" state and meant a fresh session showed no
                    // staffing at all. eng_visible === false is still an
                    // explicit "this day runs unstaffed" and stays hidden.
                    const staffRows = g.rows.filter(r => r.eng_visible !== false)
                    const cardLocked = runner && g.rows.length > 0 && g.rows.every(r => r.admin_locked)
                    const first = studioRows[0] ?? g.rows[0]
                    // VENUE-QUALIFIED (Eli, 2026-09-08). "Studio A" alone is
                    // ambiguous now that a WO can span buildings — every venue
                    // has a Studio A. roomCode gives "PRS A", the same naming
                    // the WO PDF prints, so paper and screen agree.
                    const studios = Array.from(new Set(studioRows
                      .map(r => roomCode(toStudioLetter(r.studio), r.location || booking.location))
                      .filter(Boolean)))
                    const song = g.rows.map(r => r.session_info).find(Boolean) || ''
                    const otHrsTotal = g.rows.reduce((s, r) => s + (parseFloat(r.ot_hours || '0') || 0), 0)
                    const engChargeFor = (r: StRow) => {
                      const rate = parseFloat((r.eng_rate ?? '').replace(/[^0-9.]/g, '')) || 0
                      const hrs = calcHours(r.eng_from_time || r.from_time, r.eng_to_time || r.to_time)
                      return hrs != null && hrs > 0 && rate > 0 ? hrs * rate : 0
                    }
                    // A CANCELLED DAY BILLS NOTHING (2026-09-19) — zeroed here
                    // and in computeWoTotals, never on the row. Kill fee = the
                    // WO discount, as before.
                    const dayCancelled = !!first && effDayStatus(first) === 'cancelled'
                    const dayTotal = dayCancelled ? 0 : g.rows.reduce((s, r) => s + (r.charge ?? 0) + (r.ot_charge ?? 0) + engChargeFor(r), 0)

                    // ── DESKTOP CARD — V1 "two halves" (Eli's pick, 2026-08-18;
                    // mock docs/design-refs/wo-day-card-options.html). The day
                    // reads on the left exactly like the phone card but at
                    // size — studio times big, each staff line directly under
                    // in the same inline voice — and the money lives in a
                    // right panel where OT sits touching the day total.
                    // Phone/runner keeps the original card below untouched
                    // (mobile-is-the-original rule). Same row fields as the
                    // table and the PDF — no card-only math.
                    if (!isMobile) {
                      const otChargeTotal = g.rows.reduce((s, r) => s + (r.ot_charge ?? 0), 0)
                      // A blanket day's OT (2026-11-05): its rows carry ot_hours 0
                      // (the OT is the day's, not a room's), so the card reads it
                      // from the bundle — hours × rate, or the old typed amount.
                      const cardBundle = bundles.find(x => x.date === g.date) ?? null
                      const cardBOt = cardBundle ? bundleOt(cardBundle, g.rows.filter(r => (r.studio || '').trim())) : null
                      const showOt = otHrsTotal > 0 || !!(cardBOt && cardBOt.amount > 0)
                      const manyRooms = studios.length >= 3
                      return (
                        <div
                          key={g.date || 'undated'}
                          onClick={() => { if (!readOnly) setDaySheetDate(g.date) }}
                          style={{
                            background: 'var(--c-wash)', borderRadius: 14, padding: '15px 16px', marginBottom: 9,
                            cursor: cardLocked || readOnly ? 'default' : 'pointer',
                            opacity: cardLocked ? 0.62 : dayCancelled ? 0.5 : 1,
                            textDecoration: dayCancelled ? 'line-through' : undefined,
                            display: 'flex', gap: 14, alignItems: 'stretch',
                          }}
                        >
                          {/* Three regions, per the mock: the day on the left,
                              its notes in the middle gap, the money on the
                              right. The left is basis-sized rather than an equal
                              flex share so the notes column gets the room — a
                              time range and two staff lines have a known width;
                              a note does not. */}
                          {/* 340 FIXED, not 235 shrinkable (Eli, 2026-08-18:
                              "move the line… over so that the info on the left
                              isnt crampeed. we dont need that much space for
                              seession info"). At 235 with shrink the equipment
                              pills wrapped and the staff line squeezed; the
                              notes column was hogging width it rarely uses. */}
                          <div style={{ flex: '0 0 340px', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                            {/* nowrap (2026-10-02): the submitted tag shrinks and
                                ellipsises rather than dropping to a second line,
                                so it is in the same place on every card. */}
                            {/* THREE OR MORE ROOMS GET THEIR OWN LINE (Eli,
                                2026-11-05: "some ui issues on multi room cards").
                                Five rooms at 16px ran past the 340px column into
                                the Confirmed / Tentative / Cancelled buttons and
                                cut the date to "Wed, N". The rooms wrap on their
                                own line; the date (+ Blanket) sits under them. */}
                            {manyRooms && (
                              <div className="c-arch" style={{ fontSize: 15, letterSpacing: '-0.01em', lineHeight: 1.3 }}>
                                {studios.join(' · ')}
                              </div>
                            )}
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'nowrap', minWidth: 0, marginTop: manyRooms ? 2 : 0 }}>
                              {!manyRooms && studios.length > 0 && (
                                <span className="c-arch" style={{ fontSize: 16, letterSpacing: '-0.01em', flexShrink: 0 }}>
                                  {studios.join(' · ')}
                                </span>
                              )}
                              <span style={{ fontSize: 12, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-fg-2)', whiteSpace: 'nowrap' }}>
                                {weekdayDate(g.date)}{cardBundle ? ` · Blanket — all ${studios.length} rooms` : ''}
                              </span>
                              {dayStateTag(g.rows, g.date)}
                            </div>

                            {/* 16px, NOT 22 (2026-08-18). At 22 the range wrapped
                                onto two lines and pushed the hours onto a third —
                                the mock sets 16 and keeps "12:00 PM – 7:00 PM 7h"
                                on ONE line, which is the whole point of the day
                                reading at a glance. `whiteSpace: nowrap` makes
                                that a guarantee rather than a hope. */}
                            {/* SEVERAL ROWS ON ONE DAY (Eli, 2026-11-11): each
                                room/time reads on its own line — room, times,
                                hours, rate — instead of the first row standing
                                in for all of them. A blanket day keeps its one
                                line (one price, all rooms). */}
                            {studioRows.length > 1 && !cardBundle && (
                              <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 3 }}>
                                {studioRows.map(r => {
                                  const hrs = r.total_hours ?? calcHours(r.from_time, r.to_time)
                                  const daily = r.row_rate_type === 'day'
                                  const raw = ((daily ? r.rate_daily : r.rate) ?? '').toString().trim()
                                  const money = raw ? (raw.startsWith('$') ? raw : `$${raw}`) : ''
                                  return (
                                    <div key={r.id + '-line'} style={{ display: 'flex', alignItems: 'baseline', gap: 8, whiteSpace: 'nowrap' }}>
                                      <span className="c-arch" style={{ fontSize: 11, width: 52, flexShrink: 0 }}>{roomCode(toStudioLetter(r.studio), r.location || booking.location)}</span>
                                      <span style={{ fontFamily: "'DM Mono', ui-monospace, monospace", fontSize: 14, fontWeight: 600 }}>
                                        {r.times_tbd ? 'TBD' : <>{r.from_time || '—'} – {r.to_time || <span style={{ color: 'var(--c-fg-3)', fontSize: 11 }}>tap to set</span>}</>}
                                      </span>
                                      {hrs != null && <span style={{ fontSize: 11, fontFamily: 'Inter', color: 'var(--c-fg-2)' }}>{hrs}h</span>}
                                      <span style={{ fontSize: 11, fontFamily: 'Inter', color: money ? 'var(--c-fg-2)' : 'var(--c-st-warm)', fontWeight: money ? 400 : 700 }}>
                                        {money ? (daily ? `Day ${money}` : `${money}/hr`) : 'rate?'}
                                      </span>
                                    </div>
                                  )
                                })}
                              </div>
                            )}
                            <div style={{ marginTop: 10, display: studioRows.length > 1 && !cardBundle ? 'none' : 'flex', alignItems: 'baseline', gap: 8, whiteSpace: 'nowrap' }}>
                              <span style={{ fontFamily: "'DM Mono', ui-monospace, monospace", fontSize: 16, fontWeight: 600 }}>
                                {first?.times_tbd
                                  ? <span style={{ fontSize: 9, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', background: 'var(--c-st-warm)', color: 'var(--c-chip-ink)', borderRadius: 99, padding: '3px 9px', verticalAlign: 'middle' }}>Times TBD</span>
                                  : <>{first?.from_time || '—'} – {first?.to_time || <span style={{ color: 'var(--c-fg-3)', fontSize: 12 }}>tap to set</span>}</>}
                              </span>
                              {first?.total_hours != null && <span style={{ fontSize: 11, fontFamily: 'Inter', color: 'var(--c-fg-2)' }}>{first.total_hours}h</span>}
                              {/* THE RATE THAT MADE THE TOTAL (Eli, 2026-08-20:
                                  "the studio time cards have no place for rate").
                                  The card showed times, hours and a day total with
                                  nothing to check the total against. Read-only, like
                                  every other figure on the card — editing still
                                  happens in the day sheet. Day rate reads "Day
                                  $1,400"; hourly reads "$150/hr". A dated studio row
                                  with no rate says so in warm, the same signal the
                                  table and sheet use for a missing rate. */}
                              {first && (() => {
                                // A whole-building day reads its ONE price, never
                                // a room's share (lib/woBundles).
                                const dayBundle = bundles.find(x => x.date === g.date)
                                if (dayBundle) {
                                  return (
                                    <span style={{ fontSize: 11, fontFamily: 'Inter', color: 'var(--c-fg-2)' }}>
                                      {dayBundle.amount || <span style={{ color: 'var(--c-st-warm)', fontWeight: 700 }}>rate?</span>}/day
                                      {cardBOt && cardBOt.mode === 'rate' ? ` covers ${cardBOt.covered}h` : ''}
                                    </span>
                                  )
                                }
                                const daily = first.row_rate_type === 'day'
                                const raw = ((daily ? first.rate_daily : first.rate) ?? '').toString().trim()
                                if (!raw) {
                                  return first.date ? (
                                    <span style={{ fontSize: 10.5, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-st-warm)' }}>rate?</span>
                                  ) : null
                                }
                                const money = raw.startsWith('$') ? raw : `$${raw}`
                                return (
                                  <span style={{ fontSize: 11, fontFamily: 'Inter', color: 'var(--c-fg-2)' }}>
                                    {daily ? `Day ${money}` : `${money}/hr`}
                                  </span>
                                )
                              })()}
                            </div>
                            {cardBOt && cardBOt.amount > 0 && (
                              <div style={{ marginTop: 5 }}>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-st-warm)', background: 'color-mix(in srgb, var(--c-st-warm) 12%, transparent)', borderRadius: 99, padding: '2px 10px' }}>
                                  OT {cardBOt.mode === 'rate'
                                    ? <span className="c-mono" style={{ fontSize: 11 }}>{cardBOt.hours}h × {formatCurrency(String(cardBOt.rate)).replace(/\.00$/, '')} = {formatCurrency(String(cardBOt.amount))}</span>
                                    : <span className="c-mono" style={{ fontSize: 11 }}>{formatCurrency(String(cardBOt.amount))}</span>}
                                </span>
                              </div>
                            )}
                            {/* Actual arrival/departure (2026-09-01) — quiet,
                                times only (no percentage — Eli), internal only. */}
                            {first?.no_show && (
                              <div style={{ marginTop: 3, fontSize: 10.5, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-st-hot)', whiteSpace: 'nowrap' }}>
                                No show
                              </div>
                            )}
                            {(first?.actual_from_time || first?.actual_to_time) && (
                              <div style={{ marginTop: 3, fontSize: 10.5, fontFamily: 'Inter', color: 'var(--c-fg-3)', whiteSpace: 'nowrap' }}>
                                Actually here{' '}
                                <span style={{ fontFamily: "'DM Mono', ui-monospace, monospace", color: 'var(--c-fg-2)' }}>
                                  {first.actual_from_time || '—'} – {first.actual_to_time || '—'}
                                </span>
                              </div>
                            )}
                            {/* THE STAFF SLOT IS ALWAYS VISIBLE (2026-08-20).
                                Every session has someone on it, so a day with
                                nobody assigned yet shows the empty slot rather
                                than hiding the whole idea — click through to
                                the day sheet to fill it. */}
                            {staffRows.length === 0 && (
                              <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginTop: 4, whiteSpace: 'nowrap', opacity: 0.55 }}>
                                <span style={{ fontSize: 8.5, fontFamily: 'Inter', fontWeight: 800, color: 'var(--c-st-warm)' }}>2ND</span>
                                <span style={{ fontSize: 11.5, fontFamily: 'Inter', fontWeight: 600, color: 'var(--c-fg-3)' }}>no one assigned</span>
                                {!readOnly && <span style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-3)' }}>· click to set</span>}
                              </div>
                            )}
                            {staffRows.map(r => {
                              const st = staffTimes(r)
                              const engHrs = calcHours(st.from, st.to)
                              return (
                                /* One line per staffer, same as the mock: role
                                   chip, name, their window, their hours. It was
                                   13.5/15px and wrapping to three lines. */
                                <div key={r.id + '-staff'} style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginTop: 4, whiteSpace: 'nowrap' }}>
                                  <span style={{ fontSize: 8.5, fontFamily: 'Inter', fontWeight: 800, color: r.eng_role === 'assistant' ? 'var(--c-st-warm)' : 'var(--c-fg)', flexShrink: 0 }}>
                                    {r.eng_role === 'assistant' ? '2ND' : '1ST'}
                                  </span>
                                  <span style={{ fontSize: 11.5, fontFamily: 'Inter', fontWeight: 600 }}>
                                    {r.eng_name || <span style={{ fontSize: 8.5, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--c-fg-2)', border: '1px dashed var(--c-fg-3)', borderRadius: 99, padding: '2px 7px' }}>TBD</span>}
                                  </span>
                                  <span style={{ fontFamily: "'DM Mono', ui-monospace, monospace", fontSize: 10.5, color: 'var(--c-fg-2)', opacity: 0.75 }}>
                                    {st.from || '—'} – {st.to || '—'}
                                    {engHrs != null && engHrs > 0 ? ` · ${engHrs}h` : ''}
                                  </span>
                                  {/* Their rate, same reason as the studio rate
                                      above. A NAMED staffer with no rate is the
                                      likeliest way a session under-bills, so that
                                      case shouts in warm rather than staying blank
                                      — the live warning banner says the same thing.
                                      Assistants are excluded from the warning (they
                                      are often unpaid seconds), matching the rule
                                      the table cell and sheet already use. */}
                                  {(() => {
                                    const raw = (r.eng_rate ?? '').toString().trim()
                                    if (raw) {
                                      const money = raw.startsWith('$') ? raw : `$${raw}`
                                      return (
                                        <span style={{ fontSize: 10.5, fontFamily: 'Inter', color: 'var(--c-fg-2)' }}>
                                          {money}/hr
                                        </span>
                                      )
                                    }
                                    return r.eng_name && r.eng_role !== 'assistant' ? (
                                      <span style={{ fontSize: 10, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-st-warm)' }}>rate?</span>
                                    ) : null
                                  })()}
                                  {/* Staff-line × — ADMIN ONLY (Eli, 2026-08-18:
                                      two assistants is rare but real, so a
                                      mis-add needs a way out). Standalone staff
                                      rows delete; a studio row's eng sub-row
                                      clears — the same fork the list view uses. */}
                                  {!readOnly && (
                                    <button
                                      type="button"
                                      aria-label="Remove this staff line"
                                      className="c-x"
                                      onClick={e => { e.stopPropagation(); r.studio === '' ? deleteStRow(r.id) : clearEngRow(r.id) }}
                                      style={{ fontSize: 12, boxShadow: 'none' }}
                                    >×</button>
                                  )}
                                </div>
                              )
                            })}
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 'auto', paddingTop: 12, flexWrap: 'wrap' }}>
                              <span style={{ display: 'inline-flex' }}>{renderEquipPills(g.date, cardLocked)}</span>
                            </div>
                            {renderEquipNoteBlock(g.date)}
                          </div>

                          {/* THE MIDDLE GAP IS WHERE THE DAY'S NOTES GO (mock
                              ruling 2026-08-18). The song/session note used to
                              trail the equipment pills as one more italic scrap
                              on the bottom line, where a three-day card gave you
                              no way to tell at a glance what happened on each
                              day. It now has the card's middle column to itself.
                              Read-only here on purpose — it is `session_info`,
                              the SAME existing field, edited in the day sheet
                              this card opens. No new field, no new write. */}
                          <div style={{ flex: 1, minWidth: 0, borderLeft: '1px solid var(--c-wash2)', paddingLeft: 12, display: 'flex', flexDirection: 'column' }}>
                            {/* THE DAY'S STATUS IS THE TOP ROW OF THE NOTES COLUMN
                                (Eli, 2026-09-19: "we have so much space in the song
                                title place — move the notes header down, put the
                                status bar above it so the session info never
                                interferes, and truncate the notes"). The money column
                                was 120px and the picker overlapped the notes. */}
                            {dayStatusPill(g.date, true) && (
                              <div style={{ marginBottom: 8 }}>{dayStatusPill(g.date, true)}</div>
                            )}
                            <div style={{ ...kLabel, marginBottom: 3 }}>
                              Song / session notes{g.date ? ` · ${shortDate(g.date)}` : ''}
                            </div>
                            <div
                              title={song || undefined}
                              style={{ fontSize: 11.5, fontFamily: 'Inter', lineHeight: 1.5, color: song ? 'var(--c-fg-2)' : 'var(--c-fg-3)', fontStyle: song ? 'normal' : 'italic', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical' as any, minWidth: 0 }}
                            >
                              {song || '—'}
                            </div>
                          </div>

                          {/* NO PANEL (2026-08-18). This was a 158px --c-wash2
                              slab with a raised Edit chip — a box inside a box,
                              and the heaviest thing on the card. The mock is a
                              120px column of plain right-aligned text on the
                              card's own surface: a small "✎ edit" label at the
                              top, the day total at the bottom, OT touching it. */}
                          <div style={{ width: 120, flexShrink: 0, textAlign: 'right', display: 'flex', flexDirection: 'column' }}>
                            {!readOnly && (
                              confirmDeleteDay === (g.date || '') ? (
                                /* Two-step, like every other delete on this
                                   screen — a whole day is too much to lose to
                                   one stray click. */
                                <span style={{ display: 'flex', gap: 6, alignSelf: 'flex-end', alignItems: 'center' }} onClick={e => e.stopPropagation()}>
                                  <span style={{ fontSize: 9.5, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-fg-2)' }}>Delete day?</span>
                                  <button type="button" className="c-x" onClick={() => deleteDayRows(g.rows)} style={{ fontSize: 9.5, fontFamily: 'Inter', fontWeight: 800, color: 'var(--c-bg)', background: 'var(--c-st-hot)', borderRadius: 99, padding: '2px 9px', cursor: 'pointer', opacity: 1 }}>Delete</button>
                                  <button type="button" className="c-x" onClick={() => setConfirmDeleteDay(null)} style={{ fontSize: 9.5, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-fg-2)', background: 'var(--c-wash2)', borderRadius: 99, padding: '2px 9px', cursor: 'pointer', opacity: 1 }}>Keep</button>
                                </span>
                              ) : (
                                <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6, alignSelf: 'flex-end' }}>
                                  <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                                    <span style={kLabel}>{cardLocked ? '👁 view' : '✎ edit'}</span>
                                    {/* DELETE DAY — ADMIN ONLY (runner renders the
                                        phone card, never this branch). Was a
                                        13px × nobody found (Eli, 2026-11-11:
                                        "there was no way to delete a day").
                                        Now it says what it does. */}
                                    <button
                                      type="button"
                                      aria-label="Delete this day"
                                      className="c-x"
                                      onClick={e => { e.stopPropagation(); setConfirmDeleteDay(g.date || '') }}
                                      style={{ ...kLabel, boxShadow: 'none', color: 'var(--c-st-hot)', cursor: 'pointer' }}
                                    >× delete day</button>
                                  </span>
                                  {dupeRows.length > 0 && (
                                    <span
                                      onClick={e => e.stopPropagation()}
                                      title="Two rows for this day in the same room. The second one is a mistake — remove it."
                                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 9, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', background: 'var(--c-st-hot)', color: 'var(--c-hot-text)', borderRadius: 99, padding: '3px 8px' }}
                                    >
                                      Duplicate row
                                      <button type="button" className="c-x" style={{ fontSize: 11, boxShadow: 'none', color: 'inherit' }} aria-label="Remove the duplicate row" onClick={() => deleteDayRows(dupeRows)}>×</button>
                                    </span>
                                  )}
                                  {/* THE REVIEW CHIP, top right where the eye
                                      goes (Eli, 2026-09-23: "top right where
                                      the x is") — on its OWN line under edit/×
                                      (2026-10-13). Sharing one line inside this
                                      fixed 120px column overflowed leftward and
                                      the chip landed on top of the CONFIRMED /
                                      TENTATIVE / CANCELLED pills (WO-1326). The
                                      column is fixed geometry; never put a third
                                      item back on the edit/× line. */}
                                  {dayReviewPill(g.date, true)}
                                </span>
                              )
                            )}
                            <div style={{ marginTop: 'auto' }}>
                              {showOt && (
                                <div style={{ fontSize: 10.5, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-st-warm)' }}>
                                  {cardBOt && cardBOt.amount > 0
                                    ? `OT ${cardBOt.mode === 'rate' ? `${cardBOt.hours}h · ` : ''}$${cardBOt.amount.toFixed(0)}`
                                    : `OT ${otHrsTotal}h${otChargeTotal > 0 ? ` · $${otChargeTotal.toFixed(0)}` : ''}`}
                                </div>
                              )}
                              <div style={{ ...kLabel, marginTop: showOt ? 3 : 0 }}>
                                {dayCancelled ? 'Not billed' : 'Day total'}
                              </div>
                              <div className="c-arch" style={{ fontSize: 15, letterSpacing: '-0.02em', color: dayTotal > 0 ? 'var(--c-fg)' : 'var(--c-fg-3)' }}>
                                {dayTotal > 0 ? `$${dayTotal.toFixed(2)}` : '—'}
                              </div>
                            </div>
                          </div>
                        </div>
                      )
                    }

                    return (
                      <div
                        key={g.date || 'undated'}
                        // Locked days still OPEN — for reference (Eli,
                        // 2026-08-16); their inputs are inert inside the sheet.
                        onClick={() => { if (!readOnly) setDaySheetDate(g.date) }}
                        style={{
                          background: 'var(--c-wash)', borderRadius: 14, padding: '13px 14px', marginBottom: 9,
                          maxWidth: '100%', boxSizing: 'border-box', minWidth: 0,
                          cursor: cardLocked || readOnly ? 'default' : 'pointer',
                          opacity: cardLocked ? 0.62 : 1,
                        }}
                      >
                        {/* THE ROOM LEADS (Eli, 2026-08-16): "Studio B" far
                            left, slight hero, BEFORE the date — a runner's
                            first question on any card is "which room". */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 6 }}>
                          {studios.length > 0 && (
                            <span className="c-arch" style={{ fontSize: 15, letterSpacing: '-0.01em', flexShrink: 0 }}>
                              {studios.join(' · ')}
                            </span>
                          )}
                          <span style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0, flex: 1, fontSize: 11.5, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-fg-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {renderDateChip(g.date, cardLocked, 'card')}
                            {dayStateTag(g.rows, g.date, true)}
                          </span>
                          {/* The signpost (Eli, 2026-08-16): the whole card
                              opens the sheet, but nothing SAID so. Not a
                              separate handler — it rides the card's tap. */}
                          {!readOnly && (
                            <span style={{ flexShrink: 0, fontSize: 9, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', background: 'var(--c-wash2)', color: 'var(--c-fg-2)', borderRadius: 99, padding: '4px 11px' }}>
                              {cardLocked ? '👁 View' : '✎ Edit'}
                            </span>
                          )}
                        </div>
                        {/* STATUS AND REVIEW GET THEIR OWN LINE (v1.70.0, Eli's
                            phone screenshot 2026-12-30: "the status spills").
                            They sat on the room's line, none of the four
                            things there could shrink, and on a phone the row
                            was wider than the card: Cancelled ran off the edge
                            and Edit was pushed out of sight. Same fix the list
                            view got on Sep 18 (its own line). Office only;
                            both are null for a runner, so no empty line. */}
                        {(dayStatusPill(g.date, true) || dayReviewPill(g.date, true)) && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 7, minWidth: 0 }}>
                            {dayStatusPill(g.date, true)}
                            {dayReviewPill(g.date, true)}
                          </div>
                        )}
                        {/* Not .c-tnum — that class is text-align: right (it's
                            for money columns) and it shoved the times to the
                            card's right edge. */}
                        <div style={{ fontFamily: "'DM Mono', ui-monospace, monospace", fontSize: 12, fontWeight: 500, color: 'var(--c-fg)', marginBottom: 2 }}>
                          {first?.from_time || '—'} – {first?.to_time || <span style={{ color: 'var(--c-fg-3)' }}>tap to set</span>}
                          {first?.total_hours != null && <span style={{ color: 'var(--c-fg-2)' }}> · {first.total_hours}h</span>}
                          {otHrsTotal > 0 && <span style={{ color: 'var(--c-st-warm)' }}> · OT {otHrsTotal}h</span>}
                        </div>
                        {staffRows.map(r => (
                          <div key={r.id + '-staff'} style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 11, fontFamily: 'Inter', color: 'var(--c-fg-2)', marginBottom: 3 }}>
                            <span style={{ fontSize: 8, fontWeight: 700, padding: '1px 5px', borderRadius: 3, background: 'var(--c-wash2)', color: r.eng_role === 'assistant' ? 'var(--c-st-warm)' : 'var(--c-fg)' }}>
                              {r.eng_role === 'assistant' ? '2ND' : '1ST'}
                            </span>
                            {r.eng_name || <span style={{ color: 'var(--c-fg-3)' }}>TBD</span>}
                          </div>
                        ))}
                        <div style={{ margin: '7px 0' }}>{renderEquipPills(g.date, cardLocked)}</div>
                        {renderEquipNoteBlock(g.date)}
                        <div style={{ fontSize: 11, fontFamily: 'Inter', fontStyle: 'italic', color: song ? 'var(--c-fg-2)' : 'var(--c-fg-3)', margin: '2px 0 8px' }}>
                          {song || 'Song title —'}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--c-wash2)', borderRadius: 8, padding: '5px 9px' }}>
                          <span style={{ fontSize: 8.5, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--c-fg-3)' }}>
                            {runner ? 'Day total · set by the office' : 'Day total'}
                          </span>
                          <span className="c-tnum" style={{ fontSize: 12, fontWeight: 700, color: dayTotal > 0 ? 'var(--c-fg)' : 'var(--c-fg-3)' }}>
                            {dayTotal > 0 ? `$${dayTotal.toFixed(2)}` : '—'}
                          </span>
                        </div>
                        {cardLocked && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-3)', marginTop: 6 }}>
                            🔒 Approved by the office — locked
                          </div>
                        )}
                      </div>
                    )
                  })
                })()}
              </div>
              {wide && <ScrollHints targetRef={stBinRef} unit="day" />}
              </div>
              )}
              {/* ── PINNED STUDIO RUNNING TOTAL (mock ruling 2026-08-18) ──────
                  "Not a whimpy one-liner." This was a small chip reading
                  "Studio: $x / Eng: $y / Total: $z" tucked beside the add-row
                  links. It is now the itemized panel the mock asks for: Studio,
                  then a line per engineer/assistant, then the OT note, then the
                  arch total — sitting directly under the bin in BOTH views and
                  never scrolling with it.
                  Every figure comes from studio_time_rows via lib/woTotals; the
                  staff lines are that same per-row function regrouped by person,
                  so they add up to Eng Total by construction and the card, the
                  table and the PDF cannot disagree. */}
              {wide ? (
              <div style={{ display: 'flex', gap: 14, alignItems: 'flex-end', background: 'var(--c-wash)', borderRadius: 12, padding: '7px 12px', marginTop: 6 }}>
                {/* ONE BUTTON (Eli, 2026-09-09). Three buttons appending blank
                    rows was a list-era gesture: + Add Engineer / + Add Assistant
                    made a dateless, roomless staff row, and + Add Studio Time a
                    dateless one. Staff belongs to a day, and every room row
                    already carries its 1ST/2ND line, so the staff buttons live
                    on the day card where the day is known. This one asks for the
                    date and the room first. */}
                {!readOnly && !runner ? (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                    <button type="button" onClick={openAddDay} className="c-control c-soft c-raised-chip" style={{ padding: '7px 14px' }}>+ Add studio time</button>
                    {/* A real button, not a text link (Eli, 2026-09-14: "really
                        small and reminiscent of early builds"). c-soft pill,
                        same family as the sheet's Save. */}
                    <span style={{ fontSize: 9, fontFamily: 'Inter', color: 'var(--c-fg-3)' }}>Engineer and assistant are set on the day itself.</span>
                  </div>
                ) : <div />}
                <div style={{ marginLeft: 'auto', textAlign: 'right', minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 20, fontSize: 11.5, padding: '1px 0' }}>
                    <span style={{ color: 'var(--c-fg-2)' }}>Studio</span>
                    <span className="c-tnum" style={{ color: 'var(--c-fg)' }}>${stTotal.toFixed(2)}</span>
                  </div>
                  {staffLines.map(s => (
                    <div key={`${s.role}|${s.name}`} style={{ display: 'flex', justifyContent: 'flex-end', gap: 20, fontSize: 11.5, padding: '1px 0' }}>
                      <span style={{ color: 'var(--c-fg-2)' }}>
                        <b style={{ color: s.role === 'assistant' ? 'var(--c-st-warm)' : 'var(--c-fg)', fontSize: 9, letterSpacing: '0.04em' }}>{s.role === 'assistant' ? '2ND' : '1ST'}</b>
                        {' · '}{s.name}
                      </span>
                      <span className="c-tnum" style={{ color: 'var(--c-fg)' }}>${s.total.toFixed(2)}</span>
                    </div>
                  ))}
                  {otHoursAll > 0 && (
                    <div style={{ fontSize: 11, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-st-warm)', marginTop: 2 }}>
                      OT {otHoursAll}h{otChargeAll > 0 ? ` · $${otChargeAll.toFixed(2)}` : ''} included
                    </div>
                  )}
                  <div style={{ ...kLabel, marginTop: 5 }}>
                    Studio total{dayCount > 0 ? ` · ${dayCount} day${dayCount === 1 ? '' : 's'}` : ''}
                  </div>
                  <div className="c-arch" style={{ fontSize: 20, letterSpacing: '-0.02em', color: (stTotal + engTotal) > 0 ? 'var(--c-fg)' : 'var(--c-fg-3)' }}>
                    ${(stTotal + engTotal).toFixed(2)}
                  </div>
                </div>
              </div>
              ) : (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: stView === 'cards' ? '5px 4px 0' : '9px 4px 0' }}>
                {/* Same one button as the wide bar above — see its note.
                    NOW SHOWN IN CARD VIEW TOO. It used to be hidden there
                    (`stView !== 'cards'`) because the row it made was undated,
                    and an undated row lands in the "undated" group rather than
                    appearing as the card you just asked for. The row is always
                    dated now, so a card shows up where you expect it — and card
                    view on a phone had no way to add a day at all. */}
                {!readOnly && !runner ? (
                <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
                  <button type="button" onClick={openAddDay} className="c-control c-soft c-raised-chip" style={{ padding: '7px 14px' }}>+ Add studio time</button>
                </div>
                ) : <div />}
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 3, background: 'var(--c-wash2)', borderRadius: 14, padding: '6px 12px' }}>
                  <span className="c-tnum" style={{ color: 'var(--c-fg)' }}>Studio: ${stTotal.toFixed(2)}</span>
                  {engTotal > 0 && (
                    <span className="c-tnum" style={{ color: 'var(--c-fg)' }}>Eng: ${engTotal.toFixed(2)}</span>
                  )}
                  {engTotal > 0 && (
                    <span className="c-tnum" style={{ color: 'var(--c-fg)', fontWeight: 700 }}>Total: ${(stTotal + engTotal).toFixed(2)}</span>
                  )}
                </div>
              </div>
              )}
          </div>

          {/* EQUIPMENT CONDITION MOVED INTO THE STUDIO DAY (RULING 2026-08-13,
              spec §18). It was a separate table here with equipment down the
              side and ONE COLUMN PER SESSION DATE across the top, scrolling
              sideways — and the DATE was the only thing joining it to the studio
              time above, which made that join invisible. On a 30-day work order
              it was a 30-column horizontal scroll.

              It now renders as a third line inside each day block. Only the
              hidden file input for note photos stays here: it is shared by every
              day and must exist exactly once. */}
          <input data-no-print="" ref={equipNoteFileRef} type="file" accept="image/*" style={{ order: ORD.equipFile, display: 'none' }}
            onChange={e => { const f = e.target.files?.[0]; if (f) uploadEquipNotePhoto(f) }} />

          {/* RENTALS — the SECOND independent bin (mock ruling). It scrolls on
              its own, so a 30-day session with two rentals wastes no height and
              a two-day session with twenty rentals is not squeezed by the days
              above it. Its own fade + "↓ N more" pill, on the same rule: shown
              only while rows remain below. */}
          <div style={phoneAdd ? { display: 'none' } : isMobile ? { order: ORD.rentals, ...mCard } : { order: ORD.rentals, minWidth: 0 }}>
            <SectionHeader carved title="Rentals" />
            <div style={{ overflowX: isMobile ? 'auto' : 'hidden', overflowY: 'hidden', WebkitOverflowScrolling: 'touch', position: 'relative' }}>
              {/* QTY SITS BESIDE RATE (Eli, 2026-10-02): the line reads as the
                  invoice line it is — what · from whom · when · how many × how
                  much = charge. Charge DERIVES from qty × rate (there was no
                  rental math at all before this; Charge was a third typed
                  field and a runner who filled qty + rate got $0). Typing
                  into Charge still overrides until qty or rate changes. */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px 110px 44px 65px 80px 24px', paddingBottom: 5, minWidth: isMobile ? 540 : undefined }}>
                {([['Item'], ['Supplier'], ["Date(s) Used"], ['Qty', 'right'], ['Rate', 'right'], ['Charge', 'right'], ['']] as [string, string?][])
                  .map(([h, align], i) => <div key={i} style={align === 'right' ? thR : thS}>{h}</div>)}
              </div>
              {/* BIN 2. Capped and scrolling on its own on admin desktop; on
                  mobile the rows just run on as they always have. */}
              <div ref={rentBinRef} style={wide ? { maxHeight: 150, overflowY: 'auto', paddingRight: 4 } : undefined}>
              {rentRows.map((r, idx) => (
                <div key={r.id} style={{ display: 'grid', gridTemplateColumns: '1fr 120px 110px 44px 65px 80px 24px', background: 'var(--c-wash)', borderRadius: 12, marginBottom: 6, minWidth: isMobile ? 540 : undefined }}>
                  <div style={cellIn}><input value={r.item} onChange={e => setRentRows(p => p.map(x => x.id === r.id ? { ...x, item: e.target.value } : x))} placeholder="Item" className="c-tin c-tin-show" /></div>
                  <div style={cellIn}><input value={r.supplier} onChange={e => setRentRows(p => p.map(x => x.id === r.id ? { ...x, supplier: e.target.value } : x))} placeholder="Supplier" className="c-tin c-tin-show" /></div>
                  <div style={cellIn}><input value={r.dates_used} onChange={e => setRentRows(p => p.map(x => x.id === r.id ? { ...x, dates_used: e.target.value } : x))} placeholder="Dates" className="c-tin c-tin-show" /></div>
                  <div style={cellIn}><input value={r.qty} onChange={e => { const qty = e.target.value; setRentRows(p => p.map(x => { if (x.id !== r.id) return x; const c = calcRentalCharge(qty, x.rate); return { ...x, qty, charge: c == null ? x.charge : c.toFixed(2) } })) }} placeholder="1" className="c-tin c-tin-mono c-tin-show" style={{ textAlign: 'right' }} /></div>
                  <div style={cellIn}><input value={r.rate} onChange={e => { const rate = e.target.value; setRentRows(p => p.map(x => { if (x.id !== r.id) return x; const c = calcRentalCharge(x.qty, rate); return { ...x, rate, charge: c == null ? x.charge : c.toFixed(2) } })) }} placeholder="—" className="c-tin c-tin-mono c-tin-show" style={{ textAlign: 'right' }} /></div>
                  <div style={cellIn}><input value={r.charge} onChange={e => setRentRows(p => p.map(x => x.id === r.id ? { ...x, charge: e.target.value } : x))} placeholder="$0.00" className="c-tin c-tin-mono c-tin-show" style={{ textAlign: 'right' }} /></div>
                  <div style={{ ...cellS, paddingTop: 6, paddingBottom: 6, justifyContent: 'center' }}>
                    {!readOnly && <button type="button" onClick={() => setRentRows(p => p.filter(x => x.id !== r.id))} style={{ background: 'none', color: 'var(--c-fg-3)', cursor: 'pointer', fontSize: 14, lineHeight: 1, padding: 0 }}>×</button>}
                  </div>
                </div>
              ))}
              </div>
              {wide && <ScrollHints targetRef={rentBinRef} unit="rental" />}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '9px 4px 0', minWidth: isMobile ? 540 : undefined }}>
                {!readOnly ? <button type="button" onClick={() => setRentRows(p => [...p, { id: crypto.randomUUID(), qty: '', item: '', supplier: '', dates_used: '', rate: '', charge: '' }])} style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-2)', background: 'none', cursor: 'pointer', padding: 0 }}>+ Add row</button> : <span />}
                <span className="c-tnum" style={{ color: 'var(--c-fg)', fontWeight: 700, background: 'var(--c-wash2)', borderRadius: 99, padding: '5px 12px' }}>Total: ${rentTotal.toFixed(2)}</span>
              </div>
            </div>
          </div>

          {/* Desktop spacer between rentals and the money block. In the two-column
              layout the column's own gap does that job, so it collapses. */}
          <div style={{ order: ORD.spacer, display: (isMobile || wide) ? 'none' : 'block' }} />

          {/* PAYMENTS + TOTALS — the foot of the NUMBERS column, PINNED.
              The old "BOTTOM TWO COLUMNS" grid is gone. Its left half (Session
              Notes + the COD legal/signature block) is words, not numbers, and
              has moved into the words column; payments and totals belong here,
              below the rentals bin, where they never scroll away — the two bins
              above scroll, this does not. On mobile nothing moves: both halves
              are still plain stacked cards in the same order (see ORD). */}
          <div style={{ order: ORD.payments, display: 'flex', flexDirection: 'column', gap: 16, ...(isMobile ? mCard : {}) }}>
              <div>
                <SectionHeader carved title="Payments" />
                {/* COLLECT — both numbers, always, before any selection. See the
                    derivation block above (collectBase / collectCard). Equal
                    size, equal colour: never bold one and footnote the other.
                    Hidden only when the work order has nothing on it yet. */}
                {wo && collectTotals.grand > 0 && (
                  <div style={{ background: 'var(--c-wash)', borderRadius: 12, padding: '10px 12px', marginBottom: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--c-fg-3)', marginBottom: 4 }}>
                      <span>Collect</span>
                      <span>{isCodWo ? 'COD' : 'Billing'}</span>
                    </div>
                    {collectBase > 0 ? (
                      <>
                        {([
                          { key: 'cash', amt: collectBase, how: isCodWo ? <><b style={{ color: 'var(--c-fg)' }}>cash</b> · Zelle · check</> : <><b style={{ color: 'var(--c-fg)' }}>ACH</b> · wire · check — invoiced, nothing to collect at the desk</> },
                          ...(collectCard > 0 ? [{ key: 'card', amt: collectCard, how: <><b style={{ color: 'var(--c-fg)' }}>card</b> · incl. 3% fee ${(collectCard - collectBase).toFixed(2)}</> }] : []),
                        ] as { key: 'cash' | 'card'; amt: number; how: React.ReactNode }[]).map(line => {
                          const dimmed = collectPicked !== null && collectPicked !== line.key
                          const picked = collectPicked === line.key
                          return (
                            <div key={line.key} style={{ display: 'flex', alignItems: 'baseline', gap: 10, padding: '4px 6px', margin: '0 -6px', borderRadius: 9, background: picked ? 'var(--c-wash2)' : 'transparent' }}>
                              <span style={{ fontFamily: "'Archivo Black', sans-serif", fontSize: 20, letterSpacing: '-0.02em', minWidth: 100, color: dimmed ? 'var(--c-fg-3)' : (isCodWo ? 'var(--c-st-hot)' : 'var(--c-fg)') }}>
                                ${line.amt.toFixed(2)}
                              </span>
                              <span style={{ fontSize: 11, fontFamily: 'Inter', color: dimmed ? 'var(--c-fg-3)' : 'var(--c-fg-2)' }}>{line.how}</span>
                            </div>
                          )
                        })}
                      </>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, padding: '4px 0' }}>
                        <span style={{ fontFamily: "'Archivo Black', sans-serif", fontSize: 20, letterSpacing: '-0.02em', minWidth: 100, color: 'var(--c-st-booked)' }}>$0.00</span>
                        <span style={{ fontSize: 11, fontFamily: 'Inter', color: 'var(--c-fg-2)' }}>{collectUnsaved > 0 ? 'paid in full once saved' : 'paid in full'}</span>
                      </div>
                    )}
                    {/* HISTORY — fees already taken never fold into the number
                        above. A later payment (OT next week) carries its own 3%. */}
                    {collectPaidCount > 0 && (
                      <div style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-3)', marginTop: 6, paddingTop: 6, borderTop: '1px solid var(--c-wash2)' }}>
                        Collected: ${collectTotals.paid.toFixed(2)} across {collectPaidCount} payment{collectPaidCount === 1 ? '' : 's'}
                        {collectTotals.cardFees > 0 ? ` · card fees $${collectTotals.cardFees.toFixed(2)}` : ''}
                        {collectUnsaved > 0 ? ` · ${collectUnsaved} not saved yet` : ''}
                      </div>
                    )}
                  </div>
                )}
                <div>
                  {payRows.map((p, idx) => {
                    const needsLast4 = p.payment_type === 'Credit Card' || p.payment_type === 'Debit Card'
                    return (
                      /* SEED → LINE (Eli, 2026-09-24, docs/design-refs/wo-card-fee-
                         on-top.html): the small box is what the client is paying
                         toward the balance; the big number beside it is the
                         PAYMENT — what runs on the card and what's recorded.
                         "It still felt like you were typing in the number." */
                      <div key={p.id} style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 96px 24px' : (needsLast4 ? '118px 96px minmax(150px, 1.2fr) minmax(70px, 1fr) 64px 24px' : '118px 96px minmax(150px, 1.2fr) minmax(70px, 1fr) 24px'), alignItems: 'center', background: 'var(--c-wash)', borderRadius: 12, marginBottom: 6, minHeight: 46 }}>
                        <div style={cellS}>
                          <select value={p.payment_type} onChange={e => {
                            const method = e.target.value
                            // THE PICK FILLS THE AMOUNT (Collect display). Only
                            // on a row not yet saved, and only when the amount
                            // is empty or was itself pre-filled — a typed
                            // amount is the runner's and is never overwritten.
                            // The fill is the BASE (what's owed); withCardFee
                            // puts the 3% on top for a card method.
                            const fill = isUnsavedPay(p.id) && !!method && (!p.base || prefilledPayIdsRef.current.has(p.id))
                            const target = fill ? collectBaseExcluding(p.id) : 0
                            if (fill && target > 0) prefilledPayIdsRef.current.add(p.id)
                            setPayRows(prev => prev.map(x => x.id === p.id
                              ? withCardFee({ ...x, payment_type: method, last_four: '', base: fill && target > 0 ? formatCurrency(String(target)) : x.base })
                              : x))
                          }} className="c-tin c-tin-show" style={{ cursor: 'pointer' }}>
                            <option value="">— type —</option>
                            {/* The number sits next to the method, so the
                                decision and the amount are in one place. Only
                                for the row being collected now. */}
                            {PAY_TYPES.map(t => {
                              const amt = isUnsavedPay(p.id) ? collectAmountFor(t, p.id) : 0
                              return <option key={t} value={t}>{amt > 0 ? `${t} · $${amt.toFixed(2)}` : t}</option>
                            })}
                          </select>
                        </div>
                        <div style={{ ...cellIn, flexDirection: 'column', alignItems: 'stretch', gap: 1, padding: '4px 0' }}>
                          <span style={{ fontSize: 7.5, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.09em', textTransform: 'uppercase', color: 'var(--c-fg-3)', padding: '0 6px', whiteSpace: 'nowrap' }}>Toward balance</span>
                          <input value={p.base} onChange={e => { prefilledPayIdsRef.current.delete(p.id); setPayRows(prev => prev.map(x => x.id === p.id ? { ...x, base: e.target.value } : x)) }} onBlur={e => setPayRows(prev => prev.map(x => x.id === p.id ? withCardFee({ ...x, base: formatCurrency(e.target.value) }) : x))} placeholder="0.00" title="What the client is paying toward the balance" className="c-tin c-tin-mono c-tin-show" />
                        </div>
                        {/* THE PAYMENT — the line's number. Hot on a COD card
                            row (it's what the terminal runs), plain otherwise. */}
                        {/* Reads as the sum it is (Eli, 2026-09-24): seed + fee
                            = the payment. The fee sits BETWEEN, not after. */}
                        <div style={{ ...cellS, gap: 6, alignItems: 'baseline', flexWrap: 'wrap', rowGap: 0, ...(isMobile ? { gridColumn: '1 / -1', order: 3, paddingTop: 0 } : {}) }}>
                          {p.fee_amount && (
                            <span style={{ fontSize: 9.5, fontFamily: 'Inter', color: 'var(--c-fg-2)', whiteSpace: 'nowrap' }}>
                              + {p.fee_amount} fee
                              {!readOnly && (
                                <button type="button" title="Waive the card fee on this payment" onClick={() => setPayRows(prev => prev.map(x => x.id === p.id ? withFeeWaived(x) : x))} style={{ background: 'none', color: 'var(--c-fg-3)', cursor: 'pointer', fontSize: 9.5, fontFamily: 'Inter', padding: 0, marginLeft: 5, textDecoration: 'underline' }}>waive</button>
                              )}
                              <span style={{ marginLeft: 6, color: 'var(--c-fg-3)' }}>=</span>
                            </span>
                          )}
                          <span className="c-arch" style={{ fontSize: 17, letterSpacing: '-0.02em', whiteSpace: 'nowrap', color: p.amount ? (p.fee_amount ? 'var(--c-st-hot)' : 'var(--c-fg)') : 'var(--c-fg-3)', opacity: p.amount ? 1 : 0.35 }}>
                            {p.amount || '$0.00'}
                          </span>
                        </div>
                        <div style={{ ...cellIn, ...(isMobile ? { gridColumn: needsLast4 ? '1 / 2' : '1 / -1', order: 4 } : {}) }}><input value={p.memo} onChange={e => setPayRows(prev => prev.map(x => x.id === p.id ? { ...x, memo: e.target.value } : x))} placeholder="memo" className="c-tin c-tin-show" />
                          {/* THE DATE IT WAS RECORDED (Lori, 2026-10-21). payment_rows.recorded_at,
                              read-only, so a memo never has to carry the date by hand. */}
                          {p.recorded_at && <span className="c-mono" style={{ fontSize: 9.5, color: 'var(--c-fg-3)', whiteSpace: 'nowrap', marginLeft: 6 }}>{new Date(p.recorded_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>}
                        </div>
                        {needsLast4 && (
                          <div style={{ ...cellIn, ...(isMobile ? { gridColumn: '2 / -1', order: 5 } : {}) }}><input value={p.last_four} onChange={e => setPayRows(prev => prev.map(x => x.id === p.id ? { ...x, last_four: e.target.value.replace(/\D/g, '').slice(0, 4) } : x))} placeholder="last 4" maxLength={4} className="c-tin c-tin-mono c-tin-show" /></div>
                        )}
                        <div style={{ ...cellS, paddingTop: 6, paddingBottom: 6, justifyContent: 'center', ...(isMobile ? { order: 2 } : {}) }}>
                          {!readOnly && <button type="button" onClick={() => setPayRows(p2 => p2.filter(x => x.id !== p.id))} style={{ background: 'none', color: 'var(--c-fg-3)', cursor: 'pointer', fontSize: 14, lineHeight: 1, padding: 0 }}>×</button>}
                        </div>
                        {/* The card-amount catch (2026-10-06) — see payRowWarning.
                            Inside the row's own box, full width, last. */}
                        {(() => {
                          const w = payRowWarning(p)
                          if (!w) return null
                          return (
                            <div style={{ gridColumn: '1 / -1', order: 9, padding: '0 12px 8px', fontSize: 10.5, fontFamily: 'Inter', lineHeight: 1.45, color: 'var(--c-st-hot)' }}>
                              {w.text}
                              {!readOnly && w.fix != null && (
                                <button
                                  type="button"
                                  onClick={() => { const v = w.fix as number; prefilledPayIdsRef.current.delete(p.id); setPayRows(prev => prev.map(x => x.id === p.id ? withCardFee({ ...x, base: formatCurrency(String(v)) }) : x)) }}
                                  style={{ background: 'none', color: 'var(--c-fg)', cursor: 'pointer', fontSize: 10.5, fontFamily: 'Inter', fontWeight: 700, padding: 0, marginLeft: 8, textDecoration: 'underline', whiteSpace: 'nowrap' }}
                                >Use {formatCurrency(String(w.fix))}</button>
                              )}
                            </div>
                          )
                        })()}
                      </div>
                    )
                  })}
                  <div style={{ padding: '9px 4px 0' }}>
                    {!readOnly && <button type="button" onClick={() => setPayRows(p => [...p, { id: crypto.randomUUID(), payment_type: '', amount: '', memo: '', last_four: '', fee_amount: '', base: '' }])} style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-2)', background: 'none', cursor: 'pointer', padding: 0 }}>+ Add payment</button>}
                  </div>
                </div>
              </div>
              {/* Totals block */}
              <div style={{ borderRadius: 12, overflow: 'hidden', background: 'var(--c-wash)', padding: '0 6px 6px' }}>
                {[
                  { label: 'Studio Total', value: stTotal, color: 'var(--c-fg)', bold: false },
                  ...(engTotal > 0 ? [{ label: 'Eng Total', value: engTotal, color: 'var(--c-fg)', bold: false }] : []),
                  { label: 'Rentals Total', value: rentTotal, color: 'var(--c-fg)', bold: false },
                  // Food: receipts + service fee, shown only when there is any.
                  ...(woTotals.food > 0 ? [{ label: `Food (receipts + ${foodPct}% fee)`, value: woTotals.food, color: 'var(--c-fg)', bold: false }] : []),
                  // The pre-discount figure, shown ONLY when something is being
                  // discounted. Without a discount it just restates Grand Total
                  // one line up, and a total that appears twice is a total
                  // people stop reading.
                  ...(woTotals.discount > 0
                    ? [{ label: 'Subtotal', value: woTotals.subtotal, color: 'var(--c-fg-2)', bold: false }]
                    : []),
                ].map(({ label, value, color, bold }) => (
                  <div key={label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 14px' }}>
                    <span style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-2)' }}>{label}</span>
                    <span style={{ fontSize: bold ? 13 : 11, fontFamily: 'Inter', color, fontWeight: bold ? 700 : 400 }}>${value.toFixed(2)}</span>
                  </div>
                ))}

                {/* ── DISCOUNT (Eli, 2026-09-10 — cancellation kill fees) ──────
                    OPTION A from docs/design-refs/wo-cancellation-discount-
                    options.html: an ALWAYS-VISIBLE line, not a "+ Discount"
                    button. B was rejected because it hides the control exactly
                    where it is needed — on a cancelled session — and a kill fee
                    nobody remembers is a kill fee nobody invoices.

                    NO 50% PRE-FILL, though it was offered (Eli: "no we will do
                    it because we have 100% billed sometimes"). A default that
                    silently halves a session somebody meant to bill in full is
                    worse than typing two characters.

                    Runner never sees it: discounting is an office act, same as
                    every other number on this panel. */}
                {!runner && (
                  <div style={{ padding: '8px 14px', borderTop: '1px solid var(--c-wash2)', borderBottom: '1px solid var(--c-wash2)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-2)', flexShrink: 0 }}>Discount</span>
                      {readOnly ? (
                        <span style={{ fontSize: 11, fontFamily: 'Inter', color: 'var(--c-fg-3)' }}>
                          {woTotals.discount > 0 ? (wo.discount_label || 'Discount') : 'None'}
                        </span>
                      ) : (
                        <>
                          {/* %/$ — the same two-state toggle shape as the row
                              Day/Hr control, so it reads as the same kind of
                              thing. Switching kind keeps the number: going
                              50% → $50 is a thing someone does on purpose. */}
                          <span style={{ display: 'inline-flex', borderRadius: 99, overflow: 'hidden', background: 'var(--c-wash2)', flexShrink: 0 }}>
                            {(['pct', 'amt'] as const).map(k => (
                              <button
                                key={k}
                                type="button"
                                className="c-x"
                                onClick={() => {
                                  setDirtyFields(prev => new Set(prev).add('discount_kind'))
                                  setWo(w => w ? { ...w, discount_kind: w.discount_kind === k ? null : k } : w)
                                }}
                                style={{
                                  padding: '3px 10px', fontSize: 10, fontFamily: 'Inter', fontWeight: 700,
                                  background: wo.discount_kind === k ? 'var(--c-fg)' : 'transparent',
                                  color: wo.discount_kind === k ? 'var(--c-bg)' : 'var(--c-fg-2)',
                                  cursor: 'pointer', boxShadow: 'none', borderRadius: 0, opacity: 1,
                                }}
                              >{k === 'pct' ? '%' : '$'}</button>
                            ))}
                          </span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={wo.discount_value}
                            placeholder={wo.discount_kind === 'amt' ? '0.00' : '0'}
                            onChange={e => {
                              setDirtyFields(prev => new Set(prev).add('discount_value'))
                              setWo(w => w ? { ...w, discount_value: e.target.value } : w)
                            }}
                            className="c-input c-inset2"
                            style={{ width: 74, fontFamily: "'DM Mono', ui-monospace, monospace", fontSize: 12 }}
                          />
                          <input
                            type="text"
                            value={wo.discount_label}
                            // The client reads this on the invoice, so it says
                            // what it is. Blank is legal; the total still moves.
                            placeholder={sessionIsCancelled ? 'Cancellation — kill fee' : 'Reason on the invoice'}
                            onChange={e => {
                              setDirtyFields(prev => new Set(prev).add('discount_label'))
                              setWo(w => w ? { ...w, discount_label: e.target.value } : w)
                            }}
                            className="c-input c-inset2"
                            style={{ flex: 1, minWidth: 120, fontSize: 11 }}
                          />
                        </>
                      )}
                      <span style={{ marginLeft: 'auto', fontSize: 11, fontFamily: 'Inter', color: woTotals.discount > 0 ? 'var(--c-st-hot)' : 'var(--c-fg-3)', fontWeight: woTotals.discount > 0 ? 700 : 400 }}>
                        {woTotals.discount > 0 ? `−$${woTotals.discount.toFixed(2)}` : '—'}
                      </span>
                    </div>
                    {/* The cancelled session that nobody has priced yet. Says it
                        once, quietly, and only where it is actionable. */}
                    {sessionIsCancelled && woTotals.discount === 0 && !readOnly && (
                      <div style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-st-warm)', marginTop: 6, lineHeight: 1.45 }}>
                        Cancelled session, billing in full. Add a discount if this is a kill fee.
                      </div>
                    )}
                  </div>
                )}

                {[
                  // 3% surcharge on Credit/Debit payments (COD only) — a real
                  // charge, so it joins Grand Total. NOT reduced by the
                  // discount: a card fee attaches to a PAYMENT, not to the
                  // invoice (Eli, 2026-09-10 — "people pay in different
                  // increments, and also OT after the fact").
                  ...(cardFeesTotal > 0 ? [{ label: 'Card Fees (3%)', value: cardFeesTotal, color: 'var(--c-fg)', bold: false }] : []),
                  { label: 'Grand Total', value: grandTotal, color: 'var(--c-fg)', bold: true },
                  { label: 'Total Paid', value: totalPaid, color: 'var(--c-st-booked)', bold: false },
                  // Hot balance is COD-only (Eli 2026-08-24) — red = collect
                  // at the desk. A billing session's open balance shows plain.
                  { label: 'Balance Due', value: balanceDue, color: balanceDue > 0 ? (wo.payment_status === 'COD' ? 'var(--c-st-hot)' : 'var(--c-fg)') : 'var(--c-st-booked)', bold: true },
                  // "If paying by card (incl. 3%)" used to sit here, small,
                  // under a bold Balance Due. That is the display that cost
                  // the studio 3% (2026-09-14): the runner acted on the bold
                  // number. Both amounts now live in the COLLECT block at the
                  // top of Payments, equal weight — do not re-add a card line
                  // here.
                ].map(({ label, value, color, bold }) => (
                  <div key={label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 14px' }}>
                    <span style={{ fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-2)' }}>{label}</span>
                    <span style={{ fontSize: bold ? 13 : 11, fontFamily: 'Inter', color, fontWeight: bold ? 700 : 400 }}>${value.toFixed(2)}</span>
                  </div>
                ))}
              </div>
          </div>

          {/* COMPLETE WO — mobile secondary action (the footer is Cancel/Save only
              on mobile; the footer Complete button is hidden there). */}
          {/* MOBILE TWIN OF THE FOOTER'S COMPLETE BUTTON. It must behave
              IDENTICALLY to the desktop one (fix, 2026-08-13): it still offered
              "Re-open WO", which v1.9.0 deliberately removed on desktop when the
              billing hub took over the invoice lifecycle. Re-opening was an undo
              for a state nothing reads any more, and here it sat as the single
              full-width button on the phone — the easiest control on the screen
              to hit by accident. Now, once completed, it saves and closes and
              greys out until something actually changes. */}
          {/* COMPLETE WO NEVER APPEARS ON A RUNNER SURFACE (spec §15) —
              completing is the admin act that starts the billing pipeline.
              The runner's terminal act is the Submit footer below. */}
          {isMobile && !readOnly && !runner && (
            <button
              onClick={() => handleComplete()}
              disabled={completing || saving}
              className={`c-control c-block ${isCompleted ? 'c-soft c-raised' : 'c-pill c-fill-booked c-raised-chip'}`}
              style={{ order: ORD.mobileComplete, minHeight: 48, justifyContent: 'center', cursor: (completing || saving) ? 'default' : 'pointer', opacity: (completing || saving) ? 0.4 : 1 }}
              title={isCompleted ? 'Reopen this work order' : undefined}
            >
              {completing ? (isCompleted ? 'Reopening…' : 'Completing…') : isCompleted ? 'Reopen WO' : 'Complete WO'}
            </button>
          )}
          </div>
          )}{/* ══ end NUMBERS column ══ */}

          </div>{/* ══ end two-column layout ══ */}

        </div>{/* end body */}

        {/* ── DAY SHEET · FINAL (Eli rulings 2026-08-16; mock
            docs/design-refs/runner-wo-day-sheet-final.html — layout B).
            · Pair blocks: the studio and each staffer get the SAME shape —
              name + hours chip, then two big time wells (type or ▾ pick).
            · The AGREED window sits under the date; OT is a DESIGNATION —
              derived from the clock as time beyond the agreement, never
              typed by a runner (admin can still override in list view).
              No "pre-approved" language — dropped by ruling.
            · SWIPE left/right (or the ‹ › chevrons) moves between days for
              reference; the only edit lock is admin approval.
            · Billing splits "Agreed" from "Beyond the agreement" and gives
              the staff RATE a home — office types it, runner reads it.
            Rendered OUTSIDE the scrollable body (iOS fixed-in-scroller bug). */}
        {/* WO HISTORY (Eli, 2026-09-01 — options A + C of wo-history-options).
            `current` is built fresh on open so the compare's "Now" side always
            reflects unsaved edits too — you compare against what you see. */}
        {histOpen && resolvedWoId && (
          <WoHistoryModal
            woId={resolvedWoId}
            title={`${wo.wo_number || 'WO'} · ${[wo.label || wo.client, wo.artist].filter(Boolean).join(' — ')}`}
            current={buildWoSnapshot(wo as unknown as Record<string, unknown>, stRows, booking.location)}
            onClose={() => setHistOpen(false)}
          />
        )}

        {/* ── ADD DATES: pick the days and the room BEFORE the rows exist ────
            Eli, 2026-09-09: "we just need to be able to add dates to a session.
            one day multidays whatever, and the way you do that is through
            either the seed row or the add studio time. just a simple interface
            through the ones we already have, and it adds it to the cal via a
            continuous block, if its apart of a block."

            So: three fields, all of them controls this screen already uses —
            two native date inputs and the venue|letter room select. NOT a new
            card design (Eli, same day: "keep the same card design"); you land
            in the day card that already exists, where times, rate and the
            1ST/2ND staff line are edited exactly as on every other day.

            Times and rate are inherited from the last day and are one tap away
            in the sheet. Asking for them here would rebuild the day card inside
            a modal, which is the thing not to do — and the Seed panel is
            already the tool for setting them across a fresh range. */}
        {newDay !== null && (() => {
          const end = newDay.end && newDay.end >= newDay.date ? newDay.end : newDay.date
          // What will ACTUALLY be created, computed the same way confirmAddDay
          // computes it — days this room already has are skipped. Shown before
          // the click so "Add 3 days" is a promise, not a surprise.
          let span: string[] = []
          let rangeErr = ''
          try { span = dateRange(newDay.date, end) } catch (e: any) { rangeErr = e?.message || '' }
          const existing = new Set(stRows
            .filter(r => !!r.studio && toStudioLetter(r.studio) === newDay.letter)
            .map(r => r.date || ''))
          const fresh = span.filter(d => !existing.has(d))
          const skipped = span.length - fresh.length
          // Does this add TOUCH an existing run in the same room? If so the
          // projection extends that run and the calendar keeps one bar — which
          // is the behaviour Eli asked to be sure of, so the screen says it.
          const joins = fresh.some(d => {
            const prev = new Date(d + 'T12:00:00'); prev.setDate(prev.getDate() - 1)
            const nxt = new Date(d + 'T12:00:00'); nxt.setDate(nxt.getDate() + 1)
            return existing.has(prev.toISOString().slice(0, 10))
              || existing.has(nxt.toISOString().slice(0, 10))
          })
          const canAdd = !!newDay.date && !!newDay.letter && !rangeErr && fresh.length > 0
          return (
            <div
              onClick={() => setNewDay(null)}
              style={{
                position: 'fixed', inset: 0, zIndex: 10031, background: 'rgba(0,0,0,0.45)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24,
                ...(isMobile ? { height: '100dvh' } : {}),
              }}
            >
              <div
                onClick={e => e.stopPropagation()}
                style={{ width: 'min(400px, 94vw)', background: 'var(--c-bg)', borderRadius: 22, padding: '16px 18px', boxShadow: 'var(--c-softsh)', boxSizing: 'border-box' }}
              >
                <div className="c-arch" style={{ fontSize: 16, marginBottom: 2 }}>Add dates</div>
                <div style={{ fontSize: 10.5, fontFamily: 'Inter', color: 'var(--c-fg-3)', marginBottom: 12 }}>
                  One day or a run of them. Times, rate and staff carry over from the last day —
                  change them on the card.
                </div>

                {/* Two date fields side by side, the same shape as the Seed
                    panel's Start date / End date. Leaving End alone is one day. */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <span style={metaLabel}>First day</span>
                    <input
                      type="date"
                      value={newDay.date}
                      onChange={e => setNewDay(d => {
                        if (!d) return d
                        const v = e.target.value
                        // Drag the end along with the start while they match, so
                        // the common single-day case never needs the second field.
                        return { ...d, date: v, end: d.end === d.date || d.end < v ? v : d.end, err: '' }
                      })}
                      className="c-input c-inset2"
                    />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <span style={metaLabel}>Last day</span>
                    <input
                      type="date"
                      value={newDay.end}
                      min={newDay.date}
                      onChange={e => setNewDay(d => (d ? { ...d, end: e.target.value, err: '' } : d))}
                      className="c-input c-inset2"
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <span style={metaLabel}>Studio</span>
                  {/* Same `venue|letter` select as the Seed panel and the row
                      cell — every room at every venue, values are LETTERS. A
                      room is never typed (CLAUDE.md, WO-1140). */}
                  <select
                    value={`${newDay.venue}|${newDay.letter}`}
                    onChange={e => {
                      const [loc, room] = e.target.value.split('|')
                      setNewDay(d => (d ? { ...d, venue: loc, letter: room, err: '' } : d))
                    }}
                    className="c-input c-inset2"
                  >
                    <option value="|">—</option>
                    {/* A room the rows already use that no venue matches (a
                        legacy hand-typed value) stays pickable rather than
                        vanishing from the list mid-session. */}
                    {newDay.letter && !STUDIO_LOCATIONS.some(l =>
                      l.name === newDay.venue && l.rooms.some(r => toStudioLetter(r) === newDay.letter))
                      && (
                        <option value={`${newDay.venue}|${newDay.letter}`}>
                          {roomCode(newDay.letter, newDay.venue) || newDay.letter}
                        </option>
                      )}
                    {STUDIO_LOCATIONS.map(l => l.rooms.map(room => {
                      const letter = toStudioLetter(room)
                      return <option key={`${l.name}|${letter}`} value={`${l.name}|${letter}`}>{STUDIO_SHORT[l.name] ?? l.name} {letter}</option>
                    }))}
                  </select>
                </div>

                {/* WHAT THIS WILL DO, in one line, before you commit to it.
                    The continuous-block promise is the part Eli asked about, so
                    it is stated rather than left to be discovered on the
                    calendar afterwards. */}
                <div style={{ fontSize: 10.5, fontFamily: 'Inter', lineHeight: 1.5, marginTop: 10, color: 'var(--c-fg-2)' }}>
                  {rangeErr || newDay.err ? (
                    <span style={{ color: 'var(--c-st-hot)' }}>{rangeErr || newDay.err}</span>
                  ) : fresh.length === 0 ? (
                    <span style={{ color: 'var(--c-st-warm)' }}>
                      That room already has {span.length === 1 ? 'that day' : 'every one of those days'}.
                    </span>
                  ) : (
                    <>
                      Adds <b style={{ color: 'var(--c-fg)' }}>{fresh.length} day{fresh.length === 1 ? '' : 's'}</b>
                      {/* THE RATE IS NAMED BEFORE YOU PRESS. Same room as the last
                          row → its rate carries over; a different room → its own
                          rack from room_rates, or "rate?" if the table has none. */}
                      {(() => {
                        const lastRoom = [...stRows].reverse().find(r => !!r.studio)
                        const same = !lastRoom || lastRoom.studio === newDay.letter
                        if (same) return null
                        const t = dayRateFor(roomRates, newDay.venue, newDay.letter)
                        return t
                          ? <> · {roomCode(newDay.letter, newDay.venue)} at <b style={{ color: 'var(--c-fg)' }}>${t.toLocaleString('en-US')}/day</b></>
                          : <> · <span style={{ color: 'var(--c-st-warm)' }}>no rate on file for {roomCode(newDay.letter, newDay.venue)} — set it on the card</span></>
                      })()}
                      {skipped > 0 && <> · {skipped} already there, skipped</>}
                      {joins
                        ? <> · joins the existing run — <b style={{ color: 'var(--c-st-booked)' }}>one block</b> on the calendar</>
                        : <> · <span style={{ color: 'var(--c-fg-3)' }}>separate from the other days, so its own block</span></>}
                    </>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
                  <button
                    type="button"
                    className="c-x"
                    onClick={() => setNewDay(null)}
                    style={{ fontSize: 11, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-fg-2)', background: 'var(--c-wash2)', borderRadius: 99, padding: '6px 14px', cursor: 'pointer', opacity: 1, boxShadow: 'none' }}
                  >Cancel</button>
                  <button
                    type="button"
                    className="c-x"
                    disabled={!canAdd}
                    onClick={confirmAddDay}
                    style={{
                      fontSize: 11, fontFamily: 'Inter', fontWeight: 800, color: 'var(--c-chip-ink)',
                      background: 'var(--c-st-booked)', borderRadius: 99, padding: '6px 16px',
                      cursor: canAdd ? 'pointer' : 'default',
                      opacity: canAdd ? 1 : 0.4, boxShadow: 'none',
                    }}
                  >{fresh.length > 1 ? `Add ${fresh.length} days` : 'Add day'}</button>
                </div>
              </div>
            </div>
          )
        })()}

        {daySheetDate !== null && (() => {
          const allDates = Array.from(new Set(stRows.filter(r => r.date).map(r => r.date))).sort()
          const dayIdx = allDates.indexOf(daySheetDate)
          const goDay = (dir: number) => {
            const next = allDates[dayIdx + dir]
            if (next) { setDaySheetDate(next); setOpenNoteKey(null); setTimeDDKey(null) }
          }
          const sheetRows = stRows.filter(r => (r.date || '') === daySheetDate)
          const sheetStudioRows = sheetRows.filter(r => r.studio !== '')
          // Same rule as the card (2026-08-20): the slot exists whether or not
          // anyone is in it, so a day can be staffed from the day sheet.
          const sheetStaffRows = sheetRows.filter(r => r.eng_visible !== false)
          const dayLocked = runner && sheetRows.length > 0 && sheetRows.every(r => r.admin_locked)
          const isDayRate = sheetStudioRows.some(r => r.row_rate_type === 'day')
          // READS THE ROW NOW. This was the literal string '12h lockout' and
          // said so on a 9-hour day and a 4-hour event alike (WO-1076).
          const agreedLabel = isDayRate
            ? `${includedHoursFor(sheetStudioRows.find(r => r.row_rate_type === 'day') ?? { included_hours: '' })}h included`
            : (booking.from_time && booking.to_time) ? `${booking.from_time} – ${booking.to_time}` : null
          const fldK: React.CSSProperties = { fontSize: 8.5, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--c-fg-3)' }
          const hrsChip: React.CSSProperties = { fontFamily: 'DM Mono, ui-monospace, monospace', fontSize: 12, fontWeight: 700, color: 'var(--c-fg-2)', background: 'var(--c-wash2)', borderRadius: 99, padding: '4px 11px', whiteSpace: 'nowrap' }
          const engChargeFor = (r: StRow) => {
            const rate = parseFloat((r.eng_rate ?? '').replace(/[^0-9.]/g, '')) || 0
            const hrs = calcHours(r.eng_from_time || r.from_time, r.eng_to_time || r.to_time)
            return hrs != null && hrs > 0 && rate > 0 ? hrs * rate : 0
          }
          const otHrsDay = sheetRows.reduce((a, r) => a + (parseFloat(r.ot_hours || '0') || 0), 0)
          const otChargeDay = sheetRows.reduce((a, r) => a + (r.ot_charge ?? 0), 0)
          const agreedCharge = sheetRows.reduce((a, r) => a + (r.charge ?? 0), 0) + sheetStaffRows.reduce((a, r) => a + engChargeFor(r), 0)
          const sheetTotal = agreedCharge + otChargeDay
          const closeSheet = () => { setDaySheetDate(null); setOpenNoteKey(null); setTimeDDKey(null); setSheetStatusOpen(false) }
          // One big time well: type into it (TimeInput smart-parse) or open the
          // half-hour preset list with the ▾.
          const timeWell = (r: StRow, field: 'from_time' | 'to_time' | 'eng_from_time' | 'eng_to_time' | 'actual_from_time' | 'actual_to_time', label: string, value: string, dashed = false) => {
            const key = `${r.id}|${field}`
            return (
              <div style={{ flex: 1, minWidth: 0, position: 'relative' }}>
                {/* Dashed = the ACTUAL times (internal record, never money,
                    never on the client PDF) — a different skin so they can
                    never be mistaken for the billed pair above them. */}
                <div style={{ ...(dashed ? { background: 'transparent', border: '1.5px dashed var(--c-wash2)' } : { background: 'var(--c-wash2)' }), borderRadius: 12, padding: '7px 8px 7px 14px', display: 'flex', alignItems: 'center', gap: 4 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ ...fldK, fontSize: 8, marginBottom: 1 }}>{label}</div>
                    <TimeInput value={value} onChange={v => updateStRow(r.id, { [field]: v } as Partial<StRow>)} className="c-tin c-tin-mono" style={{ fontSize: 17, fontWeight: 600, padding: 0, minHeight: 30 }} />
                  </div>
                  {/* tabIndex -1 (Eli, 2026-08-20): tabbing from Start landed
                      on this picker before End, so entering times took two
                      tabs per field. It stays fully clickable — it is just out
                      of the keyboard's path, which is what you want for a
                      shortcut that duplicates something you can type. */}
                  <button type="button" tabIndex={-1} onClick={e => { e.stopPropagation(); setTimeDDKey(timeDDKey === key ? null : key) }} style={{ fontSize: 11, color: 'var(--c-fg-3)', background: 'none', cursor: 'pointer', padding: '8px 6px', flexShrink: 0 }}>
                    {timeDDKey === key ? '▴' : '▾'}
                  </button>
                </div>
                {timeDDKey === key && (() => {
                  // Open ON the shown time (nearest half-hour) — starting at
                  // 12:00 AM meant a long scroll and AM-for-PM mistakes
                  // (Eli, 2026-08-16).
                  const curMins = timeToMins(value)
                  let nearest = -1
                  if (curMins != null) {
                    let best = Infinity
                    TIME_OPTS.forEach((t, i) => {
                      const m = timeToMins(t)
                      if (m != null && Math.abs(m - curMins) < best) { best = Math.abs(m - curMins); nearest = i }
                    })
                  }
                  return (
                  <>
                    <div style={{ position: 'fixed', inset: 0, zIndex: 4 }} onClick={() => setTimeDDKey(null)} />
                    <div
                      ref={el => { if (el && nearest >= 0) { const sel = el.children[nearest] as HTMLElement | undefined; if (sel) el.scrollTop = Math.max(0, sel.offsetTop - 78) } }}
                      style={{ position: 'absolute', top: '100%', left: 0, right: 0, marginTop: 4, zIndex: 5, background: 'var(--c-bg)', borderRadius: 12, boxShadow: '0 8px 26px rgba(0,0,0,0.4)', maxHeight: 200, overflowY: 'auto', WebkitOverflowScrolling: 'touch', overscrollBehavior: 'contain' }}>
                      {TIME_OPTS.map((t, i) => (
                        <div key={t} onClick={() => { updateStRow(r.id, { [field]: t } as Partial<StRow>); setTimeDDKey(null) }}
                          style={{ padding: '10px 16px', fontFamily: 'DM Mono, ui-monospace, monospace', fontSize: 13, cursor: 'pointer', color: i === nearest ? 'var(--c-fg)' : 'var(--c-fg-2)', fontWeight: i === nearest ? 700 : 400, background: i === nearest ? 'var(--c-wash2)' : 'transparent' }}>
                          {t}
                        </div>
                      ))}
                    </div>
                  </>
                  )
                })()}
              </div>
            )
          }
          return (
            <div
              onClick={closeSheet}
              style={{
                position: 'fixed', inset: 0, zIndex: 10030, background: 'rgba(0,0,0,0.45)',
                // 100dvh on phones (2026-09-03): `inset: 0` measures the LARGE
                // viewport on iOS, so a bottom-anchored sheet inside it ends
                // under the home indicator and its footer reads as cut off.
                // dvh is the viewport as it is right now.
                ...(isMobile ? { height: '100dvh' } : {}),
                // DESKTOP: the sheet is a CENTERED CARD, not a bottom sheet
                // (Eli, 2026-08-17 — the phone sheet rendered full-bleed under
                // the rail on admin desktop and looked broken).
                ...(isMobile ? {} : { display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }),
              }}
            >
              <div
                onClick={e => e.stopPropagation()}
                onTouchStart={e => { sheetTouchX.current = e.touches[0].clientX }}
                onTouchEnd={e => {
                  const sx = sheetTouchX.current
                  sheetTouchX.current = null
                  if (sx == null || timeDDKey) return
                  const dx = e.changedTouches[0].clientX - sx
                  if (Math.abs(dx) > 64) goDay(dx < 0 ? 1 : -1)
                }}
                style={isMobile
                  ? { position: 'absolute', left: 0, right: 0, bottom: 0, background: 'var(--c-bg)', borderRadius: '22px 22px 0 0', padding: '12px 16px calc(22px + env(safe-area-inset-bottom))', maxHeight: '86dvh', display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }
                  : { width: 'min(620px, 94vw)', maxHeight: '82vh', background: 'var(--c-bg)', borderRadius: 22, padding: '14px 18px 16px', display: 'flex', flexDirection: 'column', boxSizing: 'border-box', boxShadow: 'var(--c-softsh)' }}
              >
                {isMobile && <div style={{ width: 36, height: 4, borderRadius: 99, background: 'var(--c-wash2)', margin: '0 auto 10px', flexShrink: 0 }} />}
                {/* ONE LINE (Eli, 2026-09-24; mock docs/design-refs/wo-sheet-header-
                    options.html, option B): ‹ date › · room · "3 of 9" on the left,
                    the day's state — NOT SUBMITTED + the status dropdown — pinned
                    right. The three-segment status pill lived in this row (v1.36)
                    and folded "3 of 9" into a column and crushed the room code. */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, flexWrap: 'wrap' }} onClick={() => sheetStatusOpen && setSheetStatusOpen(false)}>
                  <span className="c-arch" style={{ fontSize: 17, display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    {/* ‹ › step BETWEEN the WO's days — only drawn when there
                        are days to step between (they read as dead otherwise).
                        The date itself is the chip: − / + / picker. */}
                    {allDates.length > 1 && (
                      <button type="button" disabled={dayIdx <= 0} onClick={() => goDay(-1)} aria-label="Previous day of this work order" style={{ width: 30, height: 30, borderRadius: 99, fontSize: 15, color: 'var(--c-fg-2)', background: 'var(--c-wash)', border: 'none', cursor: dayIdx > 0 ? 'pointer' : 'default', opacity: dayIdx > 0 ? 1 : 0.3, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>‹</button>
                    )}
                    {renderDateChip(daySheetDate, dayLocked, 'sheet')}
                    {allDates.length > 1 && (
                      <button type="button" disabled={dayIdx >= allDates.length - 1} onClick={() => goDay(1)} aria-label="Next day of this work order" style={{ width: 30, height: 30, borderRadius: 99, fontSize: 15, color: 'var(--c-fg-2)', background: 'var(--c-wash)', border: 'none', cursor: dayIdx < allDates.length - 1 ? 'pointer' : 'default', opacity: dayIdx < allDates.length - 1 ? 1 : 0.3, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>›</button>
                    )}
                  </span>
                  <span style={{ ...fldK, whiteSpace: 'nowrap' }}>
                    {Array.from(new Set(sheetStudioRows.map(r => roomCode(toStudioLetter(r.studio), r.location || booking.location)).filter(Boolean))).join(' · ')}
                  </span>
                  {allDates.length > 1 && <span style={{ fontSize: 9, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--c-fg-3)', whiteSpace: 'nowrap' }}>· {dayIdx + 1} of {allDates.length}</span>}
                  <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                    {dayStateTag(sheetRows, daySheetDate, true)}
                    {dayStatusDropdown(daySheetDate)}
                  </span>
                </div>
                <div style={{ fontSize: 10.5, fontFamily: 'Inter', color: 'var(--c-fg-3)', margin: '2px 0 10px', flexShrink: 0 }}>
                  {agreedLabel && <>Agreed with client: <b style={{ color: 'var(--c-fg-2)', fontWeight: 700 }}>{agreedLabel}</b></>}
                  {dayLocked && <span style={{ marginLeft: agreedLabel ? 8 : 0 }}>🔒 Approved by the office — view only</span>}
                </div>

                <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', WebkitOverflowScrolling: 'touch', overscrollBehavior: 'contain' }}>

                  {/* Studio pair block */}
                  {sheetStudioRows.map(r => {
                    const rowLocked = runner && r.admin_locked
                    const rowHrs = r.total_hours ?? calcHours(r.from_time, r.to_time)
                    return (
                      <div key={r.id + '-sheet'} style={{ background: 'var(--c-wash)', borderRadius: 14, padding: '11px 12px', marginBottom: 9, pointerEvents: rowLocked ? 'none' : undefined, opacity: rowLocked ? 0.62 : 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                          {/* THE ROOM IS EDITABLE HERE TOO (Eli, 2026-09-01: "when
                              we made the cards we did not include the function to
                              change the studio within the card like you can on the
                              line view"). Same select, same options, same write as
                              the list view's Studio cell — venue + room pairs, with
                              the never-a-bare-letter fallback (ruling 2026-08-13) —
                              so the two views cannot disagree about what changing a
                              room means. Same precedent as the ✎ date fix above:
                              the card's editing surface is the day sheet. */}
                          {readOnly ? (
                            <span className="c-arch" style={{ fontSize: 13 }}>{toStudioLetter(r.studio) ? `STUDIO ${toStudioLetter(r.studio)}` : 'STUDIO'}</span>
                          ) : (
                            <select
                              value={`${r.location || booking.location || ''}|${toStudioLetter(r.studio)}`}
                              onChange={e => {
                                const [loc, room] = e.target.value.split('|')
                                updateStRow(r.id, { location: loc === (booking.location || '') ? '' : loc, studio: room, ...rateFillFor(r, loc, room) })
                              }}
                              className="c-tin c-arch"
                              style={{ fontSize: 13, padding: '2px 4px', width: 'auto', cursor: 'pointer' }}
                            >
                              {!STUDIO_LOCATIONS.some(l => l.name === (r.location || booking.location)) && (
                                <option value={`${r.location || booking.location || ''}|${toStudioLetter(r.studio)}`}>{roomCode(toStudioLetter(r.studio), r.location || booking.location) || toStudioLetter(r.studio) || '—'}</option>
                              )}
                              {STUDIO_LOCATIONS.map(l => l.rooms.map(room => {
                                const letter = toStudioLetter(room)
                                return <option key={`${l.name}|${letter}`} value={`${l.name}|${letter}`}>{STUDIO_SHORT[l.name] ?? l.name} {letter}</option>
                              }))}
                            </select>
                          )}
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                            <span style={hrsChip}>{rowHrs != null ? `${rowHrs}h` : '—'}</span>
                            {/* DELETE THIS ROW (Eli, 2026-11-11): a room/time
                                line on a day comes off on its own, two-step,
                                the same deleteStRow the table uses. Office
                                only; never the last room on the day (that is
                                "delete day", on the card). */}
                            {!readOnly && !runner && !rowLocked && sheetStudioRows.length > 1 && (
                              confirmDeleteRowId === r.id ? (
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                  <span style={{ fontSize: 9.5, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-fg-2)' }}>Delete row?</span>
                                  <button type="button" className="c-x" onClick={() => { deleteStRow(r.id); setConfirmDeleteRowId(null) }} style={{ fontSize: 9.5, fontFamily: 'Inter', fontWeight: 800, color: 'var(--c-st-hot)', boxShadow: 'none' }}>Yes</button>
                                  <button type="button" className="c-x" onClick={() => setConfirmDeleteRowId(null)} style={{ fontSize: 9.5, fontFamily: 'Inter', fontWeight: 700, boxShadow: 'none' }}>No</button>
                                </span>
                              ) : (
                                <button type="button" className="c-x" aria-label="Delete this row" onClick={() => setConfirmDeleteRowId(r.id)} style={{ fontSize: 10, fontFamily: 'Inter', fontWeight: 800, color: 'var(--c-st-hot)', boxShadow: 'none', opacity: 0.8 }}>× delete row</button>
                              )
                            )}
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'stretch' }}>
                          {timeWell(r, 'from_time', 'Start', r.from_time)}
                          {timeWell(r, 'to_time', 'End', r.to_time)}
                          {/* TIMES TBD (Eli, 2026-09-18: "a TBD button for times
                              for days that are tentative where we don't know
                              yet"). An explicit not-decided, as opposed to a
                              blank someone forgot. Tapping clears the times and
                              marks the day; typing a time un-marks it. Shown on
                              confirmed days too (Eli, 2026-09-23 — the confirm
                              guard no longer refuses TBD; a chip is a decision,
                              a blank is an oversight). Lockouts never: their
                              times are runner-entered live. Office only. */}
                          {!runner && !readOnly && wo.session_status !== 'lockout' && (
                            <button
                              type="button"
                              onClick={() => updateStRow(r.id, r.times_tbd ? { times_tbd: false } : { times_tbd: true, from_time: '', to_time: '' })}
                              title={r.times_tbd ? 'Times marked TBD — tap to clear, or just type a time' : 'Times not decided yet'}
                              style={{
                                flexShrink: 0, alignSelf: 'center', borderRadius: 99, padding: '6px 10px', cursor: 'pointer', font: 'inherit',
                                fontSize: 9, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase',
                                background: r.times_tbd ? 'var(--c-st-warm)' : 'var(--c-wash2)',
                                color: r.times_tbd ? 'var(--c-chip-ink)' : 'var(--c-fg-2)',
                                border: r.times_tbd ? '1px solid transparent' : '1px dashed var(--c-fg-3)',
                              }}
                            >TBD</button>
                          )}
                        </div>
                        {/* ACTUAL vs BILLED (Eli, 2026-09-01): when the client
                            really arrived and left. Typed, same smart-parse +
                            preset wells as everything else, DASHED so they can
                            never read as the billed pair. INTERNAL ONLY — no
                            money math reads these, they never print on the
                            client work order, and the line below restates the
                            law where the runner is standing. */}
                        <div className="c-label" style={{ margin: '9px 0 5px', fontSize: 8, display: 'flex', alignItems: 'baseline', gap: 6 }}>
                          Client actually here
                          <span style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 400, opacity: 0.7 }}>· billed stays as booked</span>
                        </div>
                        <div style={{ display: 'flex', gap: 8 }}>
                          {timeWell(r, 'actual_from_time', 'Arrived', r.actual_from_time, true)}
                          {timeWell(r, 'actual_to_time', 'Left', r.actual_to_time, true)}
                          {/* NO SHOW (Eli, 2026-10-05: "only right beside the
                              actual arrival times"). The third answer to "when
                              were they here": a time, a blank someone forgot,
                              or never. Tapping clears Arrived/Left and marks
                              the row; typing a time un-marks it. Runner and
                              office both. It lets the runner submit (the
                              Arrived/Left gate takes it as the answer) and it
                              changes NO charge — billed stays as booked. Do
                              not surface it anywhere else without asking. */}
                          {!readOnly && (
                            <button
                              type="button"
                              disabled={runner && r.admin_locked}
                              onClick={() => updateStRow(r.id, r.no_show ? { no_show: false } : { no_show: true, actual_from_time: '', actual_to_time: '' })}
                              title={r.no_show ? 'Marked no show — tap to clear, or just type a time' : 'The client never showed up'}
                              style={{
                                flexShrink: 0, alignSelf: 'center', borderRadius: 99, padding: '6px 10px', cursor: 'pointer', font: 'inherit',
                                fontSize: 9, fontFamily: 'Inter', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', whiteSpace: 'nowrap',
                                background: r.no_show ? 'var(--c-st-hot)' : 'var(--c-wash2)',
                                color: r.no_show ? '#fff' : 'var(--c-fg-2)',
                                border: r.no_show ? '1px solid transparent' : '1px dashed var(--c-fg-3)',
                              }}
                            >No show</button>
                          )}
                        </div>
                        {/* THE ROOM'S RATE, BESIDE THE ROOM'S TIMES (Eli,
                            2026-08-20: "still not a good place for the rate to
                            be entered"). It lived only in the Billing block at
                            the very bottom of this sheet, under equipment —
                            nobody building a session ever scrolled to it. A
                            rate belongs with the thing it prices. The Billing
                            block keeps the OT rate and the computed summary;
                            these are the same fields, bound to the same row,
                            so editing either place is identical. Office only —
                            runners see rates as read-only text down below. */}
                        {!runner && !readOnly && (
                          /* A RATE WELL, SHAPED LIKE THE TIME WELLS beside it
                             (Eli, 2026-08-20: "the rates for eng or room are so
                             tiny and in very large boxes"). Same well, same 8px
                             caps label, same 17px value — a number that decides
                             the invoice should not read smaller than the times
                             above it. Sized to its content rather than
                             stretched: three or four digits never need half the
                             sheet. */
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                            {/* WRAPS ON A PHONE (Eli, 2026-09-17: "have a ui
                                issue on the phone for WO cards now since we
                                added the ot… should all fit with no zoom or
                                scrolling side to side"). Four fixed-width tiles
                                in one row are ~520px; a phone sheet is ~330.
                                The row was pushing the whole sheet wider than
                                the screen. Now it wraps: toggle + room rate on
                                one line, hours + OT on the next. Desktop is
                                wide enough that nothing moves. */}
                            <div className="c-seg c-seg-tiny" style={{ flexShrink: 0 }}>
                              <button type="button" className={r.row_rate_type !== 'day' ? 'c-on' : ''}
                                onClick={() => r.row_rate_type === 'day' && toggleRowRateType(r.id)}
                                style={{ cursor: 'pointer' }}>/ HR</button>
                              <button type="button" className={r.row_rate_type === 'day' ? 'c-on' : ''}
                                onClick={() => r.row_rate_type !== 'day' && toggleRowRateType(r.id)}
                                style={{ cursor: 'pointer' }}>/ DAY</button>
                            </div>
                            <div style={{ background: 'var(--c-wash2)', borderRadius: 12, padding: '7px 14px', width: 178, maxWidth: '100%', boxSizing: 'border-box', flexShrink: 0 }}>
                              <div style={{ ...fldK, fontSize: 8, marginBottom: 1 }}>
                                {r.row_rate_type === 'day' ? 'Room rate / day' : 'Room rate / hr'}
                              </div>
                              <div style={{ display: 'flex', alignItems: 'baseline', gap: 3 }}>
                                <span style={{ fontFamily: "'DM Mono', ui-monospace, monospace", fontSize: 17, fontWeight: 600, opacity: 0.45 }}>$</span>
                                {r.row_rate_type === 'day'
                                  ? <input value={r.rate_daily} onChange={e => updateStRow(r.id, { rate_daily: e.target.value })} placeholder="0" className="c-tin c-tin-mono" style={{ fontSize: 17, fontWeight: 600, padding: 0, minHeight: 30, width: '100%' }} />
                                  : <input value={r.rate} onChange={e => updateStRow(r.id, { rate: e.target.value })} placeholder="0" className="c-tin c-tin-mono" style={{ fontSize: 17, fontWeight: 600, padding: 0, minHeight: 30, width: '100%' }} />}
                              </div>
                            </div>

                            {/* HOURS INCLUDED + OT RATE, BESIDE THE DAY RATE
                                (Eli, 2026-09-14: "where you put in the day rate
                                should have the ot rate there, inputable. right
                                now its way at the bottom. doesn't make sense to
                                my staff").

                                The three numbers are ONE deal — "$3,150 buys 12
                                hours, then $325/hr" — and they were split across
                                the sheet, with the OT rate read-only in a BILLING
                                summary at the bottom. Someone setting up a
                                4-hour event had no way to say so and no reason
                                to scroll for the half of the deal they could not
                                edit anyway.

                                Day rows only: an hourly row has no overtime
                                (WO-1121), so neither field means anything there. */}
                            {r.row_rate_type === 'day' && (
                              <>
                                <div style={{ background: 'var(--c-wash2)', borderRadius: 12, padding: '7px 14px', width: 140, maxWidth: '100%', boxSizing: 'border-box', flexShrink: 0 }}>
                                  <div style={{ ...fldK, fontSize: 8, marginBottom: 1 }}>Hours included</div>
                                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 3 }}>
                                    <input
                                      value={r.included_hours}
                                      onChange={e => updateStRow(r.id, { included_hours: e.target.value })}
                                      // The placeholder IS the default — blank
                                      // means 12, so a normal lockout is typed
                                      // nowhere and an event is typed once.
                                      placeholder={String(DEFAULT_INCLUDED_HOURS)}
                                      className="c-tin c-tin-mono"
                                      style={{ fontSize: 17, fontWeight: 600, padding: 0, minHeight: 30, width: '100%' }}
                                    />
                                    <span style={{ fontFamily: "'DM Mono', ui-monospace, monospace", fontSize: 13, fontWeight: 600, opacity: 0.45 }}>h</span>
                                  </div>
                                </div>
                                <div style={{ background: 'var(--c-wash2)', borderRadius: 12, padding: '7px 14px', width: 156, maxWidth: '100%', boxSizing: 'border-box', flexShrink: 0 }}>
                                  <div style={{ ...fldK, fontSize: 8, marginBottom: 1 }}>OT rate / hr</div>
                                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 3 }}>
                                    <span style={{ fontFamily: "'DM Mono', ui-monospace, monospace", fontSize: 17, fontWeight: 600, opacity: 0.45 }}>$</span>
                                    <input
                                      value={r.ot_rate}
                                      onChange={e => updateStRow(r.id, { ot_rate: e.target.value })}
                                      placeholder="0"
                                      className="c-tin c-tin-mono"
                                      style={{ fontSize: 17, fontWeight: 600, padding: 0, minHeight: 30, width: '100%' }}
                                    />
                                  </div>
                                </div>
                              </>
                            )}
                          </div>
                        )}
                        {/* The deal in one sentence, under the three fields that
                            make it. Cheap to render, and it is the line someone
                            reads back to a client. */}
                        {r.row_rate_type === 'day' && !runner && (
                          <div style={{ fontSize: 10.5, fontFamily: 'Inter', color: 'var(--c-fg-3)', marginTop: 6 }}>
                            {includedHoursFor(r)}h included, then ${(parseFloat((r.ot_rate ?? '').replace(/[^0-9.]/g, '')) || 0).toFixed(0)}/hr overtime.
                          </div>
                        )}
                        {/* AM/PM tripwire (Eli, 2026-08-16): a wrong meridiem
                            reads as a 14h+ day. Sessions genuinely run that
                            long sometimes, so this WARNS and never blocks. */}
                        {rowHrs != null && rowHrs > 14 && (
                          <div style={{ fontSize: 10.5, fontFamily: 'Inter', color: 'var(--c-st-hot)', marginTop: 7 }}>
                            ⚠ That&apos;s {rowHrs}h in the room — long sessions happen, but double-check AM/PM on the times.
                          </div>
                        )}
                      </div>
                    )
                  })}

                  {/* Staff pair blocks — SAME shape, times aligned under the
                      studio's, auto-following them until edited. */}
                  {sheetStaffRows.map(r => {
                    const rowLocked = runner && r.admin_locked
                    const staffHrs = calcHours(staffTimes(r).from, staffTimes(r).to)
                    return (
                      <div key={r.id + '-sheetstaff'} style={{ background: 'var(--c-wash)', borderRadius: 14, padding: '11px 12px', marginBottom: 9, pointerEvents: rowLocked ? 'none' : undefined, opacity: rowLocked ? 0.62 : 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, gap: 8 }}>
                          <span style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0, flex: 1 }}>
                            <button
                              type="button"
                              onClick={() => updateStRow(r.id, { eng_role: r.eng_role === 'assistant' ? 'engineer' : 'assistant' })}
                              style={{ flexShrink: 0, fontSize: 9, fontFamily: 'Inter', fontWeight: 800, padding: '4px 8px', borderRadius: 6, cursor: 'pointer', background: 'var(--c-wash2)', color: r.eng_role === 'assistant' ? 'var(--c-st-warm)' : 'var(--c-fg)' }}
                            >
                              {r.eng_role === 'assistant' ? '2ND' : '1ST'}
                            </button>
                            <input list="wo-eng-roster" value={r.eng_name || ''} onChange={e => updateStRow(r.id, { eng_name: e.target.value })} placeholder={r.eng_role === 'assistant' ? 'Assistant · TBD' : 'Engineer · TBD'} className="c-tin" style={{ fontWeight: 700, fontSize: 13, minHeight: 30 }} />
                          </span>
                          <span style={hrsChip}>{staffHrs != null ? `${staffHrs}h` : '—'}</span>
                          {/* REMOVE A STAFF BLOCK (Eli, 2026-08-20: staff hit
                              "+ Add engineer" to see what it did and there was
                              no way back). A standalone extra staffer is
                              deleted outright; the room row's OWN slot can't be
                              deleted — it IS the day — so its × hides it
                              (eng_visible false, the sanctioned "runs
                              unstaffed" state) and clears whatever was typed.
                              Office only, and never on an approved day. */}
                          {!readOnly && !runner && !dayLocked && (
                            <button
                              type="button"
                              className="c-x"
                              aria-label="Remove this staff line"
                              title={r.studio === '' ? 'Remove this staff line' : 'No staff on this day'}
                              onClick={() => { r.studio === '' ? deleteStRow(r.id) : clearEngRow(r.id) }}
                              style={{ fontSize: 14, boxShadow: 'none', flexShrink: 0 }}
                            >×</button>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: 8 }}>
                          {timeWell(r, 'eng_from_time', 'Start', staffTimes(r).from)}
                          {timeWell(r, 'eng_to_time', 'End', staffTimes(r).to)}
                        </div>
                        {/* Their rate, on their own block — same reasoning as
                            the room rate above. Warm tint when a NAMED engineer
                            has no rate: that is the likeliest way a session
                            quietly under-bills. Assistants are excluded (often
                            unpaid seconds), matching the table and the banner. */}
                        {!runner && !readOnly && (
                          /* Their rate, in the same well shape as the times
                             above it (2026-08-20) — see the room rate for why. */
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                            <div
                              style={{
                                borderRadius: 12, padding: '7px 14px', width: 150, flexShrink: 0,
                                background: r.eng_role !== 'assistant' && (r.eng_name || '').trim() && !r.eng_rate
                                  ? 'color-mix(in srgb, var(--c-st-warm) 20%, transparent)'
                                  : 'var(--c-wash2)',
                              }}
                            >
                              <div style={{ ...fldK, fontSize: 8, marginBottom: 1 }}>
                                {r.eng_role === 'assistant' ? '2ND rate / hr' : '1ST rate / hr'}
                              </div>
                              <div style={{ display: 'flex', alignItems: 'baseline', gap: 3 }}>
                                <span style={{ fontFamily: "'DM Mono', ui-monospace, monospace", fontSize: 17, fontWeight: 600, opacity: 0.45 }}>$</span>
                                <input
                                  value={r.eng_rate || ''}
                                  onChange={e => updateStRow(r.id, { eng_rate: e.target.value })}
                                  placeholder="0"
                                  className="c-tin c-tin-mono"
                                  style={{ fontSize: 17, fontWeight: 600, padding: 0, minHeight: 30, width: '100%' }}
                                />
                              </div>
                            </div>
                          </div>
                        )}
                        {staffHrs != null && staffHrs > 14 && (
                          <div style={{ fontSize: 10.5, fontFamily: 'Inter', color: 'var(--c-st-hot)', marginTop: 7 }}>
                            ⚠ That&apos;s {staffHrs}h — double-check AM/PM on the times.
                          </div>
                        )}
                      </div>
                    )
                  })}
                  {sheetStaffRows.length > 0 && !dayLocked && (
                    <div style={{ fontSize: 9.5, fontFamily: 'Inter', color: 'var(--c-fg-3)', margin: '-3px 0 10px 2px' }}>
                      Staff times follow the studio times until you change them.
                    </div>
                  )}
                  {/* ASSIGN STAFF FROM INSIDE THE DAY (2026-08-20). Without
                      these, a day with no seeded staff row had no staff UI at
                      all — you had to close the sheet and use the add links
                      under the bin, which nobody finds while building a
                      session. Office-only and hidden on a locked day, matching
                      every other edit affordance here. */}
                  {!readOnly && !runner && !dayLocked && (
                    <div style={{ display: 'flex', gap: 14, margin: '2px 0 12px 2px' }}>
                      <button
                        type="button"
                        className="c-x"
                        onClick={() => addEngRowForDate('engineer', daySheetDate)}
                        style={{ fontSize: 11, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-fg)', opacity: 0.55, background: 'none', boxShadow: 'none', padding: 0, cursor: 'pointer' }}
                      >+ Add engineer</button>
                      <button
                        type="button"
                        className="c-x"
                        onClick={() => addEngRowForDate('assistant', daySheetDate)}
                        style={{ fontSize: 11, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-st-warm)', opacity: 1, background: 'none', boxShadow: 'none', padding: 0, cursor: 'pointer' }}
                      >+ Add assistant</button>
                      {/* A SECOND ROOM / TIME ON THIS DAY (Eli, 2026-11-11):
                          two 4-hour sessions in one room, or a second room,
                          as its own row with its own times, staff and charge
                          — not one row that spans the whole day. Starts in
                          the same room with blank times; change the room in
                          the select above if it is a different one. */}
                      {daySheetDate && (
                        <button
                          type="button"
                          className="c-x"
                          onClick={() => {
                            const firstRoom = sheetStudioRows[0]
                            addStRows([daySheetDate], {
                              studio: firstRoom ? toStudioLetter(firstRoom.studio) : undefined,
                              location: firstRoom?.location,
                              blankTimes: true,
                            })
                          }}
                          style={{ fontSize: 11, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-fg)', opacity: 0.55, background: 'none', boxShadow: 'none', padding: 0, cursor: 'pointer' }}
                        >+ Add room / time</button>
                      )}
                    </div>
                  )}

                  {/* Overtime — a designation, derived from the clock. */}
                  <div style={{ background: 'var(--c-wash)', borderRadius: 12, padding: '10px 14px', marginBottom: 10 }}>
                    <div style={{ ...fldK, marginBottom: 4 }}>Overtime</div>
                    {otHrsDay > 0 ? (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, fontSize: 12, fontFamily: 'Inter', color: 'var(--c-fg-2)' }}>
                        <span>
                          Ran <b style={{ color: 'var(--c-fg)' }}>{otHrsDay}h</b> past the agreed {isDayRate
                            /* Reads the row — the last hard-coded 12 (WO-1076).
                               It said "the agreed 12h" on a 9h day. */
                            ? `${includedHoursFor(sheetStudioRows.find(r => r.row_rate_type === 'day') ?? { included_hours: '' })}h`
                            : 'end'}
                          {sheetStudioRows[0]?.ot_rate ? ` × ${sheetStudioRows[0].ot_rate}` : ''}
                        </span>
                        <span style={{ fontFamily: 'DM Mono, ui-monospace, monospace', fontWeight: 700, color: 'var(--c-fg)' }}>
                          {otChargeDay > 0 ? `$${otChargeDay.toFixed(2)}` : '—'}
                        </span>
                      </div>
                    ) : (
                      <div style={{ fontSize: 11.5, fontFamily: 'Inter', color: 'var(--c-fg-3)' }}>
                        None — within the agreed time. Runs past it and this fills in by itself.
                      </div>
                    )}
                  </div>

                  {/* Song title / session info */}
                  {sheetStudioRows.map(r => {
                    const rowLocked = runner && r.admin_locked
                    return (
                      <div key={r.id + '-sheetsong'} style={{ background: 'var(--c-wash)', borderRadius: 12, padding: '10px 14px', marginBottom: 10, pointerEvents: rowLocked ? 'none' : undefined, opacity: rowLocked ? 0.62 : 1 }}>
                        <div style={{ ...fldK, marginBottom: 3 }}>Song title / session info{sheetStudioRows.length > 1 ? ` · Studio ${toStudioLetter(r.studio)}` : ''}</div>
                        <textarea
                          value={r.session_info}
                          onChange={e => updateStRow(r.id, { session_info: e.target.value })}
                          rows={2}
                          placeholder="What was worked on…"
                          style={{ width: '100%', background: 'transparent', outline: 'none', resize: 'vertical', color: 'var(--c-fg)', fontFamily: 'Inter', fontSize: 13, lineHeight: 1.5, boxSizing: 'border-box' }}
                        />
                      </div>
                    )
                  })}

                  <div style={{ ...fldK, marginBottom: 6 }}>Equipment</div>
                  <div style={{ marginBottom: 4 }}>{renderEquipPills(daySheetDate, dayLocked)}</div>
                  {renderEquipNoteBlock(daySheetDate)}

                  {/* Billing — agreed vs beyond, the designation itself.
                      Rate wells (room / OT / staff) are office inputs. */}
                  <div style={{ background: 'var(--c-wash)', borderRadius: 12, padding: '10px 14px', margin: '10px 0 4px' }}>
                    <div style={{ ...fldK, marginBottom: 4 }}>{runner ? 'Billing · set by the office' : 'Billing'}</div>
                    {/* Whole-building day: the ONE price, then each room's share
                        below it. The price itself is edited in the list view's
                        day header (Option B) — here it is read. */}
                    {(() => {
                      const b = daySheetDate ? bundles.find(x => x.date === daySheetDate) : null
                      const canEdit = !runner && !readOnly && !!daySheetDate
                      // The toggle lives HERE too (Eli, 2026-09-14 evening: "not
                      // seeing how to do that") — one-day sessions open in cards,
                      // so a control that only existed in list view was invisible
                      // on exactly the work orders it was built for.
                      if (!b && !canEdit) return null
                      const ro = b ? bundleReadout(b, stRows) : null
                      return (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 11.5, fontFamily: 'Inter', color: 'var(--c-fg)', padding: '2px 0 6px', borderBottom: '1px solid var(--c-wash2)', marginBottom: 3 }}>
                          {canEdit ? (
                            <button
                              type="button"
                              onClick={() => setDayBundle(daySheetDate!, !b)}
                              title={b ? 'Back to each room at its own rate' : 'One price for every room on this day'}
                              style={{ fontSize: 8.5, fontFamily: 'Inter', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', padding: '2px 7px', borderRadius: 3, cursor: 'pointer', background: b ? 'var(--c-fg)' : 'var(--c-wash2)', color: b ? 'var(--c-bg)' : 'var(--c-fg-2)' }}
                            >Blanket rate</button>
                          ) : (
                            <span style={{ fontWeight: 700 }}>Blanket rate · one price for every room</span>
                          )}
                          {b && (
                            <>
                              {canEdit
                                ? <input value={b.amount} onChange={e => setBundleAmount(b.id, e.target.value)} onBlur={e => setBundleAmount(b.id, e.target.value ? formatCurrency(e.target.value) : '')} placeholder="$0/day" className="c-tin c-tin-mono c-tin-show" style={{ width: 84, fontWeight: 700 }} />
                                : <span className="c-tnum" style={{ fontWeight: 700 }}>{b.amount || '—'}</span>}
                              <BlanketOt b={b} rows={stRows.filter(x => x.date === b.date && (x.studio || '').trim())}
                                editable={canEdit} onField={p => setBundleField(b.id, p)} onOt={v => setBundleOt(b.id, v)} />
                              {ro && ro.amount === 0 && canEdit && <span style={{ fontSize: 10, color: 'var(--c-st-warm)', fontWeight: 700 }}>type the day's price</span>}
                            </>
                          )}
                        </div>
                      )
                    })()}
                    {sheetStudioRows.map(r => {
                      const isDayRow = r.row_rate_type === 'day'
                      return (
                        <div key={r.id + '-bill'} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5, fontFamily: 'Inter', color: 'var(--c-fg-2)', padding: '2px 0', gap: 8 }}>
                          {runner ? (
                            <span>Room {r.bundle_id ? `share of the blanket rate (rack ${r.rate_daily || '—'})` : isDayRow ? `lockout — ${includedHoursFor(r)}h incl. (${r.rate_daily || '—'})` : `${r.total_hours ?? calcHours(r.from_time, r.to_time) ?? '—'}h × ${r.rate || '—'}/hr`}</span>
                          ) : (
                            <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              {r.bundle_id ? 'Room rack' : 'Room'}
                              {isDayRow
                                ? <input value={r.rate_daily} onChange={e => updateStRow(r.id, { rate_daily: e.target.value })} placeholder="$0/day" className="c-tin c-tin-mono" style={{ width: 80 }} />
                                : <input value={r.rate} onChange={e => updateStRow(r.id, { rate: e.target.value })} placeholder="$0/hr" className="c-tin c-tin-mono" style={{ width: 80 }} />}
                              OT rate
                              <input value={r.ot_rate ?? ''} onChange={e => updateStRow(r.id, { ot_rate: e.target.value })} placeholder="$0" className="c-tin c-tin-mono" style={{ width: 64 }} />
                            </span>
                          )}
                          <span className="c-tnum">{(r.charge ?? 0) > 0 ? `$${(r.charge ?? 0).toFixed(2)}` : '—'}</span>
                        </div>
                      )
                    })}
                    {sheetStaffRows.map(r => {
                      const staffHrs = calcHours(staffTimes(r).from, staffTimes(r).to)
                      return (
                        <div key={r.id + '-billeng'} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5, fontFamily: 'Inter', color: 'var(--c-fg-2)', padding: '2px 0', gap: 8 }}>
                          {runner ? (
                            <span>{r.eng_role === 'assistant' ? '2ND' : '1ST'} {r.eng_name || 'TBD'} {staffHrs != null ? `${staffHrs}h` : ''}{r.eng_rate ? ` × ${r.eng_rate}/hr` : ''}</span>
                          ) : (
                            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              {r.eng_role === 'assistant' ? '2ND' : '1ST'} {r.eng_name || 'TBD'} · rate
                              <input
                                value={r.eng_rate || ''}
                                onChange={e => updateStRow(r.id, { eng_rate: e.target.value })}
                                placeholder="$0/hr"
                                className="c-tin c-tin-mono"
                                style={{
                                  width: 64,
                                  // Same warm nudge as the table (Eli, 2026-08-18):
                                  // a named ENGINEER with no rate bills $0.
                                  ...(r.eng_role !== 'assistant' && (r.eng_name || '').trim() && !r.eng_rate
                                    ? { background: 'color-mix(in srgb, var(--c-st-warm) 20%, transparent)', borderRadius: 5 }
                                    : {}),
                                }}
                              />
                            </span>
                          )}
                          <span className="c-tnum">{engChargeFor(r) > 0 ? `$${engChargeFor(r).toFixed(2)}` : '—'}</span>
                        </div>
                      )
                    })}
                    {/* OT: its own line, only when it exists (Eli, 2026-08-16 —
                        plain itemized list, no agreement sub-headings). */}
                    {(otHrsDay > 0 || otChargeDay > 0) && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, fontFamily: 'Inter', color: 'var(--c-fg-2)', padding: '2px 0' }}>
                        {/* A blanket day's OT is a typed figure with no hours. */}
                        <span>{otHrsDay > 0 ? `OT ${otHrsDay}h${sheetStudioRows[0]?.ot_rate ? ` × ${sheetStudioRows[0].ot_rate}/hr` : ''}` : 'OT · blanket rate, allocated'}</span>
                        <span className="c-tnum">{`$${otChargeDay.toFixed(2)}`}</span>
                      </div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, fontFamily: 'Inter', fontWeight: 700, color: 'var(--c-fg)', paddingTop: 5 }}>
                      <span>Day total</span>
                      <span className="c-tnum">{sheetTotal > 0 ? `$${sheetTotal.toFixed(2)}` : '—'}</span>
                    </div>
                  </div>
                </div>

                {/* SAVE / CANCEL (Eli, 2026-08-18) — was a lone "Done", which
                    gave sheet edits no way back. Cancel reverts THIS day's
                    rows to the open-time snapshot; Save keeps them (the real
                    persist stays with the top-bar Save / runner Submit). */}
                <div style={{ display: 'flex', gap: 9, marginTop: 10, flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={() => {
                      const snap = sheetSnapRef.current
                      if (snap.length) {
                        setStRows(prev => prev.map(r => {
                          const s = snap.find(x => x.id === r.id)
                          return s ? { ...s } : r
                        }))
                      }
                      closeSheet()
                    }}
                    style={{ flex: 1, minHeight: 46, borderRadius: 12, background: 'var(--c-wash2)', color: 'var(--c-fg)', font: 'inherit', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', border: 'none' }}
                  >
                    Cancel
                  </button>
                  {/* REVIEWED ✓ (Eli, 2026-09-23): the office opens the sheet,
                      reads the night, taps this. Full-size, between Cancel and
                      Save — it is the act this sheet exists for on a past
                      night. Locks every row of the day (handleToggleDayReview)
                      the moment it is tapped; Save is still for the edits. */}
                  {dayReviewPill(daySheetDate, false, true)}
                  <button
                    type="button"
                    onClick={closeSheet}
                    style={{ flex: 2, minHeight: 46, borderRadius: 12, background: 'var(--c-fg)', color: 'var(--c-bg)', fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, fontSize: 12, cursor: 'pointer', border: 'none' }}
                  >
                    Save
                  </button>
                </div>
              </div>
            </div>
          )
        })()}

        {/* ── RUNNER SUBMIT FOOTER ──────────────────────────────────────────
            Fixed at the thumb, like every runner surface. Submit = the same
            atomic save as Save, plus today's rows → 'submitted'. Submitted is
            not a seal: the runner reopens and edits freely until the office
            approves a day, so after the first submit this reads "Update
            submission" — same act, no penalty, exactly the rule a runner
            learns in one sentence: you can always fix your day until the
            office approves it. */}
        {runner && !isBlock && (() => {
          // opsToday — the footer must agree with handleRunnerSubmit about
          // what "today" means, or at 12:01 AM the button reads "Submit
          // today" while the submit finds nothing to mark.
          const today = opsToday()
          const todayRows = stRows.filter(r => r.date === today)
          const alreadySubmitted = todayRows.length > 0 && todayRows.every(r => r.status === 'submitted' || r.status === 'approved')
          // Earlier days that never went in (2026-10-05 — see runnerSubmittable).
          // With just one, the button names it, so a runner at 9:30 AM reads
          // "Submit Sat, Oct 3", not a "today" that has no rows.
          const { days: canSend } = runnerSubmittable()
          const earlier = canSend.filter(d => d < today)
          const submitLabel = earlier.length > 0 ? (earlier.length === 1 && todayRows.length === 0 ? `Submit ${fmtSubmitDay(earlier[0])}` : 'Submit')
            : alreadySubmitted ? 'Update submission'
            : todayRows.length > 0 ? 'Submit today' : 'Save'
          const submitSub = earlier.length > 0 ? 'Sends the times to the office · nothing is invoiced yet'
            : todayRows.length > 0 ? 'Sends today’s times to the office · nothing is invoiced yet'
            : 'Nothing left to submit — this saves your changes'
          return (
            <div style={{ flexShrink: 0, padding: '10px 16px calc(14px + env(safe-area-inset-bottom))', background: 'var(--c-bg)' }}>
              <button
                onClick={() => handleRunnerSubmit()}
                disabled={submittingRun || saving}
                className="c-control c-pill c-fill-booked c-raised-chip"
                style={{ width: '100%', minHeight: 48, justifyContent: 'center', display: 'flex', alignItems: 'center', cursor: (submittingRun || saving) ? 'default' : 'pointer', opacity: (submittingRun || saving) ? 0.5 : 1, fontSize: 13 }}
              >
                {submittingRun ? 'Submitting…' : submitLabel}
              </button>
              <div style={{ textAlign: 'center', fontSize: 9.5, fontFamily: 'Inter', color: 'var(--c-fg-3)', marginTop: 6 }}>
                {submitSub}
              </div>
            </div>
          )
        })()}

        {/* ── ARRIVED / LEFT MISSING ────────────────────────────────────────
            Not a warning they can tap past. The runner is in the building with
            the answer; tomorrow nobody has it. Names the rooms so a multi-room
            night says WHICH one, and closing the sheet drops them back on the
            form with the fields still empty and waiting. */}
        {needTimes && needTimes.length > 0 && (() => {
          const rooms = Array.from(new Set(
            stRows.filter(r => needTimes.includes(r.id)).map(r => (r.studio ?? '').trim()).filter(Boolean),
          ))
          return (
            <div
              onClick={() => setNeedTimes(null)}
              style={{ position: 'fixed', inset: 0, zIndex: 10045, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'flex-end', padding: 12 }}
            >
              <div
                onClick={e => e.stopPropagation()}
                style={{ width: '100%', background: 'var(--c-bg)', borderRadius: 20, padding: '16px 14px calc(14px + env(safe-area-inset-bottom))', boxShadow: 'var(--c-softsh)', boxSizing: 'border-box' }}
              >
                <div className="c-arch" style={{ fontSize: 17, letterSpacing: '-0.02em', color: 'var(--c-st-hot)', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ width: 22, height: 22, borderRadius: 99, background: 'var(--c-st-hot)', color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'Inter', fontWeight: 800, fontSize: 13 }}>!</span>
                  Arrived and left first
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--c-fg-2)', lineHeight: 1.55, margin: '7px 0 4px' }}>
                  {rooms.length > 0
                    ? <>Fill in <b>Client actually here</b> for {rooms.length === 1 ? <b>{rooms[0]}</b> : <b>{rooms.join(' and ')}</b>} before you submit — or tap <b>No show</b> if they never came.</>
                    : <>Fill in <b>Client actually here</b> before you submit — or tap <b>No show</b> if they never came.</>}
                </div>
                <div style={{ fontSize: 12, color: 'var(--c-fg-3)', lineHeight: 1.55, marginBottom: 10 }}>
                  It&rsquo;s the one thing nobody can work out in the morning. The billed times stay exactly as booked — this is only what actually happened.
                </div>
                <button
                  onClick={() => setNeedTimes(null)}
                  className="c-control c-pill c-fill-booked c-raised-chip"
                  style={{ width: '100%', minHeight: 46, justifyContent: 'center', display: 'flex', alignItems: 'center', cursor: 'pointer', fontSize: 12.5 }}
                >
                  Go fill it in
                </button>
              </div>
            </div>
          )
        })()}

      </div>
      </div>
    </div>
  )
}


// ── BLANKET OT (Eli, 2026-11-05; docs/design-refs/blanket-ot-options.html) ──
// "15K for the day. It includes all these rooms. If they go overtime, you just
// put in the overtime and it calculates it just like a regular single day."
// Covers __h · OT $__/hr · __h (auto from booked times) = $__. A blanket with no
// OT rate keeps its old typed dollar OT until a rate is set.
function BlanketOt({ b, rows, editable, onField, onOt }: {
  b: WoRateBundle
  rows: { from_time?: string | null; to_time?: string | null }[]
  editable: boolean
  onField: (p: Partial<Pick<WoRateBundle, 'ot_rate' | 'covered_hours' | 'ot_hours'>>) => void
  onOt: (v: string) => void
}) {
  const ot = bundleOt(b, rows)
  const lbl: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 10, fontFamily: 'Inter', color: 'var(--c-fg-2)' }
  const fmt = (n: number) => formatCurrency(String(n))
  if (!editable) {
    if (ot.mode === 'typed') return ot.amount > 0 ? <span style={lbl}>OT <span className="c-tnum" style={{ color: 'var(--c-fg)' }}>{fmt(ot.amount)}</span></span> : null
    return (
      <span style={lbl}>
        Covers {ot.covered}h · OT {fmt(ot.rate).replace(/\.00$/, '')}/hr
        {ot.hours > 0 && <span style={{ color: 'var(--c-st-warm)', fontWeight: 700 }}> · {ot.hours}h = {fmt(ot.amount)}</span>}
      </span>
    )
  }
  return (
    <>
      <span style={lbl}>
        Covers
        <input value={b.covered_hours} onChange={e => onField({ covered_hours: e.target.value })} placeholder={String(BLANKET_COVERED_DEFAULT)}
          className="c-tin c-tin-mono c-tin-show" style={{ width: 34, textAlign: 'right' }} />h
      </span>
      <span style={lbl}>
        OT
        <input value={b.ot_rate} onChange={e => onField({ ot_rate: e.target.value })}
          onBlur={e => onField({ ot_rate: e.target.value ? formatCurrency(e.target.value) : '' })}
          placeholder="$0" className="c-tin c-tin-mono c-tin-show" style={{ width: 70 }} />/hr
      </span>
      {ot.mode === 'rate' ? (
        <span style={lbl}>
          <input value={b.ot_hours} onChange={e => onField({ ot_hours: e.target.value })} placeholder={`${ot.auto}`}
            title={b.ot_hours ? `Typed — auto would be ${ot.auto}h (booked ${ot.booked}h − covered ${ot.covered}h). Clear to go back to auto.` : `Auto: booked ${ot.booked}h − covered ${ot.covered}h. Type to override.`}
            className="c-tin c-tin-mono c-tin-show" style={{ width: 36, textAlign: 'right' }} />h
          <span style={{ color: ot.amount > 0 ? 'var(--c-st-warm)' : 'var(--c-fg-3)', fontWeight: 700 }}>= {fmt(ot.amount)}</span>
          {!b.ot_hours && <span style={{ color: 'var(--c-fg-3)' }}>auto</span>}
        </span>
      ) : ot.amount > 0 ? (
        // Legacy typed OT — stays until a rate replaces it.
        <span style={lbl} title="Typed before OT went by the hour. Set an OT rate to replace it.">
          typed <input value={b.ot_amount} onChange={e => onOt(e.target.value)} onBlur={e => onOt(e.target.value ? formatCurrency(e.target.value) : '')}
            className="c-tin c-tin-mono c-tin-show" style={{ width: 70 }} />
        </span>
      ) : null}
    </>
  )
}
