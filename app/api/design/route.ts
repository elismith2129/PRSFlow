// ─────────────────────────────────────────────────────────────────────────────
// /api/design — the designer's side of the Nadine's design tracker
// (Eli, 2026-12-07; migration 20261207120000).
//
// The designer is an outside consultant with NO PRSFlo login. She opens
// /design/<token>; that page reads and writes through this route and nothing
// else. The 48-hex token in design_settings.share_token is the whole gate,
// the same idea as a registration link, and Eli can turn it off or replace it
// from /nadines → Design → Setup.
//
// NO AGREEMENT SCREEN (Eli, 2026-12-08: "this create a designer thing is too
// much. i just want the tracker we built and then just a pdf contract for
// her"). v1.59.0 made her agree to a text contract here before anything
// opened; that is gone. The contract is a PDF the two of them sign outside the
// app. The link opens the tracker straight away.
//
// WHAT THE LINK CAN DO (checked here, every time, whatever the page sends):
//   · read the tracker: items, hours, approved blocks, the log, the deal's numbers
//   · add an item to a room (it lands as Proposed)
//   · edit it while it is still Proposed; once Eli approves it, only its note
//   · withdraw a Proposed item
//   · log hours, up to the hours approved so far, never past them
//   · remove an hours line she logged in the last 24 hours
// WHAT IT CANNOT DO: approve or decline anything, change a status, enter what
// was paid, approve hours, change the deal's numbers, or see the share token.
// Those are the office's, through RLS on the tables.
//
// It touches five design_* tables (settings, items, hours, hour blocks, log)
// and the rate-limit table. Nothing else. design_agreements exists in the
// database from v1.59.0 and is no longer read or written by anything.
// ─────────────────────────────────────────────────────────────────────────────
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { checkRateLimit } from '@/lib/rateLimit'
import {
  SHARE_TOKEN_RE, checkItemDraft, checkHoursDraft, normTerms, normItem, normHour, normBlock,
  summarize, type DesignData, type DesignLogLine,
} from '@/lib/designTracker'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Service-role client. SERVER-ONLY: it bypasses RLS.
const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } },
)

const NO_STORE = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' }
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE })

/** The settings row if (and only if) the token is the live one. */
async function gate(token: string | null | undefined) {
  if (!token || !SHARE_TOKEN_RE.test(token)) return null
  const { data } = await supabaseAdmin
    .from('design_settings')
    .select('designer_name, budget_low, budget_high, flat_fee, included_hours, hourly_rate, block_hours')
    .eq('id', 1).eq('share_token', token).limit(1)
  return data?.[0] ?? null
}

async function readAll(settings: Record<string, unknown>): Promise<DesignData | null> {
  const [i, h, b, l] = await Promise.all([
    supabaseAdmin.from('design_items').select('*').is('deleted_at', null).order('item_no'),
    supabaseAdmin.from('design_hours').select('*').is('deleted_at', null).order('work_date', { ascending: false }).order('created_at', { ascending: false }),
    supabaseAdmin.from('design_hour_blocks').select('*').order('approved_at'),
    supabaseAdmin.from('design_log').select('*').order('created_at', { ascending: false }).limit(150),
  ])
  if (i.error || h.error || b.error || l.error) return null
  return {
    terms: normTerms(settings),
    items: (i.data ?? []).map(normItem),
    hours: (h.data ?? []).map(normHour),
    blocks: (b.data ?? []).map(normBlock),
    log: (l.data ?? []) as DesignLogLine[],
  }
}

// A log line that fails must not undo the change it describes (the change is
// already saved and the person has been told so), but it must not vanish
// quietly either: it goes to the server log, where Vercel keeps it.
async function logLine(action: string, by: string) {
  const { error } = await supabaseAdmin.from('design_log').insert({ action, by_name: by })
  if (error) console.error('[design] log line not written:', action, error.message)
}

// ─── GET /api/design?token=… ────────────────────────────────────────────────
export async function GET(req: NextRequest) {
  const settings = await gate(req.nextUrl.searchParams.get('token'))
  if (!settings) return json({ state: 'invalid' }, 404)
  const data = await readAll(settings)
  if (!data) return json({ state: 'error', error: 'Could not load the tracker. Try again in a moment.' }, 500)
  return json({ state: 'ok', data })
}

