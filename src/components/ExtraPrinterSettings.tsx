import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../i18n'
import type { TerminalInfo } from '../services/network'
import { saveExtraPrinters, type ExtraPrinter } from '../services/extraPrinters'
import { useExtraPrinters } from './useExtraPrinters'
import BluetoothPrinterSelect from './BluetoothPrinterSelect'

interface Props {
  children: ReactNode
  disabled: boolean
  nativeMobile: boolean
  terminals: TerminalInfo[]
  terminalName: string
  printerOptionsFor: (target: { terminal: string; printer: string }) => string[]
}

export default function ExtraPrinterSettings({ children, disabled, nativeMobile, terminals, terminalName, printerOptionsFor }: Props) {
  const t = useT()
  const printers = useExtraPrinters()
  const [editing, setEditing] = useState<{ id?: string } | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState('')

  function update(id: string, patch: Partial<ExtraPrinter>) {
    saveExtraPrinters(printers.map(p => {
      if (p.id !== id) return p
      const next = { ...p, ...patch }
      if (patch.terminal !== undefined && patch.terminal !== p.terminal && !printerOptionsFor(next).includes(p.printer)) next.printer = ''
      return next
    }))
  }

  function saveName() {
    const value = name.trim()
    if (!value) { setError(t('Введите название', 'Nomini kiriting', 'Enter a name')); return }
    if (printers.some(p => p.id !== editing?.id && p.name.toLocaleLowerCase() === value.toLocaleLowerCase())) {
      setError(t('Такое название уже есть', 'Bu nom allaqachon mavjud', 'This name already exists'))
      return
    }
    if (editing?.id) update(editing.id, { name: value })
    else saveExtraPrinters([...printers, { id: globalThis.crypto?.randomUUID?.() || `printer-${Date.now()}-${Math.random().toString(36).slice(2)}`, name: value, terminal: '', printer: '', paperSize: '58' }])
    setEditing(null)
  }

  return <>
    <div className="printer-settings-heading">
      <h3>{t('Настройка печати', 'Chop etish sozlamalari', 'Print settings')}</h3>
      {!disabled && <button className="modal-btn save extra-printer-add" onClick={() => { setEditing({}); setName(''); setError('') }}>
        + {t('Добавить принтер', 'Printer qo‘shish', 'Add printer')}
      </button>}
    </div>
    {children}
    {!disabled && printers.map(p => {
      const options = printerOptionsFor(p)
      const knownTerminal = terminals.some(term => term.id === p.terminal)
      return <div className="extra-printer-settings" key={p.id}>
        <div className="extra-printer-heading">
          <span>{t('Настройка принтера для', 'Printer sozlamalari:', 'Printer settings for')} {p.name}</span>
          <div className="extra-printer-actions">
            <button type="button" aria-label={t('Изменить название', 'Nomini o‘zgartirish', 'Rename')} title={t('Изменить название', 'Nomini o‘zgartirish', 'Rename')} onClick={() => { setEditing({ id: p.id }); setName(p.name); setError('') }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m16 3 5 5-12 12-6 1 1-6Z" /><path d="m14 5 5 5" /></svg>
            </button>
            <button type="button" className="danger" aria-label={t('Удалить принтер', 'Printerni o‘chirish', 'Delete printer')} title={t('Удалить принтер', 'Printerni o‘chirish', 'Delete printer')} onClick={() => saveExtraPrinters(printers.filter(item => item.id !== p.id))}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7" /></svg>
            </button>
          </div>
        </div>
        <div className="admin-settings-printer-block">
          {nativeMobile ? <BluetoothPrinterSelect value={p.printer} onChange={printer => update(p.id, { printer })} paperWidth={Number(p.paperSize)} /> : <>
            <div className="admin-settings-printer-group">
              <label htmlFor={`extra-terminal-${p.id}`}>{t('Терминал', 'Terminal', 'Terminal')}</label>
              <select id={`extra-terminal-${p.id}`} className="admin-settings-printer-select" value={p.terminal} onChange={e => update(p.id, { terminal: e.target.value })}>
                <option value="">{t('Эта касса', 'Shu kassa', 'This cash register')}</option>
                {p.terminal && !knownTerminal && <option value={p.terminal}>{p.terminal}</option>}
                {terminals.filter(term => term.name !== terminalName).map(term => <option key={term.id} value={term.id}>{term.name}{term.ip ? ` (${term.ip})` : ''}{!term.connected ? ` — ${t('не в сети', 'tarmoqda emas', 'offline')}` : ''}</option>)}
              </select>
            </div>
            <div className="admin-settings-printer-group">
              <label htmlFor={`extra-printer-${p.id}`}>{t('Принтер', 'Printer', 'Printer')}</label>
              <select id={`extra-printer-${p.id}`} className="admin-settings-printer-select" value={p.printer} onChange={e => update(p.id, { printer: e.target.value })}>
                <option value="">— {t('Выберите принтер', 'Printerni tanlang', 'Select printer')} —</option>
                {p.printer && !options.includes(p.printer) && <option value={p.printer}>{p.printer}</option>}
                {options.map(option => <option key={option} value={option}>{option}</option>)}
              </select>
            </div>
          </>}
          <div className="admin-settings-printer-group">
            <label htmlFor={`extra-paper-${p.id}`}>{t('Формат бумаги', 'Qog‘oz formati', 'Paper format')}</label>
            <select id={`extra-paper-${p.id}`} className="admin-settings-printer-select" value={p.paperSize} onChange={e => update(p.id, { paperSize: e.target.value as '58' | '80' })}>
              <option value="58">58 мм</option><option value="80">80 мм</option>
            </select>
          </div>
        </div>
      </div>
    })}
    {editing && createPortal(<div className="modal-overlay printer-modal-overlay" onClick={() => setEditing(null)}>
      <form className="confirm-modal printer-name-modal" role="dialog" aria-modal="true" aria-labelledby="printer-name-title" onClick={e => e.stopPropagation()} onSubmit={e => { e.preventDefault(); saveName() }}>
        <h3 id="printer-name-title">{t('Настройка принтера для…', 'Printer sozlamalari…', 'Printer settings for…')}</h3>
        <label htmlFor="extra-printer-name">{t('Название', 'Nomi', 'Name')}</label>
        <input id="extra-printer-name" autoFocus maxLength={60} value={name} onChange={e => { setName(e.target.value); setError('') }} placeholder={t('Например: шашлычной, бара', 'Masalan: kabobxona, bar', 'For example: grill, bar')} />
        {error && <div role="alert" className="pin-error">{error}</div>}
        <div className="confirm-actions"><button type="button" className="modal-btn cancel" onClick={() => setEditing(null)}>{t('Отмена', 'Bekor qilish', 'Cancel')}</button><button type="submit" className="modal-btn save">{t('Сохранить', 'Saqlash', 'Save')}</button></div>
      </form>
    </div>, document.body)}
  </>
}
