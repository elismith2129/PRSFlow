import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!

export const supabase = createClient(supabaseUrl, supabaseKey)

// `leasing` (2026-08-28) is a pipeline stage, not a temperature: a lead in
// conversation about a room lease rather than session time. It sits alongside
// the temps in every status control but is deliberately excluded from the
// needs-contact sweep — see the uncontacted predicates in app/(main)/crm.
export type LeadStatus = 'hot' | 'warm' | 'cold' | 'uncontacted' | 'leasing' | 'booked' | 'dead'
export type BillingType = 'COD' | 'Billing'
export type BookingType = 'Recording Session' | 'Filming' | 'Event/Playback'
export type ClientType = 'label' | 'individual'

export const CLIENT_TYPE_LABELS: Record<ClientType, string> = {
  label: 'Label/Billing',
  individual: 'COD',
}

export interface Lead {
  id: number
  /** ALL-STAR (v1.44.0). One star per person: kept in sync with the linked client's by DB triggers (migration 20261013120000). */
  all_star?: boolean
  fname: string
  lname: string
  company: string
  label: string
  email: string
  phone: string
  source: string
  booking: BookingType | string
  status: LeadStatus
  billing: BillingType
  notes: string
  quote: string
  rate_daily: string | null
  location: string
  session_date: string
  // Optional LAST day of a multi-day potential session (migration
  // 20260728190000). NULL/'' = single-day lead, in which case session_date is the
  // whole story. Set when a client asks to hold a block ("a week in August") so
  // the range survives into the booking instead of collapsing to one day.
  session_end_date: string | null
  duration: string
  first_time: boolean
  last_contact: string
  keep_hot_until: string | null
  parked_until: string | null
  client_id: string | null
  artist_name: string | null
  anr_contact_id: string | null
  needs_contact: boolean | null
  contacted_at: string | null
  session_start: string | null
  session_end: string | null
  // VESTIGIAL — superseded by staff_role (migration 20260728220000, which
  // backfilled it). Nothing reads it; drop the column in a later cleanup.
  engineer_needed: boolean | null
  // Staffing decided at the lead stage and carried through to the booking.
  // staff_name is optional: "engineer, TBD" is a normal state.
  staff_role: StaffMode | null
  staff_name: string | null
  created_by: string | null
  /** Who booked it, by name — set on Calendar-sourced leads (2026-09-18). */
  created_by_name?: string | null
  /** The work order this lead became (2026-09-18); Calendar leads are born with it. */
  work_order_id?: string | null
  tags: string[]
  email_opt_out: boolean
  /** FOLLOW-UP LIST (v1.47.0): manual 1–3 rating, size + seriousness together. NULL = unranked. Migration 20261023120000. */
  follow_rating?: number | null
  created_at: string
  updated_at: string | null
}

export interface Client {
  id: string
  /** ALL-STAR (v1.44.0). Starring a client stars every linked lead (DB triggers). */
  all_star?: boolean
  type: ClientType
  name: string
  fname: string | null
  lname: string | null
  email: string | null
  phone: string | null
  instagram: string | null
  address_street: string | null
  address_street2: string | null
  address_city: string | null
  address_state: string | null
  address_zip: string | null
  artists: string[]
  id_file_url: string | null
  signature_url: string | null
  terms_accepted: boolean | null
  terms_accepted_at: string | null
  // SMS opt-in (2026-09-29) — promotional texting consent, its own box on
  // the registration form, tied to the number it was given for.
  sms_opt_in?: boolean | null
  sms_opt_in_at?: string | null
  sms_opt_in_phone?: string | null
  sms_opt_out_at?: string | null
  // Email campaign opt-IN (v1.56.0) — given on the business registration form.
  // email_opt_out (below) is the older suppression flag; both exist.
  email_opt_in?: boolean | null
  email_opt_in_at?: string | null
  // Business registration (v1.56.0): label | management | publisher | brand | other
  business_kind?: string | null
  website?: string | null
  // Title of the person who signed the T&Cs for the company. Their printed
  // name lives in signature_url, same as the individual form.
  terms_signer_title?: string | null
  how_heard: string | null
  registered_at: string | null
  source_lead_id: number | null
  notes: string | null
  artist_name?: string | null
  tags: string[]
  /** The label's AP submission procedure (ap_profiles.id). Null = not linked,
      which is why no AP card shows on that client's invoices. */
  ap_profile_id?: string | null
  /** Per-client addendum shown under the shared procedure. */
  ap_notes?: string | null
  email_opt_out: boolean
  srs_client: boolean
  created_at: string
  updated_at: string | null
}

