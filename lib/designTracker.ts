// ─────────────────────────────────────────────────────────────────────────────
// Nadine's design tracker — the shared rules (Eli, 2026-12-07).
//
// Two surfaces show the same tracker: the office side (/nadines → Design,
// Supabase + RLS) and the designer's link (/design/<token>, through
// /api/design). Both import THIS file for the status words, the money and
// hours sums and the checks on what gets typed in, so the two sides cannot
// disagree about a total or about what a valid item is. No Supabase import
// here on purpose: the server route uses it too.
//
// The deal it mirrors (the signed agreement is the source of truth, this is
// its bookkeeping): a flat fee covers the first `included_hours`; more hours
// are billed at `hourly_rate` but only inside blocks Eli approved first; the
// furnishings budget is separate from her fee and Eli buys everything.
// Migration 20261207120000.
// ─────────────────────────────────────────────────────────────────────────────

export const DESIGN_STATUSES = [
  'proposed', 'approved', 'ordered', 'delivered', 'installed', 'declined', 'returned',
] as const
export type DesignStatus = (typeof DESIGN_STATUSES)[number]

export const STATUS_LABEL: Record<DesignStatus, string> = {
  proposed: 'Proposed',
  approved: 'Approved',
  ordered: 'Ordered',
  delivered: 'Delivered',
  installed: 'Installed',
  declined: 'Declined',
  returned: 'Returned',
}

/** Money that is spoken for: Eli said yes, whether or not it has been bought. */
export const COMMITTED: DesignStatus[] = ['approved', 'ordered', 'delivered', 'installed']
/** Off the list for money purposes. */
export const CLOSED: DesignStatus[] = ['declined', 'returned']

/** The rooms, in the order Eli gave them (2026-12-07). Each is a big tab over the list. */
export const DESIGN_AREAS = [
  'Entrance', 'Lobby', 'Main room', 'South mezz', 'North mezz', 'Green room', 'Bathrooms', 'Misc',
]
/** What a selection can be at, in order. */
export const SELECTION_STEPS: DesignStatus[] = ['approved', 'ordered', 'delivered', 'installed']
export const DESIGN_CATEGORIES = [
  'Furniture', 'Lighting', 'Rugs & textiles', 'Art & decor', 'Drapery',
  'Hardware & fixtures', 'Plants', 'Other',
]

export type DesignItem = {
  id: string
  item_no: number
  area: string
  category: string | null
  name: string
  vendor: string | null
  link: string | null
  qty: number
  unit_cost: number | null
  actual_total: number | null
  status: DesignStatus
  note: string | null
  eta: string | null
  order_ref: string | null
  from_link: boolean
  created_by: string | null
  updated_by: string | null
  status_by: string | null
  status_at: string | null
  created_at: string
  updated_at: string
  deleted_at: string | null
}
export type DesignHour = {
  id: string
  work_date: string
  hours: number
  description: string
  from_link: boolean
  logged_by: string | null
  created_at: string
  deleted_at: string | null
}
export type DesignBlock = { id: string; hours: number; note: string | null; approved_by: string | null; approved_at: string }
export type DesignLogLine = { id: string; action: string; by_name: string | null; created_at: string }
export type DesignTerms = {
  designer_name: string | null
  budget_low: number
  budget_high: number
  flat_fee: number
  included_hours: number
  hourly_rate: number
  block_hours: number
}
export type DesignData = {
  terms: DesignTerms
  items: DesignItem[]
  hours: DesignHour[]
  blocks: DesignBlock[]
  log: DesignLogLine[]
}

/** Postgres numerics arrive as strings through PostgREST. One door for all of them. */
export function num(v: unknown): number {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''))
  return isFinite(n) ? n : 0
}
const numOrNull = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : num(v))

export function normItem(r: Record<string, unknown>): DesignItem {
  return { ...(r as unknown as DesignItem), qty: num(r.qty) || 1, unit_cost: numOrNull(r.unit_cost), actual_total: numOrNull(r.actual_total) }
}
export function normHour(r: Record<string, unknown>): DesignHour {
  return { ...(r as unknown as DesignHour), hours: num(r.hours) }
}
export function normBlock(r: Record<string, unknown>): DesignBlock {
  return { ...(r as unknown as DesignBlock), hours: num(r.hours) }
}
export function normTerms(r: Record<string, unknown> | null | undefined): DesignTerms {
  return {
    designer_name: (r?.designer_name as string | null) ?? null,
    budget_low: r ? num(r.budget_low) : 20000,
    budget_high: r ? num(r.budget_high) : 25000,
    flat_fee: r ? num(r.flat_fee) : 5000,
    included_hours: r ? num(r.included_hours) : 25,
    hourly_rate: r ? num(r.hourly_rate) : 150,
    block_hours: r ? num(r.block_hours) : 10,
  }
}

/** What an item costs: what was actually paid once that is known, else the
 *  estimate (quantity × unit cost). An item with neither counts as 0 and is
 *  reported separately as "no price yet" so a blank never hides in a total. */
export function itemCost(i: Pick<DesignItem, 'qty' | 'unit_cost' | 'actual_total'>): number {
  if (i.actual_total !== null) return i.actual_total
  if (i.unit_cost !== null) return round2(i.qty * i.unit_cost)
  return 0
}
export const round2 = (n: number) => Math.round(n * 100) / 100

