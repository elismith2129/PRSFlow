'use client'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import React, { useEffect, useState } from 'react'
import { supabase, Lead } from '@/lib/supabase'
import { useIsMobile } from '@/hooks/useIsMobile'
import { Wordmark } from '@/components/layout/Wordmark'
import { PRSFloIcon } from '@/components/PRSFloIcon'
import { useUserProfile } from '@/hooks/useUserProfile'
import { useWoInvoicesVersion } from '@/hooks/useWoInvoicesVersion'
import { useWebInquiries } from '@/components/notifications/WebInquiryProvider'
import { fetchApprovalsQueue } from '@/lib/billing'
import { needsActionCounts } from '@/lib/crm'
import { useMyMemos } from '@/hooks/useMyMemos'
import { unreadCount } from '@/lib/memos'
import { Sun, Moon } from 'lucide-react'
import { MenuLink } from '@/components/layout/LinkMenu'
import { ADDR_EVENT, basePath, rememberedAddress } from '@/lib/navMemory'
import { useMenuPrefs } from '@/hooks/useMenuPrefs'

/**
 * SIDE NAV RAIL — spec §14a, ported from docs/design-refs/dashboard-final.html.
 * Replaces the top nav (Nav.tsx) as the app frame.
 *
 * NO DROP-DOWNS (v1.64.0, Eli 2026-12-28 — docs/design-refs/rail-flat-options.html,
 * option A). "im really not liking the nav bar everything is condensed at the
 * top and you have to drop down everything i think i want to move back to the
 * main stuff not having drop down its just there." This REVERSES the Ramp
 * rework of 2026-10-12 (five click-to-open groups, one open at a time).
 *   · The MAIN pages are plain rows, always there, in clusters with a small gap
 *     between them. Nothing opens, nothing closes, nothing moves.
 *   · Everything else is behind ONE row, More, in a panel that opens BESIDE the
 *     rail (inline in the phone drawer), so the rail itself never changes shape.
 *   · THE PAGE YOU ARE ON IS OUTLINED, on every row now, not only inside a group.
 *   · WHICH PAGES ARE MAIN IS EACH PERSON'S OWN (same day: "is there a way to
 *     build into the app settings a way to change what stays and whats hidden?").
 *     Settings → Edit menu. Saved to their login in menu_prefs as the CHANGES
 *     from the default below (hooks/useMenuPrefs). It moves a page between the
 *     rail and More and nothing else: who may see a page is still filterItems().
 *   · The rail must STILL never scroll (ruling 2026-10-12, not reversed). That
 *     is what MAX_MAIN is for: the edit panel will not pin past it. All 22
 *     pages flat was measured at about 800px against Eli's 728px window, which
 *     is why "everything just there" (option B) was not built.
 * To add a page: one line in PAGES. Give it `main: true` only if most people
 * who can see it open it most days.
 * Badges are functional counts only (no badge without a real count behind it)
 * and sit on the PAGE they belong to; a closed group shows its page's count so
 * a number is never hidden behind a click.
 * Mobile: 52px top bar with a hamburger; the rail slides in as a drawer
 * (Eli's ruling 2026-08-06 — hamburger over bottom tabs).
 */

type RailItem = { href: string; label: string; ic: string; dim?: boolean }

/** Every page the rail can show, in the order they appear.
 *  `cluster` puts a small gap in the main list where it changes.
 *  `more` is the heading the page sits under in the More panel. */
type RailPage = RailItem & {
  cluster: 'top' | 'business' | 'ops' | 'people' | 'own'
  more: 'Billing' | 'Operations' | 'People' | 'Other'
  /** In the menu by default. Each person can change it (Edit menu). */
  main?: boolean
  /** Always in the menu; cannot be moved to More. */
  locked?: boolean
  /** A shorter name for the row when it is in the menu. */
  mainLabel?: string
}

