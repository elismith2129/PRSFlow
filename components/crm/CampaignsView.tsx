'use client'
// CAMPAIGNS — build one, test it, send it, and see how every past one did
// (v1.65.0, Eli 2026-12-28; mock docs/design-refs/campaigns-options.html,
// sections 3 to 5). Replaces CampaignsPanel, which sent plain text to a list
// the browser built, with no unsubscribe link and no test.
//
// THREE BOXES, LEFT TO RIGHT: who gets it · the email · test, then send.
//   · WHO is any number of the nine lists from lib/contacts (their union), plus
//     people added by hand, minus people taken off; no lists and a few added
//     people is a hand-picked list (Eli, 2026-12-29: "should be able to build
//     custom list or select multiple from the ones we have"). The number shown
//     is the number the SERVER must also arrive at, or it refuses and says the
//     new one. Both sides use audienceOf().
//   · THE EMAIL is made elsewhere and uploaded (an .html file plus its
//     pictures), or built here as a flyer (one picture, a headline, a few
//     lines, a button). The server hosts the pictures and adds the address and
//     unsubscribe footer; this file never assembles an email.
//   · THE REAL SEND IS LOCKED until the email is built, every picture resolves,
//     it is under the size Gmail clips at, and a test has been sent. Changing
//     anything about the email locks it again. Then it takes two taps.
//
// SEND NOW OR LATER ("a scheduler would be dope"). Later hands every email to
// Resend at once with a send time on it; Resend holds them (up to 30 days). So
// the people are the ones on the list when it is scheduled, and a scheduled
// campaign can be cancelled from the archive until its time. Cancelling a big
// one takes a few minutes, because each email is pulled back singly.
//
// THE ARCHIVE is a wall of cards (v1.66.0, Eli 2026-12-30: "the campaigns have
// a thumbnail or something?" then "I like B ... i like the metrics at the
// bottom"; mock docs/design-refs/campaign-archive-options.html). Each card is
// the top of the stored email drawn small, the subject, who it went to, and
// five numbers along the bottom. A scheduled card carries its time and Cancel
// on the picture and dashes for numbers. Tap a card for the people behind it. The numbers come from Resend through /api/resend-webhook;
// until that is connected they read 0. Clicks are dependable. Opens are rough.
//
// THE MONTHLY NUDGE is a line at the top when this month's has not been sent
// or skipped. Start opens the builder with that list picked. It mails nobody
// by itself (Eli: "i didnt mean automatic like that").
//
// No explaining sentences on the page; the page's "?" carries them. Boxes are
// one fixed height and scroll inside.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase, UserProfile } from '@/lib/supabase'
import { dbResult } from '@/lib/db'
import { CONTACT_LISTS, Contact, ContactListKey, audienceOf } from '@/lib/contacts'
import { MAX_HTML_BYTES, UNSUB_TOKEN, firstNameOf, personalize } from '@/lib/campaignEmail'
import { useIsMobile } from '@/hooks/useIsMobile'

type Campaign = {
  id: string; subject: string; status: string; kind: string | null
  list_key: string | null; list_label: string | null
  recipient_count: number; sent_by: string; sent_at: string; scheduled_for: string | null
}
type Stats = {
  campaign_id: string; total: number; queued: number; sent: number; failed: number
  delivered: number; opened: number; clicked: number; bounced: number; complained: number; unsubscribed: number
  scheduled: number; cancelled: number
}
type Person = {
  id: string; email: string; name: string; status: string; error: string | null
  delivered_at: string | null; opened_at: string | null; clicked_at: string | null; click_count: number
  last_link: string | null; bounced_at: string | null; complained_at: string | null; unsubscribed_at: string | null
}
type Draft = { id: string; html: string; missing: string[]; external: string[]; embedded: number; bytes: number; tooBig: boolean; imageUrl: string | null }
type Slice = 'all' | 'opened' | 'clicked' | 'bounced' | 'unsubscribed' | 'nothing' | 'failed'

/** Vercel refuses a request body much past this. */
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024
const BOX_H = 580
// The flyer text box starts with this as real text (Eli, Dec 29): he should not
// have to retype the greeting each time. [First Name] is swapped per person on send.
const GREETING = 'Hi [First Name],\n\n'
const PCOLS = 'minmax(0,1.2fr) minmax(0,1.6fr) 110px minmax(0,1.2fr)'

const head: React.CSSProperties = {
  fontSize: 10, fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, letterSpacing: '0.1em',
  textTransform: 'uppercase', color: 'var(--c-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
}
const cell: React.CSSProperties = { fontSize: 13, fontFamily: 'Inter', color: 'var(--c-fg-2)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
const mono: React.CSSProperties = { ...cell, fontFamily: "'DM Mono', monospace", fontSize: 12 }
const big: React.CSSProperties = { fontFamily: "'Archivo Black', sans-serif", fontWeight: 400, letterSpacing: '-0.025em', color: 'var(--c-fg)' }
const boxTitle: React.CSSProperties = { ...head, fontSize: 11, marginBottom: 12, flexShrink: 0 }
const field: React.CSSProperties = { fontSize: 14, height: 40 }
const band = (i: number): string => (i % 2 === 1 ? 'var(--c-wash)' : 'transparent')

function day(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' })
}
function stamp(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' })
}
function laMonth(iso: string): string {
  return new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }).slice(0, 7)
}
const pct = (n: number, of: number): string => (of > 0 ? `${Math.round((n / of) * 100)}%` : '—')

