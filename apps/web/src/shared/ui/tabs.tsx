import { useId, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'

type TabItem = { id: string; label: string; content: ReactNode }

export function Tabs({ label, items }: { label: string; items: readonly [TabItem, ...TabItem[]] }) {
  const [active, setActive] = useState(items[0].id)
  const selected = items.some((item) => item.id === active) ? active : items[0].id
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const id = useId()

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = items.length - 1
    const next = event.key === 'ArrowLeft' ? (index + last) % items.length
      : event.key === 'ArrowRight' ? (index + 1) % items.length
      : event.key === 'Home' ? 0 : event.key === 'End' ? last : null
    if (next === null) return
    event.preventDefault()
    const item = items[next]
    if (item) setActive(item.id)
    buttons.current[next]?.focus()
  }

  return (
    <div className="tabs">
      <div className="tabs__list" role="tablist" aria-label={label}>
        {items.map((item, index) => (
          <button key={item.id} type="button" role="tab" id={`${id}-${item.id}-tab`} aria-controls={`${id}-${item.id}-panel`} aria-selected={selected === item.id} tabIndex={selected === item.id ? 0 : -1} ref={(node) => { buttons.current[index] = node }} onClick={() => setActive(item.id)} onKeyDown={(event) => onKeyDown(event, index)}>{item.label}</button>
        ))}
      </div>
      {items.map((item) => (
        <div key={item.id} role="tabpanel" id={`${id}-${item.id}-panel`} aria-labelledby={`${id}-${item.id}-tab`} hidden={selected !== item.id} tabIndex={0} className="tabs__panel">{item.content}</div>
      ))}
    </div>
  )
}
