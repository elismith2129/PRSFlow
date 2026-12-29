// POST /api/campaigns/cancel { id } — pull a scheduled campaign back.
//
// A scheduled campaign's emails are already at Resend, one per person, each
// waiting for its send time. Resend has no "cancel the lot" for these, so this
// cancels them one at a time and marks each recipient row 'cancelled'. For a
// big list that is thousands of calls, so, like sending, it works inside a time
// budget, answers with how many remain, and the page calls again until none do.
//
// The campaign is marked 'cancelling' on the first call so the archive shows
// it and offers "Finish cancelling" if the tab is closed part-way.
// An email Resend refuses to cancel (it has already gone, most likely) is
// marked sent, not left in limbo. A 429 or a 5xx stops the run with the rest
// still scheduled: STILL GOING OUT unless the run is finished. The page says so.
import { NextRequest, NextResponse } from 'next/server'
import { adminClient, requireOwner, resendCancel } from '@/lib/server/campaigns'

export const maxDuration = 60
const TIME_BUDGET_MS = 42_000
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export async function POST(req: NextRequest) {
  const started = Date.now()
  const db = adminClient()
  const auth = await requireOwner(req, db)
  if ('res' in auth) return auth.res
  let body: { id?: string }
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Invalid request body' }, { status: 400 }) }
  const id = String(body.id || '')

  const { data } = await db.from('email_campaigns').select('id, status').eq('id', id).limit(1)
  const c = data?.[0]
  if (!c) return NextResponse.json({ error: 'That campaign was not found.' }, { status: 404 })
  if (c.status !== 'scheduled' && c.status !== 'cancelling') return NextResponse.json({ error: 'Only a scheduled campaign can be cancelled.' }, { status: 400 })
  if (c.status === 'scheduled') {
    const { error } = await db.from('email_campaigns').update({ status: 'cancelling' }).eq('id', id).eq('status', 'scheduled')
    if (error) return NextResponse.json({ error: `Could not start: ${error.message}` }, { status: 500 })
  }

  let cancelled = 0
  let gone = 0
  let stuck = ''
  outer: while (Date.now() - started < TIME_BUDGET_MS) {
    const { data: rows, error } = await db.from('email_campaign_recipients')
      .select('id, resend_id').eq('campaign_id', id).eq('status', 'scheduled').order('id').limit(50)
    if (error) { stuck = error.message; break }
    const batch = (rows || []) as { id: string; resend_id: string | null }[]
    if (batch.length === 0) break
    for (const r of batch) {
      if (Date.now() - started >= TIME_BUDGET_MS) break outer
      let res = r.resend_id ? await resendCancel(r.resend_id) : { ok: true, status: 200, text: '' }
      for (let attempt = 0; !res.ok && (res.status === 429 || res.status >= 500 || res.status === 0) && attempt < 3; attempt++) {
        await sleep(1200 * (attempt + 1))
        res = await resendCancel(String(r.resend_id))
      }
      if (!res.ok && (res.status === 429 || res.status >= 500 || res.status === 0)) { stuck = `Resend answered ${res.status || 'nothing'}: ${res.text}`; break outer }
      const patch = res.ok
        ? { status: 'cancelled' }
        : { status: 'sent', sent_at: new Date().toISOString(), error: `Could not be cancelled (${res.status}): ${res.text}`.slice(0, 300) }
      const { error: upErr } = await db.from('email_campaign_recipients').update(patch).eq('id', r.id)
      if (upErr) { stuck = upErr.message; break outer }
      if (res.ok) cancelled += 1; else gone += 1
      await sleep(250)
    }
  }

  const { count } = await db.from('email_campaign_recipients')
    .select('id', { count: 'exact', head: true }).eq('campaign_id', id).eq('status', 'scheduled')
  const left = count ?? 0
  if (left === 0 && !stuck) await db.from('email_campaigns').update({ status: 'cancelled' }).eq('id', id).eq('status', 'cancelling')
  return NextResponse.json({ cancelled, already_sent: gone, remaining: left, stuck: stuck || null })
}