export interface ClientContact {
  id: string
  client_id: string
  fname: string | null
  lname: string | null
  email: string | null
  phone: string | null
  instagram: string | null
  role: string | null
  notes: string | null
  contact_type: string | null
  artists: string[] | null
}

export interface WorkOrderLegacy {
  id: number
  client_id: number
  invoice_num: string
  session_date: string
  location: string
  from_time: string
  to_time: string
  engineer: string
  artist: string
  total: string
  balance: string
  payment_status: BillingType
  created_at: string
}

export interface RegistrationToken {
  id: string
  token: string
  lead_id: number | null
  client_id: string | null
  created_at: string
  expires_at: string
  used_at: string | null
  prefill_email: string | null
  prefill_name: string | null
  registration_reviewed: boolean | null
}

export interface QCReport {
  id: string
  location: string
  session_date: string
  staff: string
  client_name: string
  notes: string
  has_issue: boolean
  issue_notes: string
  manager_read: boolean
  created_at: string
}

export type EngineerRole = 'Engineer' | 'Assistant' | 'Both'

export interface Engineer {
  id: string
  first_name: string
  last_name: string
  role: EngineerRole
  initials: string | null
  email: string | null
  phone: string | null
  active: boolean
  created_at: string
}

// 'lockout' (2026-08-26): a rent-only monthly lockout ("Hiker" on Track North)
// — the room is occupied and a real, payable WO exists (charged monthly via the
// Monthly split), but NOTHING daily happens: no staff, OT, expenses, runner
// visits or approvals. Every operational surface selects status='confirmed',
// so a lockout is invisible to daily ops BY STATUS — never add a lockout
// exclusion flag elsewhere; the status IS the exclusion. Deliberately NOT in
// NON_SESSION_STATUSES (lib/createWorkOrder.ts): unlike Tour/Tech/Open-Hours
// blocks it DOES get a work order, because rent gets invoiced.
// 'tenant' (2026-09-28): an UNSTAFFED lease — Camper, MBA, every tenant but
// Mustard. The room is blocked on the calendar and that is the whole story:
// no work order, no day cards, nothing in Billing. Rent is tracked on the
// billing hub's Tenants tab from the `leases` table (lib/tenants.ts). It is a
// BLOCK like Tour/Tech/Open Hours (NON_SESSION_STATUSES) but paints green
// like lockout, because the room is taken. 'lockout' now means the STAFFED
// kind only — Mustard: a real WO, runners fill day cards, $0 rate / 12h
// incl. / OT priced on the WO.
export type BookingStatus = 'confirmed' | 'tentative' | 'cancelled' | 'tour' | 'tech' | 'open_hours' | 'lockout' | 'tenant'
export type SessionType = 'recording' | 'filming' | 'event_playback'
export type EngineerStatus = 'hold' | 'confirmed' | 'not_needed'

// Who staffs a session: 1ST, 2ND, or nobody. Assistant is the normal case and
// the default; an engineer is the exception, asked for up front.
export type StaffMode = 'engineer' | 'assistant' | 'none'

