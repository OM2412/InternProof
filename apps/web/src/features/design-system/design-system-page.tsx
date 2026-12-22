import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Button, Field } from '../../shared/ui/controls'
import { Dialog } from '../../shared/ui/dialog'
import { Alert, Badge, Card, EmptyState, LoadingState } from '../../shared/ui/feedback'
import { Icon } from '../../shared/ui/icon'
import { Tabs } from '../../shared/ui/tabs'
import './design-system.css'

const palette = [
  ['Background', '--background', '#08121C'], ['Surface', '--surface', '#142433'],
  ['Border', '--border', '#263B49'], ['Primary text', '--text', '#F1F6F7'],
  ['Secondary text', '--muted', '#A5B8C3'], ['Emerald', '--emerald', '#46E4B0'],
  ['Warning', '--warning', '#F3AF52'], ['Danger', '--danger', '#F06565'],
] as const

function Foundations() {
  return (
    <div className="specimen-stack">
      <section className="specimen" aria-labelledby="palette-title">
        <div className="specimen__heading"><span>01 / Color</span><h2 id="palette-title">The night palette</h2></div>
        <ul className="palette">{palette.map(([name, token, hex]) => <li key={token}><span className="palette__swatch" style={{ background: `var(${token})` }} /><strong>{name}</strong><code>{hex}</code></li>)}</ul>
      </section>
      <section className="specimen" aria-labelledby="type-title">
        <div className="specimen__heading"><span>02 / Type</span><h2 id="type-title">Typography</h2></div>
        <div className="specimen-grid">
          <Card className="type-sample"><p className="type-sample__display">Space Grotesk</p><p>Display titles and navigation landmarks.</p></Card>
          <Card className="type-sample"><p className="type-sample__body">Inter</p><p>Body copy, labels, and instructions.</p></Card>
        </div>
      </section>
    </div>
  )
}

function Controls() {
  const [value, setValue] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const error = submitted && !value.trim() ? 'Enter a label for the example.' : undefined

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitted(true)
    if (!value.trim()) event.currentTarget.querySelector('input')?.focus()
  }

  return (
    <div className="specimen-stack">
      <section className="specimen" aria-labelledby="controls-title">
        <div className="specimen__heading"><span>03 / Controls</span><h2 id="controls-title">Buttons and fields</h2></div>
        <Card>
          <form className="demo-form" onSubmit={handleSubmit} noValidate>
            <div className="specimen-grid">
              <Field label="Example label" required value={value} onChange={(event) => { setValue(event.target.value); setSubmitted(false) }} hint="Try submitting an empty field to see its error state. Do not enter personal information." error={error} />
              <Field label="Unavailable field" value="Not editable in this preview" disabled />
            </div>
            <div className="demo-actions">
              <Button type="submit">Validate field</Button>
              <Button variant="secondary" onClick={() => { setValue(''); setSubmitted(false) }}>Reset</Button>
              <Button variant="quiet" onClick={() => setDialogOpen(true)}>Open dialog <Icon name="diagonal" size={16} /></Button>
              <Button disabled>Disabled</Button>
            </div>
            <div role="status">{submitted && !error && <Alert tone="success" title="Example label accepted">This validates the field locally. Nothing is sent or saved.</Alert>}</div>
          </form>
        </Card>
      </section>
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen} title="Preview dialog" description="This dialog is a local design-system example. Closing it returns you to the control that opened it.">
        <Button onClick={() => setDialogOpen(false)}>Done</Button>
      </Dialog>
      <section className="specimen" aria-labelledby="badges-title">
        <div className="specimen__heading"><span>04 / Labels</span><h2 id="badges-title">Badges</h2></div>
        <Card className="demo-actions"><Badge>Neutral</Badge><Badge tone="success">Success</Badge><Badge tone="warning">Warning</Badge><Badge tone="danger">Error</Badge></Card>
      </section>
    </div>
  )
}

function Feedback() {
  const [sample, setSample] = useState<'idle' | 'loading' | 'complete'>('idle')

  useEffect(() => {
    if (sample !== 'loading') return
    const timeout = window.setTimeout(() => setSample('complete'), 1400)
    return () => window.clearTimeout(timeout)
  }, [sample])

  return (
    <div className="specimen-stack">
      <section className="specimen" aria-labelledby="feedback-title">
        <div className="specimen__heading"><span>05 / Feedback</span><h2 id="feedback-title">System states</h2></div>
        <div className="specimen-grid">
          <Alert title="Information example">Preview components do not use a live service.</Alert>
          <Alert tone="success" title="Success example">A local operation completed as expected.</Alert>
          <Alert tone="warning" title="Warning example">Review the input before continuing.</Alert>
          <Alert tone="danger" title="Error example">An operation could not complete. The user can retry.</Alert>
        </div>
        <EmptyState title="Nothing to show" description="An empty state explains what’s missing and why. No review data is loaded here." />
        <Card className="loading-example">
          <p>This timer runs locally. It does not fetch data.</p>
          <div className="demo-actions">
            <Button variant="secondary" aria-disabled={sample === 'loading'} onClick={() => { if (sample !== 'loading') setSample('loading') }}>Preview loading</Button>
            {sample === 'loading' && <LoadingState label="Loading example…" />}
            <span role="status">{sample === 'complete' && 'Loading example complete.'}</span>
          </div>
        </Card>
      </section>
    </div>
  )
}

export function DesignSystemPage() {
  return (
    <div className="container design-page">
      <header className="design-intro">
        <p className="eyebrow">Interface reference / 01</p>
        <h1>Design system</h1>
        <p>Explore the foundations, controls, and feedback patterns used across InternProof. Examples run in this page only.</p>
      </header>
      <Tabs label="Design-system specimens" items={[
        { id: 'foundations', label: 'Foundations', content: <Foundations /> },
        { id: 'controls', label: 'Controls', content: <Controls /> },
        { id: 'feedback', label: 'Feedback', content: <Feedback /> },
      ]} />
    </div>
  )
}