const PAGES: RailPage[] = [
  { href: '/', label: 'Dashboard', ic: '▦', cluster: 'top', more: 'Other', main: true, locked: true },
  { href: '/calendar', label: 'Calendar', ic: '▤', cluster: 'top', more: 'Other', main: true, locked: true },
  // My Day is RETIRED (2026-09-06, the dashboard∪my-day merge) — the Noir
  // dashboard IS my day now. /my-day redirects home.

  { href: '/crm', label: 'Leads & clients', ic: '◎', cluster: 'business', more: 'Other', main: true },
  // /texting is the Contacts page (Eli only). The Texting view was removed in
  // v1.63.1; the route kept its address.
  { href: '/texting', label: 'Contacts', ic: '◉', cluster: 'business', more: 'Other', main: true },
  // Billing replaced WO Hub (ruling 2026-08-11). /wo-hub still exists and still
  // works; it is simply not in the nav.
  { href: '/billing', label: 'Billing Hub', mainLabel: 'Billing', ic: '▽', cluster: 'business', more: 'Billing', main: true },
  // Owners + Eli, filtered below.
  { href: '/lakers', label: 'Lakers', ic: '·', cluster: 'business', more: 'Other' },
  { href: '/petty-cash', label: 'Petty Cash', ic: '·', cluster: 'business', more: 'Billing' },
  // SRS payouts (2026-10-01) — owner/manager/billing only (filtered below; RLS
  // says the same).
  { href: '/srs', label: 'SRS', ic: '·', cluster: 'business', more: 'Billing' },
  { href: '/rates', label: 'Rates', ic: '·', cluster: 'business', more: 'Billing' },
  { href: '/ap-protocols', label: 'Client AP Protocols', ic: '·', cluster: 'business', more: 'Billing' },

  // FLAGS IS NOT A RAIL ITEM (2026-10-05). It is the second tab of /daily-ops.
  // /flags and /tasks are redirect stubs — do not re-add either. A tech still
  // gets a "Flags" row: see techItem() below.
  { href: '/daily-ops', label: 'Daily Ops', ic: '◔', cluster: 'ops', more: 'Operations', main: true },
  { href: '/shift-notes', label: 'Shift Notes', ic: '≡', cluster: 'ops', more: 'Operations', main: true },
  { href: '/memos', label: 'Memos', ic: '✎', cluster: 'ops', more: 'Operations', main: true },
  // Leaves the framed app: /runner is the runner's own phone layout.
  { href: '/runner', label: 'Runner Hub', ic: '·', cluster: 'ops', more: 'Operations' },
  { href: '/mic-inventory', label: 'Mic Inventory', ic: '·', cluster: 'ops', more: 'Operations' },
  { href: '/engineers', label: 'Engineers', ic: '·', cluster: 'ops', more: 'Operations' },
  // Room lock (2026-11-19) — lock / unlock a room's Mac. Owner/manager only
  // (filtered below; RLS and the database functions say the same).
  { href: '/rooms', label: 'Room lock', ic: '·', cluster: 'ops', more: 'Operations' },

  { href: '/punches', label: 'Punches', ic: '◷', cluster: 'people', more: 'People' },
  { href: '/hiring', label: 'Hiring', ic: '·', cluster: 'people', more: 'People' },
  { href: '/training', label: 'Training', ic: '·', cluster: 'people', more: 'People' },
  // Job titles and what each carries — read by Hiring.
  { href: '/positions', label: 'Positions', ic: '·', cluster: 'people', more: 'People' },

  // Nadine's is its own row (Eli, 2026-12-07: "just put this on the rail on its
  // own for me"). Still Eli-only: filterItems() below drops it for everyone
  // else, and the page body guards itself.
  { href: '/nadines', label: "Nadine's", ic: '◇', cluster: 'own', more: 'Other', main: true },
]
const MORE_ORDER: RailPage['more'][] = ['Billing', 'Operations', 'People', 'Other']
/** The most rows the menu may hold, Dashboard and Calendar included. At 29.5px
 *  a row, 14 rows plus More, Settings and Settings' three open rows still fit a
 *  700px-tall window. Raise it only after measuring. */
const MAX_MAIN = 14
// Rarely-used items live behind the foot's Settings disclosure (Eli,
// 2026-08-17): DEV, the theme toggle, Sign Out. SOP + the hints toggle live on
// /training (they are learning tools, not settings).
const SETTINGS_LINKS: RailItem[] = [
  // TEMPORARY nav item (rollout feedback board) — dimmed like the mock's DEV entry.
  { href: '/feedback', label: 'DEV', ic: '∴', dim: true },
]