export interface Booking {
  id: string
  status: BookingStatus
  session_type: SessionType
  payment_type: string
  cod_method: string | null
  location: string
  studio: string
  start_date: string
  end_date: string
  from_time: string | null
  to_time: string | null
  rate: string | null
  rate_daily: string | null
  rate_type: 'day' | 'hour' | null
  invoice_num: string | null
  client_id: string | null
  client_name: string | null
  artist: string | null
  label: string | null
  ordered_by: string | null
  phone: string | null
  email: string | null
  po: string | null
  producer: string | null
  food_budget: boolean
  food_amount: string | null
  engineer_name: string | null
  engineer_rate: string | null
  engineer_status: EngineerStatus
  assistant_name: string | null
  assistant_status: EngineerStatus
  // Which role staffs this session (migration 20260728220000). Seeded from the
  // lead's staffing picker; the single signal createWorkOrderForBooking reads
  // when it seeds the WO's studio-time staff sub-rows. Defaults to 'assistant'.
  staff_mode: StaffMode
  notes: string | null
  is_srs: boolean
  srs_fee_amount: number | null
  anr_contact_id: string | null
  anr_admin_contact_id: string | null
  work_order_id: string | null
  wo_number: string | null
  // Non-null = imported from the legacy WordPress calendar (migration
  // 20260826150000; value = import run timestamp). Past imported rows are
  // read-only history — no editing, no WO, no invoice, no daily ops. Future
  // imported rows promote into real sessions via the normal open→save path.
  imported_at: string | null
  created_at: string
  updated_at: string | null
}

export interface WorkOrder {
  id: string
  booking_id: string | null
  invoice_number: string | null
  session_date: string | null
  studios: string[] | null
  from_time: string | null
  to_time: string | null
  engineer: string | null
  second_engineer: string | null
  producer: string | null
  payment_status: string | null
  food_budget: boolean
  food_amount: number | null
  /** Food service fee percent, whole number as text; null = default (45). */
  food_fee_pct?: string | null
  /** The CRM lead behind this session (2026-09-18). */
  lead_id?: number | null
  client: string | null
  artist: string | null
  label: string | null
  ordered_by: string | null
  po_number: string | null
  phone: string | null
  email: string | null
  status: string
  submitted_at: string | null
  submitted_by: string | null
  approved_at: string | null
  approved_by: string | null
  session_notes: string | null
  legal_signature: string | null
  legal_name: string | null
  legal_date: string | null
  needs_attention_notes: string | null
  runner_finished: boolean
  runner_finished_at: string | null
  admin_approved: boolean
  admin_approved_at: string | null
  /**
   * WORK-ORDER-LEVEL DISCOUNT (migration 20260910120000) — built for
   * cancellation kill fees, usable for any reduction. Applies to the WHOLE work
   * order: studio, engineering and rentals. Card fees are NOT affected; those
   * attach to each payment, not to the invoice.
   *
   * ⚠ Never bake this into studio_time_rows.charge. Rows keep their full booked
   *   value and computeWoTotals applies the reduction once, at total time —
   *   otherwise the next recompute silently wipes it (the blanket-rate
   *   landmine), and the WO loses the ability to say what the session was worth
   *   before the discount.
   */
  discount_kind: 'pct' | 'amt' | null
  discount_value: number | null
  discount_label: string | null
  created_at: string
  updated_at: string | null
}

export interface StudioTimeRow {
  id: string
  work_order_id: string
  studio: string | null
  date: string | null
  session_info: string | null
  from_time: string | null
  to_time: string | null
  total_hours: number | null
  rate: string | null
  charge: number | null
  sort_order: number
  admin_checked: boolean | null
  admin_locked: boolean | null
  eng_visible: boolean | null
  eng_name: string | null
  eng_role: 'engineer' | 'assistant' | null // 1ST vs 2ND on the staff sub-row
}

export interface EquipmentConditionRow {
  id: string
  work_order_id: string
  equipment: string | null
  date: string | null
  condition: 'ok' | 'not_ok' | null
}

export interface RentalRow {
  id: string
  work_order_id: string
  qty: number | null
  item: string | null
  supplier: string | null
  dates_used: string | null
  rate: string | null
  charge: number | null
  sort_order: number
}

