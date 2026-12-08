const files = {
  back: 'icon-back', more: 'icon-more', remove: 'icon-remove',
  plus: 'quantity-plus', minus: 'quantity-minus', search: 'icon-search', scan: 'icon-scan',
  move: 'icon-move', transfer: 'icon-transfer', success: 'toast-success', error: 'toast-error',
  calendar: 'icon-calendar', right: 'icon-right', down: 'chevron-down', printer: 'icon-printer',
  ready: 'status-ready', delivered: 'status-delivered', sent: 'status-sent', cancelled: 'status-cancelled',
  add: 'card-add', subtract: 'card-subtract',
  emptyCheck: 'checkbox',
} as const

export default function PosIcon({ name, className = '' }: { name: keyof typeof files; className?: string }) {
  return <img className={`pos-glyph pos-glyph-${name} ${className}`} src={`/pos-design/${files[name]}.png`} alt="" aria-hidden="true" draggable={false} />
}
