// Server-side pieces every campaign route shares (v1.65.0). Server only: this
// file holds the service-role client. Never import it from a 'use client' file
// (selftest checks the key stays in server files).
//
// THE LIST IS BUILT HERE, ON THE SERVER. Until v1.65.0 the browser posted its
// own recipient list to /api/send-campaign and the server mailed whatever it
// was given. Now the browser sends only WHICH list, and loadContacts() works
// out who is on it with the same lib/contacts.ts the Contacts page draws from,
// plus the suppression table. The count the person confirmed is checked
// against the count built here before anything is queued.
import { NextRequest, NextResponse } from 'next/server'
import { createClient, SupabaseClient } from '@supabase/supabase-js'
import { buildContacts, CtAdd, CtBooking, CtClient, CtLead, CtPerson } from '@/lib/contacts'
import { MAIL_FROM_DEFAULT } from '@/lib/sendMail'

export const CAMPAIGN_BUCKET = 'campaign-assets'

export function adminClient(): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
}

export type Owner = { email: string; name: string }

/** Campaigns are an owner's. Same session check as the other mail routes. */
export async function requireOwner(req: NextRequest, db: SupabaseClient): Promise<{ owner: Owner } | { res: NextResponse }> {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (!token) return { res: NextResponse.json({ error: 'Not signed in.' }, { status: 401 }) }
  const { data: userData, error: userErr } = await db.auth.getUser(token)
  if (userErr || !userData?.user) return { res: NextResponse.json({ error: 'Not signed in.' }, { status: 401 }) }
  const { data: me } = await db.from('user_profiles').select('role, email, display_name').eq('auth_user_id', userData.user.id).limit(1)
  const row = me?.[0]
  if (row?.role !== 'owner') return { res: NextResponse.json({ error: 'Not allowed.' }, { status: 403 }) }
  const email = String(row.email || userData.user.email || '').trim()
  return { owner: { email, name: String(row.display_name || '').trim() || email } }
}

/** Where links in an email point. Set NEXT_PUBLIC_APP_URL in production so a
 *  link never carries a preview deployment's address. */
export function appOrigin(fallback: string): string {
  return (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_BASE_URL || fallback).replace(/\/+$/, '')
}

export function mailFrom(): string {
  return process.env.MAIL_FROM || MAIL_FROM_DEFAULT
}

export function laToday(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })
}

/** Read a whole table past the 1,000-row page. Throws on any failed page: a
 *  short list must never be mistaken for the whole list. */
async function readAll<T>(label: string, page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = []
  const BATCH = 1000
  for (let from = 0; ; from += BATCH) {
    const { data, error } = await page(from, from + BATCH - 1)
    if (error) throw new Error(`${label}: ${error.message}`)
    const rows = (data || []) as T[]
    out.push(...rows)
    if (rows.length < BATCH) return out
  }
}

export async function loadContacts(db: SupabaseClient) {
  const [leads, clients, people, bookings, suppressed, adds] = await Promise.all([
    readAll<CtLead>('leads', (a, b) => db.from('leads')
      .select('id, fname, lname, email, status, billing, booking, client_id, tags, email_opt_out, all_star, created_at, session_date')
      .order('id').range(a, b)),
    readAll<CtClient>('clients', (a, b) => db.from('clients')
      .select('id, type, name, fname, lname, email, phone, tags, email_opt_out, all_star, created_at')
      .order('id').range(a, b)),
    readAll<CtPerson>('client_contacts', (a, b) => db.from('client_contacts')
      .select('id, client_id, fname, lname, email').order('id').range(a, b)),
    readAll<CtBooking>('bookings', (a, b) => db.from('bookings')
      .select('client_id, work_order_id, start_date, status, session_type, email')
      .not('client_id', 'is', null).order('id').range(a, b)),
    readAll<{ email: string; reason: string | null }>('email_suppressions', (a, b) => db.from('email_suppressions')
      .select('email, reason').order('email').range(a, b)),
    // People put on a list by hand (v1.67.0). The page reads the same table, so
    // the number on the button and the number here still come from one rule.
    readAll<CtAdd>('contact_list_adds', (a, b) => db.from('contact_list_adds')
      .select('email, name, list_key').order('id').range(a, b)),
  ])
  return buildContacts({ leads, clients, people, bookings, suppressed, adds, today: laToday() })
}

/** One call to Resend. Plain fetch, like lib/sendMail. */
export async function resendPost(path: string, payload: unknown, idempotencyKey?: string): Promise<{ ok: boolean; status: number; json: unknown; text: string }> {
  const key = process.env.RESEND_API_KEY
  if (!key) return { ok: false, status: 503, json: null, text: 'RESEND_API_KEY is not set' }
  try {
    const res = await fetch(`https://api.resend.com${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: JSON.stringify(payload),
    })
    const text = await res.text().catch(() => '')
    let json: unknown = null
    try { json = text ? JSON.parse(text) : null } catch { /* not JSON */ }
    return { ok: res.ok, status: res.status, json, text: text.slice(0, 400) }
  } catch (e: unknown) {
    return { ok: false, status: 0, json: null, text: e instanceof Error ? e.message : 'network error' }
  }
}

/** Add an address to the never-email list. The first reason recorded stays. */
export async function suppress(db: SupabaseClient, email: string, reason: 'unsubscribed' | 'bounced' | 'complained', campaignId: string | null) {
  const e = email.trim().toLowerCase()
  if (!e) return
  await db.from('email_suppressions').upsert(
    { email: e, reason, campaign_id: campaignId },
    { onConflict: 'email', ignoreDuplicates: true },
  )
}

/** Pull one scheduled email back before Resend sends it. True if Resend agreed. */
export async function resendCancel(resendId: string): Promise<{ ok: boolean; status: number; text: string }> {
  const res = await resendPost(`/emails/${encodeURIComponent(resendId)}/cancel`, {})
  return { ok: res.ok, status: res.status, text: res.text }
}

/** Someone who unsubscribes, bounces or complains may have a scheduled email
 *  already waiting at Resend from another campaign. Pull those back too, so
 *  "unsubscribe" means the next email does not arrive. Best effort: a failure
 *  here must never stop the unsubscribe itself. */
export async function cancelPendingFor(db: SupabaseClient, email: string) {
  const e = email.trim().toLowerCase()
  if (!e) return
  try {
    const { data } = await db.from('email_campaign_recipients')
      .select('id, resend_id').eq('email', e).eq('status', 'scheduled').limit(20)
    for (const row of (data || []) as { id: string; resend_id: string | null }[]) {
      if (!row.resend_id) continue
      const res = await resendCancel(row.resend_id)
      if (res.ok) await db.from('email_campaign_recipients').update({ status: 'cancelled', error: 'Unsubscribed before it was sent' }).eq('id', row.id)
    }
  } catch { /* the unsubscribe still stands */ }
}