// ─── POST /api/design ───────────────────────────────────────────────────────
// JSON body: { token, action, ... }
export async function POST(req: NextRequest) {
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return json({ error: 'Invalid request.' }, 400) }

  const settings = await gate(body.token as string | undefined)
  if (!settings) return json({ error: 'This link is no longer active. Ask Eli for a new one.' }, 404)

  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown'
  const rl = await checkRateLimit(supabaseAdmin, 'design', ip, 60, 60_000)
  if (!rl.allowed) return json({ error: `Too many changes at once. Try again in ${rl.retryAfter} seconds.` }, 429)

  const by = (settings.designer_name as string | null)?.trim() || 'Designer'
  const action = String(body.action || '')
  const id = typeof body.id === 'string' ? body.id : ''

  if (action === 'item_add') {
    const c = checkItemDraft((body.item ?? {}) as Record<string, unknown>)
    if (!c.ok) return json({ error: c.error }, 400)
    const { data, error } = await supabaseAdmin.from('design_items')
      .insert({ ...c.value, status: 'proposed', from_link: true, created_by: by, updated_by: by })
      .select('item_no').limit(1)
    if (error) return json({ error: 'The item was NOT saved. Try again.' }, 500)
    await logLine(`Proposed #${data?.[0]?.item_no} ${c.value.name} (${c.value.area})`, by)
    return json({ ok: true })
  }

  if (action === 'item_edit' || action === 'item_withdraw') {
    const { data: rows } = await supabaseAdmin.from('design_items')
      .select('id, item_no, name, status, note').eq('id', id).is('deleted_at', null).limit(1)
    const row = rows?.[0]
    if (!row) return json({ error: 'That item is no longer on the list.' }, 404)

    if (action === 'item_withdraw') {
      if (row.status !== 'proposed') return json({ error: 'Only a Proposed item can be withdrawn. Ask Eli about this one.' }, 409)
      // The status is in the WHERE so an approval that lands between the read
      // and this write wins: nothing Eli approved is ever withdrawn from under him.
      const { data: gone, error } = await supabaseAdmin.from('design_items')
        .update({ deleted_at: new Date().toISOString(), updated_by: by })
        .eq('id', id).eq('status', 'proposed').select('id')
      if (error) return json({ error: 'The item was NOT withdrawn. Try again.' }, 500)
      if (!gone?.length) return json({ error: 'Eli just changed this item. Refresh and look again.' }, 409)
      await logLine(`Withdrew #${row.item_no} ${row.name}`, by)
      return json({ ok: true })
    }

    const c = checkItemDraft((body.item ?? {}) as Record<string, unknown>)
    if (!c.ok) return json({ error: c.error }, 400)
    const now = new Date().toISOString()
    if (row.status === 'proposed') {
      const { data: done, error } = await supabaseAdmin.from('design_items')
        .update({ ...c.value, updated_by: by, updated_at: now })
        .eq('id', id).eq('status', 'proposed').select('id')
      if (error) return json({ error: 'The change was NOT saved. Try again.' }, 500)
      if (!done?.length) return json({ error: 'Eli just changed this item. Refresh and look again.' }, 409)
      await logLine(`Edited #${row.item_no} ${c.value.name}`, by)
      return json({ ok: true })
    }
    // Past Proposed the spec is locked: what Eli approved is what gets bought.
    // The note stays open so she can still leave a remark on it.
    if ((c.value.note ?? '') === (row.note ?? '')) return json({ ok: true })
    const { error } = await supabaseAdmin.from('design_items')
      .update({ note: c.value.note, updated_by: by, updated_at: now }).eq('id', id)
    if (error) return json({ error: 'The note was NOT saved. Try again.' }, 500)
    await logLine(`Note on #${row.item_no} ${row.name}`, by)
    return json({ ok: true })
  }

  if (action === 'hours_add') {
    const c = checkHoursDraft((body.entry ?? {}) as Record<string, unknown>)
    if (!c.ok) return json({ error: c.error }, 400)
    const data = await readAll(settings)
    if (!data) return json({ error: 'Could not check the hours. Try again.' }, 500)
    const s = summarize(data)
    // The agreement: hours past the included ones are billable only inside a
    // block Eli approved FIRST. So the log refuses the hour that would cross
    // the line, instead of recording it and arguing about it at invoice time.
    if (s.hoursUsed + c.value.hours > s.hoursAllowed + 1e-9) {
      const left = Math.max(0, s.hoursLeft)
      return json({
        error: left > 0
          ? `Only ${left} approved hour${left === 1 ? '' : 's'} left. Log up to that, and ask Eli to approve the next block.`
          : 'All approved hours are used. Ask Eli to approve the next block before logging more.',
      }, 409)
    }
    const { error } = await supabaseAdmin.from('design_hours')
      .insert({ ...c.value, from_link: true, logged_by: by })
    if (error) return json({ error: 'The hours were NOT saved. Try again.' }, 500)
    await logLine(`Logged ${c.value.hours} h on ${c.value.work_date}: ${c.value.description}`, by)
    return json({ ok: true })
  }

  if (action === 'hours_remove') {
    const { data: rows } = await supabaseAdmin.from('design_hours')
      .select('id, hours, work_date, from_link, created_at').eq('id', id).is('deleted_at', null).limit(1)
    const row = rows?.[0]
    if (!row) return json({ error: 'That line is no longer in the log.' }, 404)
    const fresh = Date.now() - new Date(row.created_at).getTime() < 24 * 60 * 60 * 1000
    if (!row.from_link || !fresh) return json({ error: 'A line can be removed for 24 hours after it is logged. Ask Eli to remove this one.' }, 409)
    const { error } = await supabaseAdmin.from('design_hours')
      .update({ deleted_at: new Date().toISOString() }).eq('id', id)
    if (error) return json({ error: 'The line was NOT removed. Try again.' }, 500)
    await logLine(`Removed ${row.hours} h logged for ${row.work_date}`, by)
    return json({ ok: true })
  }

  return json({ error: 'Unknown action.' }, 400)
}