export interface PaymentRow {
  id: string
  work_order_id: string
  payment_type: string | null
  amount: number | null
  // 3% card surcharge slice of `amount` (COD + Credit/Debit only; migration
  // 20260826160000). Null/0 = no fee (non-card, billing WO, or waived).
  fee_amount: number | null
  /** Free text typed on the payment line: a Zelle confirmation, a check
   *  number. Listed here Dec 30, 2026; the column and the box are older, and
   *  this type leaving them out is what made a read of it say "there is no
   *  memo field". The billing hub search reads it (v1.69.0). */
  memo?: string | null
  /** Credit / debit card only: the card's last four digits. Never more. */
  last_four?: string | null
  recorded_at: string
}

export interface ExpenseRow {
  id: string
  work_order_id: string
  vendor: string | null
  item: string | null
  amount: number | null
  receipt_url: string | null
  ocr_raw: string | null
  submitted_by: string | null
  created_at: string
}

export interface DashboardTask {
  id: string
  text: string
  assigned_role: 'admin' | 'studio_manager' | 'asst_manager' | 'billing'
  assigned_to: string | null
  assigned_by: string | null
  completed: boolean
  completed_at: string | null
  completed_note: string | null
  created_by: string | null
  source: 'manual' | 'runner_flag' | 'wo_flag'
  source_id: string | null
  source_label: string | null
  due_date: string | null
  photo_url: string | null
  sort_order: number
  deleted_at: string | null
  created_at: string
  updated_at: string
  // Flags merge (2026-09-15, migration 20260915140000): a task IS a flag.
  // kind decides department by trigger; studio is where it is; done_vendor /
  // done_cost are what Done collects on tech flags; created_by_name carries
  // the runner's initials through from the checklist.
  studio?: FlagStudio | null
  kind?: FlagKind
  department?: FlagDepartment
  done_vendor?: string | null
  done_cost?: number | null
  created_by_name?: string | null
  is_private?: boolean
}

export type FlagKind = 'facility' | 'gear' | 'clients_billing' | 'office'
export type FlagDepartment = 'tech' | 'admin'
export type FlagStudio = 'paramount' | 'ameraycan' | 'encore' | 'track'

export interface DashboardTaskComment {
  id: string
  task_id: string
  text: string | null
  photo_url: string | null
  created_by_name: string | null
  created_at: string
}

export interface UserProfile {
  id: string
  auth_user_id: string | null
  email: string
  display_name: string
  initials?: string | null
  role: 'owner' | 'manager' | 'billing' | 'asst_manager' | 'tech' | 'runner'
  created_at: string
  updated_at: string | null
  deleted_at: string | null
  /** set = login frozen (v1.68.0): PIN refused but kept; Hiring › Staff */
  frozen_at?: string | null
  sop_acknowledged?: boolean
  /** job title on the roster (hr_positions.title); set by a hiring case */
  position_title?: string | null
}

export interface Flag {
  id: string
  studio: string
  source: 'runner_flag' | 'wo_flag' | 'manual'
  source_id: string | null
  source_label: string | null
  runner_note: string | null
  category: 'facility_general' | 'gear_equipment' | 'client_billing' | null
  status: 'pending' | 'acknowledged' | 'resolved'
  acknowledged_by: string | null
  acknowledged_at: string | null
  acknowledged_note: string | null
  resolved_by: string | null
  resolved_at: string | null
  resolved_note: string | null
  resolved_vendor: string | null
  resolved_cost: number | null
  deleted_at: string | null
  created_at: string
  updated_at: string
}

export interface FlagComment {
  id: string
  flag_id: string
  text: string | null
  photo_url: string | null
  created_by_name: string | null
  created_at: string
}

export interface CampaignResult {
  email: string
  name: string
  status: 'sent' | 'failed' | 'skipped'
  error?: string
}

export interface EmailCampaign {
  id: string
  subject: string
  body: string
  segment_tags: string[]
  segment_statuses: string[]
  segment_billing: string | null
  recipient_count: number
  sent_by: string
  sent_at: string
  results: CampaignResult[]
}