/** The columns needsActionCounts reads — nothing else is fetched for the badge. */
type BadgeLead = Pick<Lead, 'status' | 'last_contact' | 'created_at' | 'keep_hot_until' | 'parked_until' | 'needs_contact'>

export function Rail({ hiddenForWelcome = false }: { hiddenForWelcome?: boolean } = {}) {
  const pathname = usePathname()
  const router = useRouter()
  const isMobile = useIsMobile()
  const [menuOpen, setMenuOpen] = useState(false)
  /** The panel beside the rail: the More pages, or the same pages with a
   *  switch each (Edit menu). One at a time; closes on any navigation. */
  const [panel, setPanel] = useState<'more' | 'edit' | null>(null)
  const [theme, setTheme] = useState<'dark' | 'light'>('dark')
  const [settingsOpen, setSettingsOpen] = useState(false)
  // NAV MEMORY (Eli, 2026-11-09 — lib/navMemory). A rail link points at the
  // address you last had open on that page (/billing?v=cod&bins=balance), not
  // the bare path, so "go look at the calendar, come back" lands where you
  // were. Read after mount (localStorage) so the server and first client
  // render agree; refreshed whenever a page rewrites its address.
  const [addrTick, setAddrTick] = useState(0)
  useEffect(() => {
    const bump = () => setAddrTick(t => t + 1)
    window.addEventListener(ADDR_EVENT, bump)
    return () => window.removeEventListener(ADDR_EVENT, bump)
  }, [])
  const [mounted, setMounted] = useState(false)
  useEffect(() => { setMounted(true) }, [])
  function hrefFor(item: RailItem): string {
    if (!mounted) return item.href
    const base = basePath(item.href)
    // A link that carries its own query (tech's /daily-ops?tab=flags) is a
    // deliberate destination — leave it.
    if (item.href.includes('?') || base === '/') return item.href
    void addrTick
    return rememberedAddress(base)
  }
  const [badgeLeads, setBadgeLeads] = useState<BadgeLead[]>([])
  const [approvalsDue, setApprovalsDue] = useState(0)
  const { profile } = useUserProfile()
  // Memos unread (2026-09-14) — the shared memos channel, same as the gate.
  const { memos: myMemos } = useMyMemos(profile)
  const memosUnread = unreadCount(myMemos)
  const { leadsVersion } = useWebInquiries()
  const woVersion = useWoInvoicesVersion()

  // Role gating. A runner gets no internal nav at all (AuthGuard bounces them
  // to /runner — belt and braces here). Nadine's and Texting & campaigns are
  // Eli-only (nav item only; each page body guards itself).
  const isEli = profile?.email === 'eli@paramountrecording.com'
  const isRunner = profile?.role === 'runner'
  const isTech = profile?.role === 'tech'
  const filterItems = <T extends RailItem>(items: T[]): T[] => items.filter(item => {
    // Tech gets neither the money nor the CRM (Eli, 2026-09-16: "they don't
    // need much but cal and flags").
    if (isTech && (item.href === '/crm' || item.href === '/texting')) return false
    if (isTech && (item.href.startsWith('/billing') || item.href === '/ap-protocols' || item.href === '/petty-cash')) return false
    if (item.href === '/nadines' && !isEli) return false
    // Texting & campaigns is Eli's (ruling 2026-10-12). Campaigns always was;
    // Texting used to be open to every CRM role.
    if (item.href === '/texting' && !isEli) return false
    // Hiring holds pay and separations — owner/manager only (2026-09-21); the
    // page body and RLS say the same.
    if (item.href === '/hiring'
      && profile?.role !== 'owner'
      && profile?.role !== 'manager') return false
    if (item.href === '/positions'
      && profile?.role !== 'owner'
      && profile?.role !== 'manager') return false
    if (item.href === '/srs'
      && profile?.role !== 'owner'
      && profile?.role !== 'manager'
      && profile?.role !== 'billing') return false
    if (item.href === '/lakers' && profile?.role !== 'owner' && !isEli) return false
    if (item.href === '/rooms'
      && profile?.role !== 'owner'
      && profile?.role !== 'manager') return false
    if (item.href === '/rates'
      && profile?.role !== 'owner'
      && profile?.role !== 'manager'
      && profile?.role !== 'billing') return false
    // Shift Notes inherits /my-day's audience (2026-08-24) — owner/manager/
    // billing/asst manager. tech/runner get nothing (runners have their own
    // channel).
    if (item.href === '/shift-notes'
      && !isEli
      && profile?.role !== 'manager'
      && profile?.role !== 'billing'
      && profile?.role !== 'asst_manager'
      && profile?.role !== 'owner') return false
    return true
  })

  // Whether the CRM is this person's to see. `crmShown` is the nav answer (it
  // is true while the profile is still loading, like every un-gated row, so the
  // phone bar doesn't blink); `canSeeCrm` waits for the profile before a query.
  const crmShown = !isRunner && filterItems([{ href: '/crm', label: '', ic: '' }]).length > 0
  const canSeeCrm = !!profile && crmShown

  // LEADS & CLIENTS BADGE: leads that need action — the same number the CRM's
  // Leads word and Needs Action pill show (lib/crm needsActionCounts is the one
  // source; never re-derive it here). It replaced the grey unreviewed-
  // registrations count, which now sits on the CRM's Registrations word.
  // Only the six columns the count reads are fetched, and only leads that can
  // still be in the queue. Paged: a bare select stops at 1,000 rows. Refreshed
  // by the shared leads channel (WebInquiryProvider) — never open another one.
  // The rows are kept, not the number: a lead becomes DUE by the clock with no
  // database event, so the count is taken at render (see leadsDue below).
  useEffect(() => {
    if (!canSeeCrm) { setBadgeLeads([]); return }
    let live = true
    ;(async () => {
      let all: BadgeLead[] = []
      let from = 0
      const BATCH = 1000
      while (true) {
        const { data, error } = await supabase
          .from('leads')
          .select('status, last_contact, created_at, keep_hot_until, parked_until, needs_contact')
          // Booked, DNB and leasing leads are never in the queue. A null status
          // is kept so this filter can never drop a row the count would keep.
          .or('status.is.null,status.not.in.(booked,dead,leasing)')
          .order('id', { ascending: true })
          .range(from, from + BATCH - 1)
        if (error || !data || data.length === 0) break
        all = all.concat(data as BadgeLead[])
        if (data.length < BATCH) break
        from += BATCH
      }
      if (live) setBadgeLeads(all)
    })()
    return () => { live = false }
  }, [canSeeCrm, leadsVersion])
  const leadsDue = needsActionCounts(badgeLeads).total

  // Billing Hub badge: invoices waiting on an owner's approval — the Dropbox
  // "need approvals" folder filling up, visible from every page (Eli,
  // 2026-09-01; option A of billing-approval-notify-options.html). OWNERS
  // ONLY: nobody else can approve, so for them it would be someone else's
  // to-do. Teal, not hot — work is waiting, nothing is wrong. Same derivation
  // as the hub's strip (lib/billing approvalQueue) so they always agree.
  const isOwnerForBadge = profile?.role === 'owner' || profile?.email === 'eli@paramountrecording.com'
  useEffect(() => {
    if (!isOwnerForBadge) { setApprovalsDue(0); return }
    let live = true
    fetchApprovalsQueue().then(q => { if (live) setApprovalsDue(q.length) })
    return () => { live = false }
  }, [isOwnerForBadge, woVersion])

  // Apply the saved theme on mount (DEFAULT DARK). Must agree with the
  // pre-paint script in app/layout.tsx or the page flips on hydration.
  useEffect(() => {
    const saved = localStorage.getItem('prsflo-theme')
    const t = saved === 'light' ? 'light' : 'dark'
    setTheme(t)
    const root = document.documentElement
    if (t === 'light') root.setAttribute('data-theme', 'light')
    else root.removeAttribute('data-theme')
  }, [])

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    const root = document.documentElement
    if (next === 'light') root.setAttribute('data-theme', 'light')
    else root.removeAttribute('data-theme')
    localStorage.setItem('prsflo-theme', next)
  }

  async function handleSignOut() {
    await supabase.auth.signOut()
    router.replace('/login')
  }

  /** A tech's only business on /daily-ops is the Flags tab (the page shows
   *  them nothing else), so their rail row says so and lands there. Same
   *  route, honest label — everyone else sees "Daily Ops". */
  function techItem<T extends RailItem>(item: T): T {
    return isTech && item.href === '/daily-ops'
      ? { ...item, href: '/daily-ops?tab=flags', label: 'Flags' }
      : item
  }

  function isActive(href: string) {
    // Links may carry a query (/daily-ops?tab=flags); match on the path part
    // only, since usePathname() never includes the query string.
    const base = href.split('?')[0]
    return base === '/' ? pathname === '/' : pathname.startsWith(base)
  }

  /** The count that belongs to a PAGE, and its colour. Hot = needs you now
   *  (leads going stale). Teal = yours to act on, nothing wrong (approvals,
   *  memos). One place, so a page's row and its closed group can't disagree. */
  function badgeFor(href: string): { n: number; cls: string; title: string } | null {
    const base = href.split('?')[0]
    if (base === '/crm' && leadsDue > 0) return { n: leadsDue, cls: 'c-hot', title: 'Leads that need action' }
    if (base === '/billing' && approvalsDue > 0) return { n: approvalsDue, cls: 'c-ok', title: 'Invoices ready for your approval' }
    if (base === '/memos' && memosUnread > 0) return { n: memosUnread, cls: 'c-ok', title: 'Memos waiting for you' }
    return null
  }
  function renderBadge(b: { n: number; cls: string; title: string } | null) {
    return b ? <span className={`c-rail-badge ${b.cls}`} title={b.title}>{b.n > 99 ? '99+' : b.n}</span> : null
  }

  function renderItem(item: RailItem) {
    const active = isActive(item.href)
    return (
      <MenuLink
        key={item.href}
        href={hrefFor(item)}
        label={item.label}
        className={`c-rail-link${active ? ' c-on c-here' : ''}`}
        ariaCurrent={active ? 'page' : undefined}
        style={item.dim && !active ? { opacity: 0.35 } : undefined}
        onNavigate={() => setMenuOpen(false)}
      >
        <span className="c-rail-ic">{item.ic}</span>
        {item.label}
        {renderBadge(badgeFor(item.href))}
      </MenuLink>
    )
  }

  // ── What is in the menu and what is behind More, for this person ─────────
  // `key` is the page's own path, kept because techItem() rewrites a tech's
  // /daily-ops link and the saved lists must not depend on who is looking.
  const { prefs, failed: prefsFailed, save: savePrefs } = useMenuPrefs(isRunner ? null : profile?.id)
  const pages = filterItems(PAGES).map(p => ({ ...techItem(p), key: p.href }))
  const inMenu = (p: { key: string; main?: boolean; locked?: boolean }) =>
    !!p.locked || ((!!p.main || prefs.pinned.includes(p.key)) && !prefs.unpinned.includes(p.key))
  const mainPages = pages.filter(inMenu)
  const morePages = pages.filter(p => !inMenu(p))
  const moreActive = morePages.some(p => isActive(p.href))
  // A count is never hidden behind a click: More carries the first one inside it.
  const moreBadge = morePages.map(p => badgeFor(p.href)).find(Boolean) ?? null
  const menuFull = mainPages.length >= MAX_MAIN

  // Any navigation closes the panel.
  useEffect(() => { setPanel(null) }, [pathname])
  // So does a click anywhere else, and Escape. (The buttons that open it stop
  // their own click from reaching this, the way components/ui/Hint does.)
  useEffect(() => {
    if (!panel) return
    const close = () => setPanel(null)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPanel(null) }
    document.addEventListener('click', close)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('click', close); document.removeEventListener('keydown', onKey) }
  }, [panel])

  /** Move one page between the menu and More. Stored as a change FROM the
   *  default, so a default page is only ever in `unpinned` and a non-default
   *  page only ever in `pinned`. */
  function togglePage(p: { key: string; main?: boolean; locked?: boolean }) {
    if (p.locked) return
    const on = inMenu(p)
    if (!on && menuFull) return
    const without = (list: string[]) => list.filter(k => k !== p.key)
    savePrefs(p.main
      ? { pinned: without(prefs.pinned), unpinned: on ? [...without(prefs.unpinned), p.key] : without(prefs.unpinned) }
      : { pinned: on ? without(prefs.pinned) : [...without(prefs.pinned), p.key], unpinned: without(prefs.unpinned) })
  }

  /** The main rows, with a gap wherever the cluster changes. */
  function renderMain() {
    const out: React.ReactNode[] = []
    mainPages.forEach((p, i) => {
      if (i > 0 && mainPages[i - 1].cluster !== p.cluster) out.push(<div key={`gap-${p.key}`} className="c-rail-gap" aria-hidden />)
      out.push(renderItem({ ...p, label: p.mainLabel ?? p.label }))
    })
    return out
  }

  /** The panel. `more`: links under their headings. `edit`: every page this
   *  person can see, one tap each to keep it in the menu or send it to More. */
  function renderPanel() {
    if (!panel) return null
    if (panel === 'edit') {
      return (
        <div className="c-rail-more" role="dialog" aria-label="Edit menu" onClick={e => e.stopPropagation()}>
          <div className="c-rail-more-top">
            <span className="c-rail-more-ttl">Edit menu</span>
            <span className="c-rail-more-n" style={prefsFailed ? { color: 'var(--c-st-hot)' } : undefined}>
              {prefsFailed ? 'not loaded' : `${mainPages.length} of ${MAX_MAIN}`}
            </span>
            <button
              type="button" className="c-rail-more-reset"
              disabled={prefs.pinned.length === 0 && prefs.unpinned.length === 0}
              onClick={() => savePrefs({ pinned: [], unpinned: [] })}
            >Reset</button>
          </div>
          <div className="c-rail-more-grid">
            {pages.map(p => {
              const on = inMenu(p)
              const blocked = !!p.locked || (!on && menuFull)
              return (
                <button
                  key={p.key} type="button"
                  className={`c-rail-more-i c-pick${on ? ' c-in' : ''}`}
                  disabled={blocked} aria-pressed={on}
                  title={p.locked ? 'Always in the menu' : !on && menuFull ? 'The menu is full. Take one out first.' : on ? 'In the menu. Tap to move it to More.' : 'In More. Tap to keep it in the menu.'}
                  onClick={() => togglePage(p)}
                >
                  <span className="c-rail-more-dot" aria-hidden />
                  {p.label}
                </button>
              )
            })}
          </div>
        </div>
      )
    }
    return (
      <div className="c-rail-more" role="menu" aria-label="More pages" onClick={e => e.stopPropagation()}>
        {MORE_ORDER.map(heading => {
          const list = morePages.filter(p => p.more === heading)
          if (list.length === 0) return null
          return (
            <React.Fragment key={heading}>
              <div className="c-rail-more-h">{heading}</div>
              <div className="c-rail-more-grid">
                {list.map(p => (
                  <MenuLink
                    key={p.key}
                    href={hrefFor(p)}
                    label={p.label}
                    className={`c-rail-more-i${isActive(p.href) ? ' c-on' : ''}`}
                    ariaCurrent={isActive(p.href) ? 'page' : undefined}
                    onNavigate={() => { setPanel(null); setMenuOpen(false) }}
                  >
                    {p.label}
                    {renderBadge(badgeFor(p.href))}
                  </MenuLink>
                ))}
              </div>
            </React.Fragment>
          )
        })}
      </div>
    )
  }

  const railBody = (
    <>
      <div className="c-rail-wm">
        <Link href="/" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }} onClick={() => setMenuOpen(false)}>
          <PRSFloIcon size={26} />
          <Wordmark size={16} />
        </Link>
      </div>
      {!isRunner && (
        <>
          {renderMain()}
        </>
      )}
      <div className="c-rail-foot">
        {renderPanel()}
        {!isRunner && morePages.length > 0 && (
          <button
            type="button"
            onClick={e => { e.stopPropagation(); setPanel(p => (p === 'more' ? null : 'more')) }}
            className={`c-rail-link${panel === 'more' || moreActive ? ' c-on' : ''}${moreActive && panel !== 'more' ? ' c-here' : ''}`}
            aria-expanded={panel === 'more'}
            aria-haspopup="menu"
          >
            <span className="c-rail-ic">⋯</span>
            More
            {panel === 'more' ? null : renderBadge(moreBadge)}
            <span className="c-rail-caret">▸</span>
          </button>
        )}
        {/* SETTINGS — one quiet home for everything used once a week or less
            (Eli, 2026-08-17). Collapsed by default; state is per-render on
            purpose (it should never persist open). */}
        {settingsOpen && (
          <>
            {!isRunner && filterItems(SETTINGS_LINKS).map(i => renderItem(i))}
            {!isRunner && (
              <button
                type="button"
                onClick={e => { e.stopPropagation(); setPanel(p => (p === 'edit' ? null : 'edit')) }}
                className={`c-rail-link${panel === 'edit' ? ' c-on' : ''}`}
                aria-expanded={panel === 'edit'}
              >
                <span className="c-rail-ic">☰</span>
                Edit menu
              </button>
            )}
            <button onClick={toggleTheme} className="c-rail-link" aria-label="Toggle light/dark theme">
              <span className="c-rail-ic">{theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}</span>
              {theme === 'dark' ? 'Light mode' : 'Dark mode'}
            </button>
            <button onClick={async () => { setMenuOpen(false); await handleSignOut() }} className="c-rail-link">
              <span className="c-rail-ic">↩</span>
              Sign Out
            </button>
          </>
        )}
        <button
          onClick={() => setSettingsOpen(o => !o)}
          className={`c-rail-link${settingsOpen ? ' c-on' : ''}`}
          aria-expanded={settingsOpen}
        >
          <span className="c-rail-ic">⚙</span>
          Settings
          <span className="c-rail-caret">{settingsOpen ? '▾' : '▸'}</span>
        </button>
      </div>
    </>
  )

  // Hidden during the fresh-login welcome splash (same contract as the old Nav).
  const hideStyle = {
    opacity: hiddenForWelcome ? 0 : 1,
    pointerEvents: hiddenForWelcome ? ('none' as const) : undefined,
    transition: 'opacity 0.3s ease',
  }

  if (isMobile) {
    // The phone bar keeps its two shortcuts: CRM and Calendar. The CRM one
    // lands on Leads & clients and stays lit on the pages that used to be its
    // group (Contacts, Lakers).
    const crmLit = ['/crm', '/texting', '/lakers'].some(isActive)
    return (
      <>
        <div className="c-mobilebar" style={hideStyle}>
          <Link href="/" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <PRSFloIcon size={26} />
            <Wordmark size={16} />
          </Link>
          <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            {crmShown && (
              <Link
                href={hrefFor({ href: '/crm', label: 'CRM', ic: '' })}
                className={`c-rail-link${crmLit ? ' c-on' : ''}`}
                style={{ width: 'auto', padding: '6px 12px' }}
              >
                CRM
              </Link>
            )}
            {!isRunner && (
              <Link
                href={hrefFor({ href: '/calendar', label: 'Calendar', ic: '' })}
                className={`c-rail-link${isActive('/calendar') ? ' c-on' : ''}`}
                style={{ width: 'auto', padding: '6px 12px' }}
              >
                Calendar
              </Link>
            )}
            <button
              onClick={() => setMenuOpen(o => !o)}
              aria-label="Menu"
              className="c-rail-link"
              style={{ width: 44, height: 44, fontSize: 24, opacity: 1, justifyContent: 'center', padding: 0 }}
            >
              ≡
            </button>
          </div>
        </div>
        {menuOpen && (
          <>
            <div className="c-rail-overlay" onClick={() => setMenuOpen(false)} />
            <nav className="c-rail c-drawer">{railBody}</nav>
          </>
        )}
      </>
    )
  }

  return (
    <nav className="c-rail" style={hideStyle}>
      {railBody}
    </nav>
  )
}
