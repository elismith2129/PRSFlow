// Staff access, server side (v1.68.0, 2026-12-30). Server only: every caller
// passes the service-role client from lib/server/campaigns.ts adminClient().
// Never import this from a 'use client' file.
//
// Eli: "id like to be able to do this in the app. a list of active employees
// and the ability to remove access, terminate access etc." Until now a login
// was made with scripts/set-pins.mjs from a terminal and removed by hand in
// SQL (Kovan, Oct 29; Elise, Dec 30).
//
// WHAT EACH ACT DOES
//   remove   deleted_at set · staff_pins row deleted · auth account banned and
//            its password scrambled. History (work orders, notes) is untouched:
//            the profile row stays, it is only marked.
//   restore  deleted_at cleared · auth unbanned · a NEW PIN dealt.
//   freeze   frozen_at set · auth banned. The PIN row is kept, so unfreeze
//            gives the same PIN back.
//   new PIN  fresh random password on the auth account, fresh six-digit PIN.
//
// A PIN is hashed IN THE DATABASE (set_staff_pin, pgcrypto) rather than with
// bcryptjs here: bcryptjs is a dev dependency, and its $2b$ hashes are the
// ones crypt() silently no-matched on launch night (Aug 20). The same RPC
// refuses a PIN someone else already holds.
//
// A banned account cannot get a new session, but one already open keeps
// working until its token runs out (up to an hour). hooks/useUserProfile.ts
// signs a removed or frozen person out the next time any page loads.
import { randomBytes, randomInt } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'

export const STAFF_ROLES = ['owner', 'manager', 'billing', 'asst_manager', 'tech', 'runner'] as const
export type StaffRole = typeof STAFF_ROLES[number]

/** Same guessable set as scripts/set-pins.mjs. */
const BANNED = new Set([
  '000000', '111111', '222222', '333333', '444444', '555555', '666666', '777777', '888888', '999999',
  '123456', '654321', '012345', '543210', '123123', '456456', '789789', '121212', '696969', '112233',
  '111222', '101010', '159753', '357951', '258025', '098765',
])

/** About a hundred years: the admin API has no "forever". */
const BAN_FOREVER = '876000h'

export type StaffProfileRow = {
  id: string
  email: string | null
  display_name: string | null
  initials: string | null
  role: StaffRole
  auth_user_id: string | null
  position_title: string | null
  created_at: string | null
  deleted_at: string | null
  frozen_at: string | null
  last_seen_at: string | null
}

export const PROFILE_COLS = 'id, email, display_name, initials, role, auth_user_id, position_title, created_at, deleted_at, frozen_at, last_seen_at'

function newPassword(): string {
  return randomBytes(24).toString('base64url')
}

export async function getProfile(db: SupabaseClient, id: string): Promise<StaffProfileRow | null> {
  const { data, error } = await db.from('user_profiles').select(PROFILE_COLS).eq('id', id).limit(1)
  if (error) throw new Error(`Reading the person: ${error.message}`)
  return (data?.[0] as StaffProfileRow | undefined) ?? null
}

/** Every auth account, keyed by id. Pages of 200, the way set-pins.mjs reads them. */
export async function listAuthUsers(db: SupabaseClient): Promise<Map<string, { email: string; last_sign_in_at: string | null }>> {
  const out = new Map<string, { email: string; last_sign_in_at: string | null }>()
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 })
    if (error) throw new Error(`Reading the sign-in accounts: ${error.message}`)
    const users = data?.users ?? []
    for (const u of users) out.set(u.id, { email: (u.email ?? '').trim().toLowerCase(), last_sign_in_at: u.last_sign_in_at ?? null })
    if (users.length < 200) break
  }
  return out
}

/** The person's auth account: the linked one, one adopted by email, or a new one. */
export async function ensureAuthAccount(db: SupabaseClient, p: StaffProfileRow): Promise<string> {
  if (p.auth_user_id) return p.auth_user_id
  const email = (p.email ?? '').trim().toLowerCase()
  if (!email) throw new Error('This person has no email on file, so a login cannot be made.')
  let authId: string | null = null
  const all = await listAuthUsers(db)
  for (const [id, u] of all) if (u.email === email) { authId = id; break }
  if (!authId) {
    const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true, password: newPassword() })
    if (error || !data?.user) throw new Error(`Making the sign-in account: ${error?.message ?? 'no account came back'}`)
    authId = data.user.id
  }
  const { error: linkErr } = await db.from('user_profiles').update({ auth_user_id: authId }).eq('id', p.id)
  if (linkErr) throw new Error(`Linking the sign-in account: ${linkErr.message}`)
  return authId
}

/** Ban or unban. A ban stops any new session; `scramble` also changes the password. */
export async function setBan(db: SupabaseClient, authId: string | null, banned: boolean, scramble = false): Promise<void> {
  if (!authId) return
  const attrs: { ban_duration: string; password?: string } = { ban_duration: banned ? BAN_FOREVER : 'none' }
  if (scramble) attrs.password = newPassword()
  const { error } = await db.auth.admin.updateUserById(authId, attrs)
  if (error) throw new Error(`${banned ? 'Blocking' : 'Unblocking'} the sign-in account: ${error.message}`)
}

/** Fresh password on the auth account and a fresh unique PIN. Returns the PIN,
 *  which is the only time anyone sees it. */
