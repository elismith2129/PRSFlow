'use client'
// ─────────────────────────────────────────────────────────────────────────────
// Nadine's design tracker — the agreement on screen (Eli, 2026-12-07).
// The text itself is written by lib/designAgreement.ts and SAVED when signed;
// these three pieces only show saved text and collect a signature.
//   AgreementFirstVisit  what the designer sees before anything else
//   AgreementView        the "Agreement" view inside the tracker (both sides)
//   AgreementText        the scrolling text box both of them use
// The text is shown exactly as saved (pre-wrapped plain text), so what is on
// screen is what was agreed, character for character.
// ─────────────────────────────────────────────────────────────────────────────
import { useState, type CSSProperties } from 'react'
import { toast } from '@/components/ui/Toaster'
import { checkParty, type AgreementState, type Party } from '@/lib/designAgreement'

const lbl: CSSProperties = { fontSize: 9.5, fontWeight: 800, letterSpacing: '.11em', textTransform: 'uppercase', opacity: 0.45 }
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })

export function AgreementText({ body, height }: { body: string; height: string | number }) {
  return (
    <div className="c-panel" style={{ height, boxSizing: 'border-box', padding: '14px 16px', overflowY: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 13, lineHeight: 1.55 }}>
      {body}
    </div>
  )
}

export function downloadAgreement(body: string) {
  const url = URL.createObjectURL(new Blob([body], { type: 'text/plain;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'Nadines design consulting agreement.txt'
  a.click()
  URL.revokeObjectURL(url)
}

export function AgreementView({ state }: { state: AgreementState }) {
  if (!state.body) return <div className="c-panel" style={{ padding: 24, opacity: 0.6, fontSize: 13 }}>No agreement has been signed yet. Eli signs it in Setup.</div>
  return (
    <div>
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10, fontSize: 12.5 }}>
        <span>{state.client ? `Client: signed by ${state.client.signed_name}, ${when(state.client.signed_at)}` : 'Client: not signed'}</span>
        <span style={{ opacity: state.designer ? 1 : 0.6 }}>{state.designer ? `Designer: agreed by ${state.designer.signed_name}, ${when(state.designer.signed_at)}` : 'Designer: has not agreed yet'}</span>
        <span style={{ flex: 1 }} />
        <button className="c-soft c-control c-raised" onClick={() => downloadAgreement(state.body!)}>Download a copy</button>
      </div>
      <AgreementText body={state.body} height="clamp(280px, calc(100dvh - 420px), 620px)" />
    </div>
  )
}

export function AgreementFirstVisit({ body, clientName, onAgree }: {
  body: string
  clientName: string
  onAgree: (v: Party & { signed_name: string }) => Promise<boolean>
}) {
  const [f, setF] = useState({ legal_name: '', mailing_address: '', phone: '', email: '', signed_name: '' })
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(p => ({ ...p, [k]: e.target.value }))
  const submit = async () => {
    const c = checkParty(f)
    if (!c.ok) { toast(c.error, 'error'); return }
    if (!agree) { toast('Tick the box to agree.', 'error'); return }
    setBusy(true)
    await onAgree(c.value)
    setBusy(false)
  }
  const field = (label: string, k: keyof typeof f, span: number, extra?: Record<string, unknown>) => (
    <label style={{ gridColumn: `span ${span}`, minWidth: 0 }}>
      <div style={{ ...lbl, marginBottom: 4 }}>{label}</div>
      <input className="c-input c-inset2" value={f[k]} onChange={set(k)} {...extra} />
    </label>
  )
  return (
    <div style={{ maxWidth: 760 }}>
      <div style={{ fontSize: 14, lineHeight: 1.55, marginBottom: 12 }}>
        Before the tracker opens, please read the consulting agreement with {clientName}. It is the whole deal in plain text.
        If anything in it is not what you agreed with Eli, stop here and tell him; he can change it and you will be shown the new text.
      </div>
      <AgreementText body={body} height="min(52dvh, 520px)" />
      <div style={{ display: 'flex', margin: '8px 0 16px' }}>
        <button className="c-lz-action" style={{ border: 'none' }} onClick={() => downloadAgreement(body)}>Download a copy</button>
      </div>
      <div style={{ ...lbl, marginBottom: 8 }}>Your details (they become part of the agreement)</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
        {field('Legal name, or your business name', 'legal_name', 2, { maxLength: 160, autoComplete: 'name' })}
        {field('Mailing address', 'mailing_address', 2, { maxLength: 300, autoComplete: 'street-address' })}
        {field('Phone', 'phone', 1, { maxLength: 40, inputMode: 'tel', autoComplete: 'tel' })}
        {field('Email', 'email', 1, { maxLength: 160, inputMode: 'email', autoComplete: 'email' })}
      </div>
      <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', margin: '16px 0 12px', fontSize: 13.5, lineHeight: 1.5, cursor: 'pointer' }}>
        <input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} style={{ width: 18, height: 18, marginTop: 2, flexShrink: 0 }} />
        <span>I have read this agreement and I agree to it. I understand that typing my name and pressing the button is my signature.</span>
      </label>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <label style={{ flex: 1, minWidth: 220 }}>
          <div style={{ ...lbl, marginBottom: 4 }}>Type your full name to sign</div>
          <input className="c-input c-inset2" value={f.signed_name} onChange={set('signed_name')} maxLength={160} />
        </label>
        <button className="c-btn c-control c-raised-primary" style={{ height: 32 }} disabled={busy} onClick={submit}>{busy ? 'Saving…' : 'I agree'}</button>
      </div>
    </div>
  )
}
