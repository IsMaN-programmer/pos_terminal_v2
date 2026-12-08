import PosIcon from './PosIcon'

export type ToastTone = 'success' | 'error'

export default function PosToast({ message, tone = 'error' }: { message: string; tone?: ToastTone }) {
  return <div className="pos-toast-region"><div className={`pos-toast ${tone}`} role={tone === 'error' ? 'alert' : 'status'}><PosIcon name={tone} /><span>{message}</span></div></div>
}
