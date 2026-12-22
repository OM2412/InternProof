import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import { Button } from './controls'
import { Icon } from './icon'

export function Dialog({ open, onOpenChange, title, description, children }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string; children: ReactNode }) {
  const element = useRef<HTMLDialogElement>(null)
  const id = useId()

  useEffect(() => {
    const dialog = element.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog ref={element} className="dialog" aria-labelledby={`${id}-title`} aria-describedby={description ? `${id}-description` : undefined} onClose={(event) => { if (!event.currentTarget.open && open) onOpenChange(false) }}>
      <div className="dialog__heading">
        <h2 id={`${id}-title`}>{title}</h2>
        <Button className="icon-button" variant="quiet" aria-label="Close dialog" onClick={() => onOpenChange(false)}><Icon name="close" /></Button>
      </div>
      {description && <p id={`${id}-description`} className="muted">{description}</p>}
      <div className="dialog__body">{children}</div>
    </dialog>
  )
}