export type DesignSummary = {
  committed: number
  proposed: number
  unpriced: number
  counts: Record<DesignStatus, number>
  hoursUsed: number
  hoursAllowed: number
  hoursLeft: number
  extraHours: number
  extraFee: number
  feeToDate: number
  overApproved: boolean
}

export function summarize(d: Pick<DesignData, 'terms' | 'items' | 'hours' | 'blocks'>): DesignSummary {
  const counts = Object.fromEntries(DESIGN_STATUSES.map(s => [s, 0])) as Record<DesignStatus, number>
  let committed = 0
  let proposed = 0
  let unpriced = 0
  for (const i of d.items) {
    counts[i.status] += 1
    if (CLOSED.includes(i.status)) continue
    if (i.actual_total === null && i.unit_cost === null) unpriced += 1
    if (COMMITTED.includes(i.status)) committed += itemCost(i)
    else proposed += itemCost(i)
  }
  const hoursUsed = round2(d.hours.reduce((a, h) => a + h.hours, 0))
  const hoursAllowed = round2(d.terms.included_hours + d.blocks.reduce((a, b) => a + b.hours, 0))
  const extraHours = round2(Math.max(0, hoursUsed - d.terms.included_hours))
  const extraFee = round2(extraHours * d.terms.hourly_rate)
  return {
    committed: round2(committed),
    proposed: round2(proposed),
    unpriced,
    counts,
    hoursUsed,
    hoursAllowed,
    hoursLeft: round2(hoursAllowed - hoursUsed),
    extraHours,
    extraFee,
    feeToDate: round2(d.terms.flat_fee + extraFee),
    overApproved: hoursUsed > hoursAllowed,
  }
}

// ── What gets typed in ──────────────────────────────────────────────────────
// The same checks run in the browser (so the message is immediate) and in the
// server route (because the browser is not trusted).

export type ItemDraft = {
  name: string
  area: string
  category: string | null
  vendor: string | null
  link: string | null
  qty: number
  unit_cost: number | null
  note: string | null
}
// One flat shape, not a union: this repo runs with `strict: false`, and without
// strictNullChecks TypeScript does not narrow a union on `!c.ok`.
type Checked<T> = { ok: boolean; value: T; error: string }
const bad = <T,>(error: string): Checked<T> => ({ ok: false, value: null as unknown as T, error })

const text = (v: unknown, max: number): string | null => {
  const s = typeof v === 'string' ? v.trim().slice(0, max) : ''
  return s || null
}

export function checkItemDraft(raw: Record<string, unknown>): Checked<ItemDraft> {
  const name = text(raw.name, 200)
  if (!name) return bad('Give the item a name.')
  const qty = num(raw.qty)
  if (!(qty > 0) || qty > 10000) return bad('Quantity must be more than zero.')
  const unit = numOrNull(raw.unit_cost)
  if (unit !== null && (unit < 0 || unit > 1000000)) return bad('That unit cost does not look right.')
  // SEVERAL LINKS PER ITEM (Eli, 2026-12-07: "need place for links for each
  // item"). They live one per line in the single `link` column, so no new
  // table: linksOf() is the only way to read them back out.
  const lines = (typeof raw.link === 'string' ? raw.link : '').split(/\s+/).map(l => l.trim()).filter(Boolean)
  if (lines.length > MAX_LINKS) return bad(`Up to ${MAX_LINKS} links per item.`)
  for (const l of lines) {
    if (!/^https?:\/\/\S+$/i.test(l) || l.length > 600) return bad('Each link must start with http:// or https:// (one per line).')
  }
  const link = lines.length ? lines.join('\n') : null
  return {
    ok: true,
    error: '',
    value: {
      name,
      area: text(raw.area, 60) || 'Misc',
      category: text(raw.category, 60),
      vendor: text(raw.vendor, 120),
      link,
      qty,
      unit_cost: unit,
      note: text(raw.note, 2000),
    },
  }
}

export const MAX_LINKS = 6
/** An item's links, in order. Only http(s) ones, so a row can never carry a script link. */
export function linksOf(link: string | null | undefined): string[] {
  return (link ?? '').split(/\s+/).filter(l => /^https?:\/\//i.test(l))
}
/** A short name for a link: the site it points at. */
export function linkName(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return 'link' }
}

export type HoursDraft = { work_date: string; hours: number; description: string }

export function checkHoursDraft(raw: Record<string, unknown>): Checked<HoursDraft> {
  const work_date = typeof raw.work_date === 'string' ? raw.work_date : ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(work_date)) return bad('Pick the day the work was done.')
  const hours = num(raw.hours)
  if (!(hours > 0) || hours > 24) return bad('Hours must be between 0.25 and 24.')
  // Quarter hours, the same step the agreement bills in.
  if (Math.abs(hours * 4 - Math.round(hours * 4)) > 1e-9) return bad('Log time in quarter hours (0.25, 0.5, 0.75).')
  const description = text(raw.description, 500)
  if (!description) return bad('Say what the time was spent on.')
  return { ok: true, error: '', value: { work_date, hours, description } }
}

/** 48 hex characters. Minted in the browser on the office side. */
export function newShareToken(): string {
  const b = new Uint8Array(24)
  crypto.getRandomValues(b)
  return Array.from(b).map(x => x.toString(16).padStart(2, '0')).join('')
}
export const SHARE_TOKEN_RE = /^[a-f0-9]{48}$/
