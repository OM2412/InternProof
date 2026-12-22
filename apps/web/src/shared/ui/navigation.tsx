import { useId, useRef, useState } from 'react'
import { NavLink } from 'react-router'
import { Button } from './controls'
import { Icon } from './icon'
import type { IconName } from './icon'

export type NavigationItem = { path: string; label: string; icon?: IconName; planned?: boolean }

export function Navigation({ label, items, variant }: { label: string; items: readonly NavigationItem[]; variant: 'public' | 'workspace' }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()

  function close(restoreFocus: boolean) {
    setOpen(false)
    if (restoreFocus) trigger.current?.focus()
  }

  return (
    <nav
      aria-label={label}
      className={`nav nav--${variant}`}
      onKeyDown={(event) => { if (event.key === 'Escape' && open) { event.preventDefault(); close(true) } }}
      onBlur={(event) => { if (open && !event.currentTarget.contains(event.relatedTarget)) close(false) }}
    >
      <Button ref={trigger} aria-controls={id} aria-expanded={open} aria-label={variant === 'public' ? 'Site menu' : 'Workspace menu'} variant="secondary" className="nav__toggle icon-button" onClick={() => setOpen(!open)}><Icon name={open ? 'close' : 'menu'} /></Button>
      <ul id={id} className={`nav__list${open ? ' nav__list--open' : ''}`}>
        {items.map(({ path, label: itemLabel, icon, planned }) => (
          <li key={path}><NavLink to={path} end onClick={() => { if (open) close(true) }}>{icon && <Icon name={icon} size={18} />}<span>{itemLabel}</span>{planned && <span className="nav__planned">Planned</span>}</NavLink></li>
        ))}
      </ul>
    </nav>
  )
}
