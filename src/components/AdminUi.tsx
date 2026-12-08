import { useEffect, useId, useRef, type ReactNode } from 'react'
import { useT } from '../i18n'

export function AdminIcon({ name }: { name: string }) {
  return <img className="admin-icon" src={`/admin-design/${name}`} alt="" />
}

const glyphs = {
  add: 'M12 5v14M5 12h14',
  edit: 'M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z',
  down: 'm6 9 6 6 6-6',
  right: 'M5 12h14m-7-7 7 7-7 7',
  search: 'M21 21l-4.35-4.35M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  sync: 'M23 4v6h-6M1 20v-6h6m-3.49-5a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15',
  eye: 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Zm14 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  eyeOff: 'M17.94 17.94A10.07 10.07 0 0 1 12 20C5 20 1 12 1 12a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24M1 1l22 22',
}

export function AdminGlyph({ name }: { name: keyof typeof glyphs | 'close' | 'delete' }) {
  if (name === 'close') return <img className="admin-glyph" src="/pos-design/close.png" alt="" width={48} height={48} />
  if (name === 'delete') return <img className="admin-glyph admin-glyph-delete" src="/admin-design/trash-24.png" alt="" width={24} height={24} />
  return <svg className="admin-glyph" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={glyphs[name]} /></svg>
}

export function AdminHeading({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return <div className="admin-heading">
    <div><h2>{title}</h2>{description && <p>{description}</p>}</div>
    {children && <div className="admin-tools">{children}</div>}
  </div>
}

export function AdminDialog({ title, onClose, children, className = '' }: { title: string; onClose: () => void; children: ReactNode; className?: string }) {
  const t = useT()
  const titleId = useId()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} className={`admin-dialog ${className}`} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onClose() }} onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <section>
      <div className="admin-dialog-heading">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="admin-button admin-square admin-dialog-close" onClick={onClose} aria-label={t('Закрыть', 'Yopish', 'Close')}><AdminGlyph name="close" /></button>
      </div>
      {children}
    </section>
  </dialog>
}

export function AdminDateRange({ from, to, onChange }: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  const t = useT()
  const [minimum, maximum] = from && to && from > to ? [to, from] : [from, to]
  const format = (date: string) => date.split('-').reverse().join('.')
  const value = minimum && maximum && minimum !== maximum ? `${format(minimum)} – ${format(maximum)}` : format(minimum || maximum)
  return <details className="admin-date">
    <summary className="admin-button"><AdminIcon name="calendar.svg" /><span>{value || t('Все даты', 'Barcha sanalar', 'All dates')}</span><AdminGlyph name="down" /></summary>
    <div className="admin-date-popover">
      <label>{t('С', 'Dan', 'From')}<input type="date" value={from} onChange={e => onChange(e.target.value, to)} /></label>
      <label>{t('По', 'Gacha', 'To')}<input type="date" value={to} onChange={e => onChange(from, e.target.value)} /></label>
      <div className="admin-tools">
        <button type="button" className="admin-button admin-subtle" onClick={() => onChange('', '')}>{t('Сбросить', 'Tozalash', 'Reset')}</button>
        <button type="button" className="admin-button admin-primary" onClick={e => e.currentTarget.closest('details')?.removeAttribute('open')}>{t('Готово', 'Tayyor', 'Done')}</button>
      </div>
    </div>
  </details>
}

export function adminInitials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(word => [...word][0]).join('').toLocaleUpperCase()
}