async function api(path: string, init: { json?: unknown; form?: FormData }): Promise<{ ok: boolean; status: number; json: Record<string, unknown> }> {
  const { data } = await supabase.auth.getSession()
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}`, ...(init.json !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: init.form ?? JSON.stringify(init.json ?? {}),
    })
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
    return { ok: res.ok, status: res.status, json }
  } catch {
    return { ok: false, status: 0, json: { error: 'Could not reach the server. Check the connection and try again.' } }
  }
}

/** A flyer picture straight out of a design app can be 5 MB and 4,000px wide.
 *  A mailbox shows it 600px wide. Shrink it in the browser before it is sent
 *  anywhere: 1,200px wide (sharp on a phone), JPEG. */
async function shrinkPicture(file: File): Promise<File> {
  try {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, 1200 / bmp.width)
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * scale)
    canvas.height = Math.round(bmp.height * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', 0.86))
    return blob ? new File([blob], 'flyer.jpg', { type: 'image/jpeg' }) : file
  } catch {
    return file // not a picture the browser can read; the server will say so
  }
}

/** The stored email on its card: full width, the top half or so showing, the
 *  rest reached by scrolling inside the picture.
 *  Eli, Dec 30, three rounds. v1.66.0 showed the top strip only. v1.66.1 fitted
 *  the email by height with a margin either side: "I would like it to fill. so
 *  maybe we make the campaign pic scrollable? and show at least 1/2?"
 *  So: the email is scaled to the card's WIDTH, the window is as tall as it is
 *  wide (600px of a 600px-wide email, which is about half of a flyer), and the
 *  window scrolls.
 *
 *  sandbox="allow-same-origin" WITHOUT allow-scripts. Scripts still cannot run
 *  in it (and the server strips them on the way in). Same-origin is only so
 *  this page can read how tall the email is, once, when it has loaded; without
 *  that the scroll would not know where to stop. Never add allow-scripts here:
 *  the two together would let an uploaded email act as the signed-in owner.
 *  pointer-events are off, so nothing in it can be clicked either.
 *  Mock: docs/design-refs/campaign-archive-options.html, option B. */
function Thumb({ html, children }: { html: string | undefined; children?: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  /** The email's own height at 600px wide. 0 until it has loaded. */
  const [docH, setDocH] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setW(el.clientWidth)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => { setDocH(0) }, [html])
  const scale = w > 0 ? w / 600 : 0
  return (
    <div ref={ref} style={{ aspectRatio: '1 / 1', flexShrink: 0, position: 'relative', overflow: 'hidden', background: html ? '#f3f1ec' : 'var(--c-wash)' }}>
      {html && scale > 0 && (
        <div style={{ position: 'absolute', inset: 0, overflowY: 'auto', overflowX: 'hidden' }}>
          <div style={{ position: 'relative', overflow: 'hidden', height: Math.ceil(docH * scale) }}>
            {/* Measured while 1px tall: a taller frame would report its own height, not the email's. */}
            <iframe title="" aria-hidden tabIndex={-1} sandbox="allow-same-origin" srcDoc={html} scrolling="no"
              onLoad={e => { if (docH > 0) return; try { const d = e.currentTarget.contentDocument; if (d) setDocH(d.documentElement.scrollHeight) } catch { /* stays unmeasured: blank top */ } }}
              style={{ position: 'absolute', top: 0, left: 0, width: 600, height: docH || 1, border: 0, transform: `scale(${scale})`, transformOrigin: '0 0', pointerEvents: 'none' }} />
          </div>
        </div>
      )}
      {children}
    </div>
  )
}

export function CampaignsView({ contacts, monthLabel, today, profile, startList, onStarted }: {
  contacts: Contact[]
  /** Last calendar month's name ("December"). */
  monthLabel: string
  /** Los Angeles calendar day, YYYY-MM-DD. */
  today: string
  profile: UserProfile
  /** Set by "Email this list" on Contacts: open the builder with this list. */
  startList: ContactListKey | null
  onStarted: () => void
}) {
  const isMobile = useIsMobile()
  const [mode, setMode] = useState<'archive' | 'new'>('archive')

  // ── Archive ──────────────────────────────────────────────────────────────
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [stats, setStats] = useState<Record<string, Stats>>({})
  const [loaded, setLoaded] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [people, setPeople] = useState<Person[]>([])
  const [slice, setSlice] = useState<Slice>('all')
  const [resuming, setResuming] = useState<string | null>(null)
  /** Each campaign's finished email, for the picture on its card. Read once
   *  per campaign: a sent email never changes. */
  const [htmlBy, setHtmlBy] = useState<Record<string, string>>({})
  const htmlAsked = useRef<Set<string>>(new Set())

  const loadCampaigns = useCallback(async () => {
    const { data, error } = await supabase.from('email_campaigns')
      .select('id, subject, status, kind, list_key, list_label, recipient_count, sent_by, sent_at, scheduled_for')
      .in('status', ['sending', 'sent', 'skipped', 'scheduled', 'cancelling', 'cancelled']).order('sent_at', { ascending: false }).limit(60)
    if (!dbResult('Loading campaigns', error)) return
    const rows = (data || []) as Campaign[]
    setCampaigns(rows)
    setLoaded(true)
    const ids = rows.filter(c => c.status !== 'skipped').map(c => c.id)
    const want = ids.filter(id => !htmlAsked.current.has(id))
    if (want.length > 0) {
      want.forEach(id => htmlAsked.current.add(id))
      supabase.from('email_campaigns').select('id, html').in('id', want).then(({ data: pics, error: e3 }) => {
        if (!dbResult('Loading campaign pictures', e3, { silent: true })) { want.forEach(id => htmlAsked.current.delete(id)); return }
        setHtmlBy(prev => {
          const next = { ...prev }
          for (const r of (pics || []) as { id: string; html: string | null }[]) if (r.html) next[r.id] = r.html
          return next
        })
      })
    }
    if (ids.length === 0) { setStats({}); return }
    const { data: st, error: e2 } = await supabase.from('email_campaign_stats').select('*').in('campaign_id', ids)
    if (!dbResult('Loading campaign results', e2)) return
    const by: Record<string, Stats> = {}
    for (const s of (st || []) as Stats[]) by[s.campaign_id] = s
    setStats(by)
  }, [])

  const loadPeople = useCallback(async (id: string) => {
    const out: Person[] = []
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from('email_campaign_recipients')
        .select('id, email, name, status, error, delivered_at, opened_at, clicked_at, click_count, last_link, bounced_at, complained_at, unsubscribed_at')
        .eq('campaign_id', id).order('email').range(from, from + 999)
      if (!dbResult('Loading who got it', error)) return
      out.push(...((data || []) as Person[]))
      if (!data || data.length < 1000) break
    }
    setPeople(out)
  }, [])

  const openRef = useRef<string | null>(null)
  openRef.current = openId
  useEffect(() => {
    loadCampaigns()
    let timer: ReturnType<typeof setTimeout> | null = null
    // Reports arrive in bursts (hundreds of "delivered" in a minute), so wait
    // for a quiet moment before re-reading.
    const later = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => { loadCampaigns(); if (openRef.current) loadPeople(openRef.current) }, 2000)
    }
    const ch = supabase.channel('campaigns-view')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'email_campaigns' }, () => { loadCampaigns() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'email_campaign_recipients' }, later)
      .subscribe()
    return () => { if (timer) clearTimeout(timer); supabase.removeChannel(ch) }
  }, [loadCampaigns, loadPeople])
  useEffect(() => { setPeople([]); setSlice('all'); if (openId) loadPeople(openId) }, [openId, loadPeople])

  // ── Builder ──────────────────────────────────────────────────────────────
  const [lists, setLists] = useState<ContactListKey[]>(['everyone'])
  /** People added by hand, and people taken off by hand, by address. */
  const [added, setAdded] = useState<string[]>([])
  const [removed, setRemoved] = useState<string[]>([])
  const [find, setFind] = useState('')
  /** Send now, or hand it to Resend with a time on it. */
  const [later, setLater] = useState(false)
  const [at, setAt] = useState('')
  const [cancelArm, setCancelArm] = useState<string | null>(null)
  const [kind, setKind] = useState<'html' | 'flyer'>('html')
  const [subject, setSubject] = useState('')
  const [htmlFile, setHtmlFile] = useState<File | null>(null)
  const [pictures, setPictures] = useState<File[]>([])
  const [flyerPic, setFlyerPic] = useState<File | null>(null)
  const [headline, setHeadline] = useState('')
  const [lines, setLines] = useState(GREETING)
  const [btnLabel, setBtnLabel] = useState('')
  const [btnUrl, setBtnUrl] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  /** The email changed after it was built: build again before testing or sending. */
  const [stale, setStale] = useState(false)
  const [testTo, setTestTo] = useState<string | null>(null)
  const [busy, setBusy] = useState<'build' | 'test' | 'send' | null>(null)
  const [armed, setArmed] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [problem, setProblem] = useState('')

  useEffect(() => {
    if (!startList) return
    setLists([startList]); setAdded([]); setRemoved([]); setMode('new'); setOpenId(null); onStarted()
  }, [startList, onStarted])

  const touched = () => { setStale(true); setTestTo(null); setArmed(false); setProblem('') }
  const audience = useMemo(() => ({ lists, add: added, remove: removed }), [lists, added, removed])
  const who = useMemo(() => audienceOf(contacts, audience), [contacts, audience])
  const counts = { label: who.label, on: who.matched, off: who.blocked, send: who.people.length }
  const inAudience = useMemo(() => new Set(who.people.map(p => p.email)), [who])
  const found = useMemo(() => {
    const q = find.trim().toLowerCase()
    if (q.length < 2) return []
    return contacts.filter(c => `${c.name} ${c.company || ''} ${c.email}`.toLowerCase().includes(q)).slice(0, 6)
  }, [contacts, find])
  const toggleList = (k: ContactListKey) => { setLists(l => (l.includes(k) ? l.filter(x => x !== k) : [...l, k])); setArmed(false) }
  /** Put one person on, or take them off, whatever the lists say. */
  const togglePerson = (email: string) => {
    setArmed(false)
    if (inAudience.has(email)) {
      if (added.includes(email)) setAdded(a => a.filter(e => e !== email))
      else setRemoved(r => [...r, email])
    } else if (removed.includes(email)) setRemoved(r => r.filter(e => e !== email))
    else setAdded(a => [...a, email])
  }
  // A send time: at least ten minutes out, at most 29 days (Resend holds 30).
  const atMs = later && at ? new Date(at).getTime() : NaN
  const whenOk = !later || (Number.isFinite(atMs) && atMs > Date.now() + 10 * 60_000 && atMs < Date.now() + 29 * 86_400_000)
  const whenText = later && Number.isFinite(atMs)
    ? new Date(atMs).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''
  const perList = useMemo(() => {
    const out = {} as Record<ContactListKey, number>
    for (const l of CONTACT_LISTS) out[l.key] = contacts.filter(c => l.is(c) && !c.unsubscribed).length
    return out
  }, [contacts])

  const built = !!draft && !stale
  const picturesOk = built && draft.missing.length === 0 && draft.embedded === 0
  const sizeOk = built && !draft.tooBig
  const canSend = built && picturesOk && sizeOk && !!testTo && counts.send > 0 && whenOk && !busy

  async function build() {
    if (busy) return
    setProblem('')
    const fd = new FormData()
    fd.set('mode', kind); fd.set('subject', subject); fd.set('list_label', counts.label)
    if (draft) fd.set('id', draft.id)
    let bytes = 0
    if (kind === 'html') {
      if (!htmlFile) { setProblem('Choose the HTML file.'); return }
      fd.set('html', htmlFile); bytes += htmlFile.size
      for (const f of pictures) { fd.append('images', f); bytes += f.size }
    } else {
      if (!lines.trim() || lines.trim() === GREETING.trim()) { setProblem('Add a few lines of text.'); return }
      fd.set('headline', headline); fd.set('body', lines); fd.set('button_label', btnLabel); fd.set('button_url', btnUrl)
      if (flyerPic) { setBusy('build'); const small = await shrinkPicture(flyerPic); fd.set('image', small); bytes += small.size }
      else if (draft?.imageUrl) fd.set('image_url', draft.imageUrl)
    }
    if (bytes > MAX_UPLOAD_BYTES) { setBusy(null); setProblem(`The files add up to ${(bytes / 1048576).toFixed(1)} MB. Keep the total under 4 MB: make the pictures smaller.`); return }
    setBusy('build')
    const res = await api('/api/campaigns/draft', { form: fd })
    setBusy(null)
    if (!res.ok) { setProblem(String(res.json.error || 'Could not build the email.')); return }
    setDraft(res.json as unknown as Draft); setStale(false); setTestTo(null); setArmed(false)
  }

  async function sendTest() {
    if (!built || busy) return
    setBusy('test'); setProblem('')
    const res = await api('/api/campaigns/test', { json: { id: draft.id } })
    setBusy(null)
    if (!res.ok) { setProblem(String(res.json.error || 'The test did not send.')); return }
    setTestTo(String(res.json.to || profile.email))
  }

  /** Keep calling until nobody is queued. Used by the first send and by Finish sending. */
  async function pump(id: string, first: Record<string, unknown> | null, total: number, path = '/api/campaigns/send'): Promise<string | null> {
    let done = 0
    let res = await api(path, { json: first ? { id, ...first } : { id } })
    for (;;) {
      if (!res.ok) return String(res.json.error || 'The send stopped.')
      done += Number(res.json.sent || 0) + Number(res.json.failed || 0) + Number(res.json.cancelled || 0) + Number(res.json.already_sent || 0)
      setProgress({ done, total: Math.max(total, done + Number(res.json.remaining || 0)) })
      if (res.json.stuck) return `Stopped with ${res.json.remaining} still to go: ${res.json.stuck}`
      if (!Number(res.json.remaining)) return null
      res = await api(path, { json: { id } })
    }
  }

  async function send() {
    if (!canSend) return
    if (!armed) { setArmed(true); return }
    setBusy('send'); setProblem(''); setProgress({ done: 0, total: counts.send })
    const id = draft.id
    const err = await pump(id, { expected: counts.send, audience, ...(later ? { scheduled_for: new Date(atMs).toISOString() } : {}) }, counts.send)
    setBusy(null); setArmed(false); setProgress(null)
    await loadCampaigns()
    if (err) { setProblem(err); return }
    // Sent: clear the builder and show the campaign in the archive.
    setDraft(null); setStale(false); setTestTo(null); setSubject(''); setHtmlFile(null); setPictures([]); setFlyerPic(null)
    setHeadline(''); setLines(GREETING); setBtnLabel(''); setBtnUrl(''); setAdded([]); setRemoved([]); setFind(''); setLater(false); setAt('')
    setMode('archive'); setOpenId(id)
  }

  async function finish(c: Campaign) {
    if (resuming) return
    setResuming(c.id); setProgress({ done: 0, total: stats[c.id]?.queued ?? 0 })
    const err = await pump(c.id, null, stats[c.id]?.queued ?? 0)
    setResuming(null); setProgress(null)
    await loadCampaigns()
    if (err) dbResult('Finishing the send', { message: err } as Parameters<typeof dbResult>[1])
  }

  /** Pull a scheduled campaign back. Two taps, like sending. */
  async function cancelScheduled(c: Campaign) {
    if (resuming) return
    if (c.status === 'scheduled' && cancelArm !== c.id) { setCancelArm(c.id); return }
    setCancelArm(null)
    const total = stats[c.id]?.scheduled ?? 0
    setResuming(c.id); setProgress({ done: 0, total })
    const err = await pump(c.id, null, total, '/api/campaigns/cancel')
    setResuming(null); setProgress(null)
    await loadCampaigns()
    if (err) dbResult('Cancelling the campaign', { message: `${err} Anything not cancelled will still be sent. Tap Finish cancelling.` } as Parameters<typeof dbResult>[1])
  }

  // ── The monthly nudge ────────────────────────────────────────────────────
  const thisMonth = new Date(today + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })
  // Sent, scheduled or skipped this month counts. A cancelled one does not.
  const nudgeHandled = campaigns.some(c => c.list_key === 'nudge' && c.status !== 'cancelled' && c.status !== 'cancelling' && laMonth(c.sent_at) === today.slice(0, 7))
  const nudgeDue = loaded && !nudgeHandled && perList.nudge > 0
  async function skipNudge() {
    const { error } = await supabase.from('email_campaigns').insert({
      subject: `${thisMonth} nudge skipped`, body: '', status: 'skipped', list_key: 'nudge',
      list_label: 'Reached out last month', sent_by: profile.display_name, recipient_count: 0,
    })
    if (dbResult('Skipping the nudge', error)) loadCampaigns()
  }

  const shown = campaigns.filter(c => c.status !== 'skipped')
  const open = shown.find(c => c.id === openId) ?? null
  const openStats = open ? stats[open.id] : undefined
  const sliced = useMemo(() => people.filter(p =>
    slice === 'all' ? true
      : slice === 'opened' ? !!p.opened_at
      : slice === 'clicked' ? !!p.clicked_at
      : slice === 'bounced' ? !!p.bounced_at
      : slice === 'unsubscribed' ? !!p.unsubscribed_at
      : slice === 'failed' ? p.status === 'failed'
      : p.status === 'sent' && !p.opened_at && !p.clicked_at && !p.bounced_at && !p.unsubscribed_at), [people, slice])

  const panel: React.CSSProperties = { background: 'var(--c-bg)', borderRadius: 10, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0 }
  const box: React.CSSProperties = { ...panel, padding: '18px 20px', height: isMobile ? 'auto' : BOX_H, overflowY: 'auto' }
  const softBtn: React.CSSProperties = { background: 'var(--c-wash2)', padding: '9px 16px', fontSize: 11 }
  const pill = (on: boolean): React.CSSProperties => ({
    borderRadius: 99, padding: '8px 16px', fontFamily: 'Inter', fontSize: 13, fontWeight: 600, cursor: 'pointer',
    background: on ? 'var(--c-fg)' : 'var(--c-wash)', color: on ? 'var(--c-bg)' : 'var(--c-fg-2)',
  })
  const check = (ok: boolean, label: string, detail?: string) => (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, height: 34, flexShrink: 0 }} title={detail}>
      <span style={{ width: 14, fontWeight: 800, color: ok ? 'var(--c-st-booked)' : 'var(--c-fg-3)' }}>{ok ? '✓' : '○'}</span>
      <span style={{ ...cell, color: ok ? 'var(--c-fg)' : 'var(--c-fg-2)', flex: 1 }}>{label}</span>
      {detail && !ok && <span style={{ ...mono, color: 'var(--c-st-hot)', maxWidth: '55%' }}>{detail}</span>}
    </div>
  )

  // ── NEW CAMPAIGN ─────────────────────────────────────────────────────────
  if (mode === 'new') {
    const preview = draft ? personalize(draft.html, firstNameOf(profile.display_name) || 'Dana').split(UNSUB_TOKEN).join('#') : ''
    return (
      <div className="c-panel" style={{ ...panel, flex: 1, padding: '14px 16px 18px', overflowY: 'auto', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexShrink: 0 }}>
          <span style={{ ...big, fontSize: 17, flex: 1 }}>New campaign</span>
          <button type="button" className="c-soft" style={softBtn} disabled={busy === 'send'} onClick={() => { setMode('archive'); setArmed(false) }}>Back to campaigns</button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'minmax(0,1fr)' : 'minmax(0,1fr) minmax(0,1.35fr) minmax(0,1fr)', gap: 12 }}>

          {/* 1 · who */}
          <div style={{ ...box, background: 'var(--c-wash)' }}>
            <div style={boxTitle}>1 · Who gets it</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, flexShrink: 0 }}>
              {CONTACT_LISTS.map(l => (
                <button key={l.key} type="button" disabled={busy === 'send'} aria-pressed={lists.includes(l.key)}
                  style={{ ...pill(lists.includes(l.key)), padding: '7px 12px', fontSize: 12.5 }} onClick={() => toggleList(l.key)}>
                  {l.label} <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 10.5, opacity: 0.65 }}>{perList[l.key].toLocaleString()}</span>
                </button>
              ))}
            </div>
            <div style={{ ...big, fontSize: 44, marginTop: 18, flexShrink: 0 }}>{counts.send.toLocaleString()}</div>
            <div style={{ ...cell, marginBottom: 10, flexShrink: 0 }} title={counts.label}>{counts.send === 1 ? 'person' : 'people'} · {counts.label}</div>
            {([['Picked', counts.on], ['Unsubscribed or bounced', counts.off], ['Will be sent', counts.send]] as const).map(([k, v]) => (
              <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, height: 30, alignItems: 'center', flexShrink: 0 }}>
                <span style={cell}>{k}</span><span style={{ ...mono, color: 'var(--c-fg)' }}>{v.toLocaleString()}</span>
              </div>
            ))}
            <input className="c-input c-inset2" style={{ ...field, marginTop: 12, flexShrink: 0 }} value={find} placeholder="Add or take off one person"
              onChange={e => setFind(e.target.value)} aria-label="Find a person to add or take off" autoComplete="off" spellCheck={false} />
            {found.map(c => {
              const on = inAudience.has(c.email)
              return (
                <div key={c.email} style={{ display: 'flex', alignItems: 'center', gap: 8, height: 40, flexShrink: 0 }}>
                  <span style={{ ...cell, flex: 1 }} title={c.email}><span style={{ color: 'var(--c-fg)', fontWeight: 600 }}>{c.name}</span> <span style={{ fontSize: 11.5 }}>{c.email}</span></span>
                  <button type="button" className="c-soft" disabled={c.unsubscribed} onClick={() => togglePerson(c.email)}
                    style={{ ...softBtn, padding: '6px 11px', fontSize: 10, opacity: c.unsubscribed ? 0.4 : 1, ...(on ? {} : { background: 'var(--c-fg)', color: 'var(--c-bg)' }) }}>
                    {c.unsubscribed ? 'Left off' : on ? 'Take off' : 'Add'}
                  </button>
                </div>
              )
            })}
            {(added.length > 0 || removed.length > 0) && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10, flexShrink: 0 }}>
                {added.map(e => <button key={`a${e}`} type="button" title="Added by hand. Tap to undo." onClick={() => { setAdded(a => a.filter(x => x !== e)); setArmed(false) }}
                  style={{ ...pill(false), padding: '5px 10px', fontSize: 11.5, color: 'var(--c-st-booked)' }}>+ {e} ✕</button>)}
                {removed.map(e => <button key={`r${e}`} type="button" title="Taken off by hand. Tap to undo." onClick={() => { setRemoved(r => r.filter(x => x !== e)); setArmed(false) }}
                  style={{ ...pill(false), padding: '5px 10px', fontSize: 11.5, color: 'var(--c-st-hot)' }}>− {e} ✕</button>)}
              </div>
            )}
          </div>

          {/* 2 · the email */}
          <div style={{ ...box, background: 'var(--c-wash)' }}>
            <div style={boxTitle}>2 · The email</div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexShrink: 0 }}>
              <button type="button" style={pill(kind === 'html')} onClick={() => { setKind('html'); touched() }}>Upload HTML</button>
              <button type="button" style={pill(kind === 'flyer')} onClick={() => { setKind('flyer'); touched() }}>Flyer</button>
            </div>
            <input className="c-input c-inset2" style={{ ...field, marginBottom: 10, flexShrink: 0 }} value={subject} placeholder="Subject line"
              onChange={e => { setSubject(e.target.value); touched() }} aria-label="Subject line" />
            {kind === 'html' ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 10, marginBottom: 10, flexShrink: 0 }}>
                <label className="c-soft" style={{ ...softBtn, cursor: 'pointer', minWidth: 0 }} title="The .html file of the email">
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{htmlFile ? htmlFile.name : 'Choose HTML file'}</span>
                  <input type="file" accept=".html,.htm,text/html" hidden onChange={e => { setHtmlFile(e.target.files?.[0] ?? null); touched() }} />
                </label>
                <label className="c-soft" style={{ ...softBtn, cursor: 'pointer', minWidth: 0 }} title="Every picture the email uses">
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pictures.length ? `${pictures.length} picture${pictures.length === 1 ? '' : 's'}` : 'Choose pictures'}</span>
                  <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden onChange={e => { setPictures(Array.from(e.target.files ?? [])); touched() }} />
                </label>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 10, flexShrink: 0 }}>
                <label className="c-soft" style={{ ...softBtn, cursor: 'pointer', minWidth: 0 }} title="One picture: the flyer">
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{flyerPic ? flyerPic.name : draft?.imageUrl ? 'Picture uploaded · choose another' : 'Choose the picture'}</span>
                  <input type="file" accept="image/*" hidden onChange={e => { setFlyerPic(e.target.files?.[0] ?? null); touched() }} />
                </label>
                <input className="c-input c-inset2" style={field} value={headline} placeholder="Headline" onChange={e => { setHeadline(e.target.value); touched() }} aria-label="Headline" />
                <textarea className="c-textarea c-inset2" style={{ fontSize: 14, lineHeight: 1.5, resize: 'none', height: 96 }} value={lines}
                  placeholder="A few lines of real text." onChange={e => { setLines(e.target.value); touched() }} aria-label="Text" />
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.4fr)', gap: 10 }}>
                  <input className="c-input c-inset2" style={field} value={btnLabel} placeholder="Button words" onChange={e => { setBtnLabel(e.target.value); touched() }} aria-label="Button words" />
                  <input className="c-input c-inset2" style={field} value={btnUrl} placeholder="Button link" onChange={e => { setBtnUrl(e.target.value); touched() }} aria-label="Button link" />
                </div>
              </div>
            )}
            <button type="button" className={built ? 'c-soft' : 'c-btn'} style={{ padding: '11px 16px', fontSize: 11.5, flexShrink: 0, ...(built ? { background: 'var(--c-wash2)' } : {}) }}
              disabled={!!busy || !subject.trim()} onClick={build}>
              {busy === 'build' ? 'Building…' : built ? 'Build again' : draft ? 'Build again to see the change' : 'Build the email'}
            </button>
            <div style={{ flex: 1, minHeight: 150, marginTop: 12, borderRadius: 8, overflow: 'hidden', background: draft ? '#f3f1ec' : 'var(--c-wash)', opacity: stale ? 0.4 : 1 }}>
              {draft && <iframe title="Preview of the email" sandbox="" srcDoc={preview} style={{ width: '100%', height: '100%', border: 0, display: 'block' }} />}
            </div>
          </div>

          {/* 3 · test, then send */}
          <div style={{ ...box, background: 'var(--c-wash)' }}>
            <div style={boxTitle}>3 · Test, then send</div>
            {check(!!subject.trim(), 'Subject line')}
            {check(built, 'Email built')}
            {check(picturesOk, 'Every picture loads', !built ? undefined : draft.missing.length ? `missing: ${draft.missing.join(', ')}` : draft.embedded ? `${draft.embedded} pasted into the file` : undefined)}
            {check(sizeOk, 'Small enough for Gmail', built && draft.tooBig ? `${Math.round(draft.bytes / 1000)} KB, limit ${MAX_HTML_BYTES / 1000}` : undefined)}
            {check(built, 'Address and unsubscribe link')}
            {check(!!testTo, testTo ? `Test sent to ${testTo}` : 'Test sent to you')}
            <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 14, flexShrink: 0 }}>
              {problem && <div role="alert" style={{ fontSize: 13, lineHeight: 1.45, color: 'var(--c-st-hot)', fontFamily: 'Inter' }}>{problem}</div>}
              {progress && <div style={{ ...mono, color: 'var(--c-fg)' }}>{later ? 'Scheduling' : 'Sending'} {progress.done.toLocaleString()} of {progress.total.toLocaleString()}</div>}
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <button type="button" style={pill(!later)} disabled={busy === 'send'} onClick={() => { setLater(false); setArmed(false) }}>Send now</button>
                <button type="button" style={pill(later)} disabled={busy === 'send'} onClick={() => { setLater(true); setArmed(false) }}>Schedule</button>
              </div>
              {later && (
                <input type="datetime-local" className="c-input c-inset2" style={{ ...field, colorScheme: 'dark' }} value={at} disabled={busy === 'send'}
                  onChange={e => { setAt(e.target.value); setArmed(false) }} aria-label="When to send" title="Your local time. At least 10 minutes from now, at most 29 days." />
              )}
              <button type="button" className="c-soft" style={{ ...softBtn, padding: '13px 16px', fontSize: 12, opacity: built && !busy ? 1 : 0.4 }} disabled={!built || !!busy} onClick={sendTest}>
                {busy === 'test' ? 'Sending the test…' : `Send a test to ${profile.email}`}
              </button>
              <button type="button" className="c-btn" style={{ padding: '15px 16px', fontSize: 13, opacity: canSend ? 1 : 0.35, cursor: canSend ? 'pointer' : 'default', ...(armed ? { background: 'var(--c-st-hot)', color: 'var(--c-hot-text)' } : {}) }}
                disabled={!canSend} onClick={send}>
                {busy === 'send' ? (later ? 'Scheduling…' : 'Sending…')
                  : later ? (armed ? `Tap again to schedule ${counts.send.toLocaleString()}` : whenText && whenOk ? `Schedule ${counts.send.toLocaleString()} for ${whenText}` : 'Pick a send time')
                  : armed ? `Tap again to send to ${counts.send.toLocaleString()}` : `Send to ${counts.send.toLocaleString()} ${counts.send === 1 ? 'person' : 'people'}`}
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  // ── ARCHIVE ──────────────────────────────────────────────────────────────
  const tile = (label: string, n: number | undefined, sub?: string, color?: string) => (
    <div style={{ background: 'var(--c-wash)', borderRadius: 12, padding: '12px 14px', height: 92, minWidth: 0 }}>
      <div style={{ ...head, marginBottom: 4 }}>{label}</div>
      <div style={{ ...big, fontSize: 26, lineHeight: 1.15, color: color ?? 'var(--c-fg)' }}>{n === undefined ? '—' : n.toLocaleString()}</div>
      {sub && <div style={{ ...mono, fontSize: 11 }}>{sub}</div>}
    </div>
  )
  const sliceBtn = (k: Slice, label: string, n: number) => (
    <button key={k} type="button" style={pill(slice === k)} onClick={() => setSlice(k)}>
      {label} <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, opacity: 0.65 }}>{n.toLocaleString()}</span>
    </button>
  )

  return (
    <div className="c-panel" style={{ ...panel, flex: 1, overflow: 'hidden' }}>
      <div style={{ padding: '14px 16px 0', flexShrink: 0 }}>
        {nudgeDue && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, height: 60, padding: '0 16px', borderRadius: 12, background: 'var(--c-wash)', marginBottom: 12 }}>
            <span style={{ ...big, fontSize: 24, color: 'var(--c-st-cold)' }}>{perList.nudge.toLocaleString()}</span>
            <span style={{ ...cell, flex: 1, color: 'var(--c-fg)' }} title={`Reached out in ${monthLabel}: first-timers, and anyone who did not book`}>{thisMonth} nudge is due</span>
            <button type="button" className="c-soft" style={softBtn} onClick={skipNudge}>Skip {thisMonth}</button>
            <button type="button" className="c-btn" style={{ padding: '9px 16px', fontSize: 11 }} onClick={() => { setLists(['nudge']); setAdded([]); setRemoved([]); setMode('new'); setOpenId(null) }}>Start the {thisMonth} nudge</button>
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, height: 44 }}>
          <span style={{ ...big, fontSize: 15, flex: 1 }}>{open ? open.subject : 'Campaigns'}</span>
          {open
            ? <button type="button" className="c-soft" style={softBtn} onClick={() => setOpenId(null)}>Back to all campaigns</button>
            : <button type="button" className="c-btn" style={{ padding: '10px 18px', fontSize: 11.5 }} onClick={() => setMode('new')}>New campaign</button>}
        </div>
      </div>

      {!open ? (
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '6px 16px 16px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'minmax(0,1fr)' : 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14, alignContent: 'start' }}>
            {shown.map(c => {
              const s = stats[c.id]
              const base = s ? (s.delivered || s.sent) : 0
              // Still waiting at Resend for its send time.
              const waiting = c.status === 'scheduled' && !!c.scheduled_for && new Date(c.scheduled_for).getTime() > Date.now()
              const gone = c.status === 'cancelled'
              // Nothing has been counted yet for one that has not gone out.
              const counted = !!s && !waiting && !gone
              const count = s ? s.total : c.recipient_count
              const num = (label: string, v: string, color?: string) => (
                <div style={{ minWidth: 0 }}>
                  <span style={{ ...head, fontSize: 8.5, letterSpacing: '0.06em', display: 'block' }}>{label}</span>
                  <span style={{ ...big, fontSize: 16, color: v === '0' || v === '0%' || v === '–' || v === '—' ? 'var(--c-fg-3)' : color ?? 'var(--c-fg)' }}>{v}</span>
                </div>
              )
              const onDark: React.CSSProperties = { background: '#1b1a17', color: '#ffffff' }
              return (
                <div key={c.id} role="button" tabIndex={0} onClick={() => s && setOpenId(c.id)} onKeyDown={e => { if (e.key === 'Enter' && s) setOpenId(c.id) }}
                  style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 12, background: 'var(--c-srf)', cursor: s ? 'pointer' : 'default',
                    boxShadow: waiting ? '0 0 0 2px var(--c-fg)' : '0 0 0 1px var(--c-wash2)', opacity: gone ? 0.6 : 1 }}>
                  <Thumb html={htmlBy[c.id]}>
                    <div style={{ position: 'absolute', left: 10, right: 10, bottom: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
                      {c.status === 'sending' && s && s.queued > 0 ? (
                        <button type="button" className="c-btn" style={{ padding: '7px 12px', fontSize: 10, ...onDark }} disabled={!!resuming}
                          onClick={e => { e.stopPropagation(); finish(c) }}>
                          {resuming === c.id ? `Sending ${progress?.done ?? 0}…` : `Finish sending · ${s.queued.toLocaleString()} left`}
                        </button>
                      ) : waiting && s ? (
                        <>
                          <span style={{ ...onDark, borderRadius: 5, padding: '4px 8px', fontFamily: 'Inter', fontSize: 10, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>Goes {stamp(c.scheduled_for)}</span>
                          <span style={{ flex: 1 }} />
                          <button type="button" className="c-btn" disabled={!!resuming}
                            style={{ padding: '7px 12px', fontSize: 10, ...(cancelArm === c.id ? { background: 'var(--c-st-hot)', color: 'var(--c-hot-text)' } : onDark) }}
                            onClick={e => { e.stopPropagation(); cancelScheduled(c) }}>
                            {resuming === c.id ? `Cancelling ${progress?.done ?? 0}…` : cancelArm === c.id ? 'Tap again to cancel' : 'Cancel'}
                          </button>
                        </>
                      ) : c.status === 'cancelling' && s && s.scheduled > 0 ? (
                        <button type="button" className="c-btn" disabled={!!resuming} style={{ padding: '7px 12px', fontSize: 10, ...onDark }}
                          onClick={e => { e.stopPropagation(); cancelScheduled(c) }}>
                          {resuming === c.id ? `Cancelling ${progress?.done ?? 0}…` : `Finish cancelling · ${s.scheduled.toLocaleString()} still going out`}
                        </button>
                      ) : gone ? (
                        <span style={{ ...onDark, borderRadius: 5, padding: '4px 8px', fontFamily: 'Inter', fontSize: 10, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase' }}>Cancelled</span>
                      ) : null}
                    </div>
                  </Thumb>
                  <div style={{ padding: '11px 13px 12px', display: 'flex', flexDirection: 'column', height: 112, flexShrink: 0 }}>
                    <span style={{ ...cell, fontSize: 14.5, fontWeight: 700, color: 'var(--c-fg)' }} title={c.subject}>{c.subject}</span>
                    <span style={{ ...cell, fontSize: 12 }}>
                      {waiting ? '' : `${day(c.scheduled_for || c.sent_at)} · `}{c.list_label || (s ? '—' : 'Old plain-text send')} · {count.toLocaleString()} {count === 1 ? 'person' : 'people'}
                    </span>
                    <div style={{ marginTop: 'auto', paddingTop: 9, borderTop: '1px solid var(--c-wash)', display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                      {num('Delivered', counted ? s.delivered.toLocaleString() : '–')}
                      {num('Opened', counted ? pct(s.opened, base) : '–')}
                      {num('Clicked', counted ? pct(s.clicked, base) : '–', 'var(--c-st-booked)')}
                      {num('Bounced', counted ? s.bounced.toLocaleString() : '–', 'var(--c-st-hot)')}
                      {num('Unsub', counted ? s.unsubscribed.toLocaleString() : '–')}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
          {loaded && shown.length === 0 && <div className="c-bempty">No campaigns sent yet.</div>}
        </div>
      ) : (
        <>
          <div style={{ padding: '0 16px', flexShrink: 0 }}>
            <div style={{ ...mono, marginBottom: 12 }}>{stamp(open.sent_at)} · {open.sent_by}{open.list_label ? ` · ${open.list_label}` : ''}</div>
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(3, minmax(0,1fr))' : 'repeat(6, minmax(0,1fr))', gap: 10, marginBottom: 12 }}>
              {open.status === 'scheduled' && open.scheduled_for && new Date(open.scheduled_for).getTime() > Date.now()
                ? tile('Scheduled', openStats?.scheduled, stamp(open.scheduled_for))
                // Past its time, a scheduled email has gone out even if Resend's
                // report has not come back yet.
                : tile(open.status === 'cancelled' ? 'Cancelled' : 'Sent',
                    open.status === 'cancelled' ? openStats?.cancelled : openStats ? openStats.sent + (open.status === 'scheduled' ? openStats.scheduled : 0) : undefined,
                    openStats?.failed ? `${openStats.failed} failed` : undefined)}
              {tile('Delivered', openStats?.delivered, openStats ? pct(openStats.delivered, openStats.sent) : undefined)}
              {tile('Opened', openStats?.opened, openStats ? `${pct(openStats.opened, openStats.delivered || openStats.sent)} · rough` : undefined)}
              {tile('Clicked', openStats?.clicked, openStats ? pct(openStats.clicked, openStats.delivered || openStats.sent) : undefined, 'var(--c-st-booked)')}
              {tile('Bounced', openStats?.bounced, openStats?.bounced ? 'switched off' : undefined, openStats?.bounced ? 'var(--c-st-hot)' : undefined)}
              {tile('Unsubscribed', openStats?.unsubscribed, openStats?.complained ? `${openStats.complained} marked spam` : undefined)}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              {sliceBtn('all', 'Everyone', people.length)}
              {sliceBtn('opened', 'Opened', people.filter(p => p.opened_at).length)}
              {sliceBtn('clicked', 'Clicked', people.filter(p => p.clicked_at).length)}
              {sliceBtn('nothing', 'Did nothing', people.filter(p => p.status === 'sent' && !p.opened_at && !p.clicked_at && !p.bounced_at && !p.unsubscribed_at).length)}
              {sliceBtn('bounced', 'Bounced', people.filter(p => p.bounced_at).length)}
              {sliceBtn('unsubscribed', 'Unsubscribed', people.filter(p => p.unsubscribed_at).length)}
              {people.some(p => p.status === 'failed') && sliceBtn('failed', 'Failed', people.filter(p => p.status === 'failed').length)}
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: PCOLS, gap: 12, padding: '8px 16px', flexShrink: 0 }}>
            <span style={head}>Name</span><span style={head}>Email</span><span style={head}>What happened</span><span style={head}>Clicked</span>
          </div>
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
            {sliced.slice(0, 500).map((p, i) => {
              const what = p.status === 'failed' ? 'Failed' : p.status === 'queued' ? 'Waiting' : p.status === 'cancelled' ? 'Cancelled' : p.status === 'scheduled' ? 'Scheduled' : p.bounced_at ? 'Bounced' : p.complained_at ? 'Marked spam'
                : p.unsubscribed_at ? 'Unsubscribed' : p.clicked_at ? 'Clicked' : p.opened_at ? 'Opened' : p.delivered_at ? 'Delivered' : 'Sent'
              const tone = what === 'Clicked' ? 'var(--c-st-booked)' : what === 'Bounced' || what === 'Failed' || what === 'Marked spam' ? 'var(--c-st-hot)' : undefined
              return (
                <div key={p.id} style={{ display: 'grid', gridTemplateColumns: PCOLS, gap: 12, padding: '0 16px', height: 44, alignItems: 'center', background: band(i) }} title={p.error || undefined}>
                  <span style={{ ...cell, fontSize: 13.5, fontWeight: 600, color: 'var(--c-fg)' }}>{p.name || '—'}</span>
                  <span style={mono}>{p.email}</span>
                  <span style={{ ...cell, color: tone }}>{what}</span>
                  <span style={mono}>{p.clicked_at ? `${stamp(p.clicked_at)}${p.click_count > 1 ? ` · ${p.click_count}×` : ''}` : ''}</span>
                </div>
              )
            })}
            {people.length > 0 && sliced.length === 0 && <div className="c-bempty">Nobody in this group.</div>}
          </div>
          {sliced.length > 500 && <div style={{ ...mono, height: 36, padding: '0 16px', display: 'flex', alignItems: 'center', flexShrink: 0, background: 'var(--c-wash)' }}>First 500 of {sliced.length.toLocaleString()}</div>}
        </>
      )}
    </div>
  )
}