export async function dealPin(db: SupabaseClient, p: StaffProfileRow): Promise<string> {
  const authId = await ensureAuthAccount(db, p)
  const password = newPassword()
  const { error: pwErr } = await db.auth.admin.updateUserById(authId, { password, ban_duration: 'none' })
  if (pwErr) throw new Error(`Setting the sign-in account: ${pwErr.message}`)
  for (let tries = 0; tries < 40; tries++) {
    const pin = String(randomInt(0, 1000000)).padStart(6, '0')
    if (BANNED.has(pin)) continue
    const { data, error } = await db.rpc('set_staff_pin', { p_profile_id: p.id, p_pin: pin, p_password: password })
    if (error) throw new Error(`Saving the PIN: ${error.message}`)
    if (data === true) return pin
  }
  throw new Error('Could not find a free PIN. Press New PIN again.')
}

export function initialsOf(name: string): string {
  return name.trim().split(/\s+/).map(w => w[0] ?? '').join('').toUpperCase().slice(0, 3)
}

/** Read a whole table past the 1,000-row page. Throws on a failed page. */
export async function readAll<T>(label: string, page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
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

const ADMIN_ROLES: StaffRole[] = ['owner', 'manager', 'billing', 'asst_manager', 'tech']
/** Mirrors audienceRoles() in lib/memos.ts (a browser file, not imported here). */
function memoReaches(audience: string, role: StaffRole): boolean {
  if (audience === 'runners') return role === 'runner'
  if (audience === 'admin') return ADMIN_ROLES.includes(role)
  return true
}

export type StaffListRow = {
  id: string
  name: string
  initials: string
  email: string
  role: StaffRole
  position: string | null
  added_at: string | null
  removed_at: string | null
  frozen_at: string | null
  has_pin: boolean
  pin_set_at: string | null
  last_opened_at: string | null
  last_sign_in_at: string | null
  /** nights of work orders they submitted themselves in the last 30 days */
  wo_30: number
  /** memos sent to them since they were added that they have not signed off */
  memos_unread: number
  is_me: boolean
}

/** The whole page in one read: everyone, their login state, and the numbers. */
export async function loadStaff(db: SupabaseClient, myEmail: string): Promise<StaffListRow[]> {
  const since = new Date(Date.now() - 30 * 86400000).toISOString()
  const [profiles, pins, auth, woRows, memos, receipts] = await Promise.all([
    readAll<StaffProfileRow>('Reading the staff', (a, b) => db.from('user_profiles').select(PROFILE_COLS).order('display_name').range(a, b)),
    readAll<{ user_profile_id: string; updated_at: string | null }>('Reading the PINs', (a, b) => db.from('staff_pins').select('user_profile_id, updated_at').order('user_profile_id').range(a, b)),
    listAuthUsers(db),
    readAll<{ id: string; submitted_by_name: string | null; work_order_id: string | null; date: string | null; submitted_for_runner: boolean | null }>(
      'Reading the submitted work orders',
      (a, b) => db.from('studio_time_rows').select('id, submitted_by_name, work_order_id, date, submitted_for_runner').gte('submitted_at', since).order('id').range(a, b)),
    readAll<{ id: string; audience: string; requires_ack: boolean; sent_at: string }>('Reading the memos', (a, b) => db.from('memos').select('id, audience, requires_ack, sent_at').is('archived_at', null).order('id').range(a, b)),
    readAll<{ memo_id: string; user_id: string; acknowledged_at: string | null }>('Reading the memo sign-offs', (a, b) => db.from('memo_receipts').select('id, memo_id, user_id, acknowledged_at').order('id').range(a, b)),
  ])

  const pinOf = new Map(pins.map(p => [p.user_profile_id, p.updated_at]))

  // One count per night per work order, under the name the row was stamped with.
  const nights = new Map<string, Set<string>>()
  for (const r of woRows) {
    if (r.submitted_for_runner) continue
    const who = (r.submitted_by_name ?? '').trim().toLowerCase()
    if (!who) continue
    if (!nights.has(who)) nights.set(who, new Set())
    nights.get(who)!.add(`${r.work_order_id}|${r.date}`)
  }

  const receiptOf = new Map(receipts.map(r => [`${r.memo_id}|${r.user_id}`, r]))
  const me = myEmail.trim().toLowerCase()

  return profiles.map(p => {
    const name = (p.display_name ?? '').trim() || (p.email ?? '')
    let unread = 0
    if (!p.deleted_at) {
      for (const m of memos) {
        if (!memoReaches(m.audience, p.role)) continue
        if (p.created_at && m.sent_at < p.created_at) continue
        const r = receiptOf.get(`${m.id}|${p.id}`)
        if (m.requires_ack ? !r?.acknowledged_at : !r) unread++
      }
    }
    return {
      id: p.id,
      name,
      initials: (p.initials ?? '').trim() || initialsOf(name),
      email: p.email ?? '',
      role: p.role,
      position: p.position_title,
      added_at: p.created_at,
      removed_at: p.deleted_at,
      frozen_at: p.frozen_at,
      has_pin: pinOf.has(p.id),
      pin_set_at: pinOf.get(p.id) ?? null,
      last_opened_at: p.last_seen_at,
      last_sign_in_at: p.auth_user_id ? auth.get(p.auth_user_id)?.last_sign_in_at ?? null : null,
      wo_30: nights.get(name.toLowerCase())?.size ?? 0,
      memos_unread: unread,
      is_me: (p.email ?? '').trim().toLowerCase() === me,
    }
  })
}
