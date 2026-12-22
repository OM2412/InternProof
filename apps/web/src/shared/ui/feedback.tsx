import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import { Icon } from './icon'
import type { IconName } from './icon'

type Tone = 'neutral' | 'success' | 'warning' | 'danger'
const alertIcon: Record<Tone, IconName> = { neutral: 'info', success: 'check', warning: 'warning', danger: 'cross' }

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`badge tone-${tone}`}><span className="badge__dot" aria-hidden="true" />{children}</span>
}

export function Card({ className = '', ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div className={`card ${className}`} {...props} />
}

export function Alert({ tone = 'neutral', title, children, announce }: { tone?: Tone; title: string; children?: ReactNode; announce?: 'polite' | 'assertive' }) {
  return (
    <div className={`alert tone-${tone}`} role={announce === 'assertive' ? 'alert' : announce === 'polite' ? 'status' : undefined}>
      <Icon name={alertIcon[tone]} />
      <div><strong>{title}</strong>{children && <div className="alert__detail">{children}</div>}</div>
    </div>
  )
}

export function EmptyState({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <Card className="empty-state">
      <span className="empty-state__icon"><Icon name="inbox" size={24} /></span>
      <h2>{title}</h2>
      <p>{description}</p>
      {action && <div>{action}</div>}
    </Card>
  )
}

export function LoadingState({ label }: { label: string }) {
  return <div className="loading-state" role="status"><span className="spinner" aria-hidden="true" />{label}</div>
}
