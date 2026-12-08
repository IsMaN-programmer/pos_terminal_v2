import { useState, useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useT, tr, locale, getLang, setLang } from '../i18n'
import PosToast from './PosToast'
import { useProfilePhoto } from '../utils/profilePhoto'

interface ProfileProps {
  onClose?: () => void
  onChangeRole?: () => void
  onExit?: () => Promise<void>
  updateAction?: ReactNode
  shiftActive?: boolean
  shiftStartTime?: string
  shiftEndTime?: string
  shiftEnding?: boolean
  shiftNumber?: string
  shiftSales?: number
  shiftServed?: number
  onShiftStart?: (time: string) => void
  onShiftEnd?: (time: string) => Promise<void> | void
  activeTableCount?: number
  userRole?: string
  staffName?: string
  staffId?: string
  staffPhone?: string
  networkBlocked?: boolean
}

function formatTime(d: Date) {
  const dateStr = d.toLocaleDateString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric' })
  const timeStr = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
  return `${dateStr} ${timeStr}`
}

export default function Profile({ onClose, onChangeRole, onExit, updateAction, shiftActive = false, shiftStartTime = '—', shiftEnding = false, shiftNumber = '—', shiftSales = 0, shiftServed = 0, onShiftStart, onShiftEnd, activeTableCount = 0, userRole = 'waiter', staffName = 'Пользователь', staffId, staffPhone, networkBlocked = false }: ProfileProps) {
  const t = useT()
  const [toast, setToast] = useState<string | null>(null)
  const [now, setNow] = useState(Date.now())
  const [confirmShift, setConfirmShift] = useState(false)
  const [closingShift, setClosingShift] = useState(false)
  const [shiftError, setShiftError] = useState('')
  const shiftBusy = useRef(false)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [exiting, setExiting] = useState(false)
  const [exitError, setExitError] = useState(false)
  const exitBusy = useRef(false)
  const exitDialog = useRef<HTMLElement>(null)
  const profileDialog = useRef<HTMLElement>(null)
  const canExit = window.electronAPI?.isDesktop === true && typeof window.electronAPI.exitFullscreen === 'function'
  const [languagesOpen, setLanguagesOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [photo, setPhoto] = useProfilePhoto(staffName)
  const photoInput = useRef<HTMLInputElement>(null)
  const paidTotal = shiftSales
  const servedTables = shiftServed
  const roleLabel = userRole === 'cashier' ? t('Кассир', 'Kassir', 'Cashier') : userRole === 'admin' ? t('Администратор', 'Administrator', 'Administrator') : t('Официант', 'Ofitsiant', 'Waiter')

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
    profileDialog.current?.focus()
    return () => trigger?.focus()
  }, [])

  useEffect(() => {
    if (!confirmLogout) return
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    exitDialog.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (!exitBusy.current) setConfirmLogout(false)
      }
      if (event.key !== 'Tab') return
      const buttons = Array.from(exitDialog.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || [])
      if (!buttons.length) { event.preventDefault(); return }
      const first = buttons[0], last = buttons[buttons.length - 1]
      if (event.shiftKey && (document.activeElement === first || document.activeElement === exitDialog.current)) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && (document.activeElement === last || document.activeElement === exitDialog.current)) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => { document.removeEventListener('keydown', onKeyDown); previousFocus?.focus() }
  }, [confirmLogout])

  async function handleExit() {
    if (!canExit || exitBusy.current) return
    exitBusy.current = true
    setExiting(true)
    setExitError(false)
    try {
      if (onExit) await onExit()
      else if (!await window.electronAPI!.exitFullscreen()) throw new Error('Application did not close')
      setConfirmLogout(false)
    } catch {
      setExitError(true)
    } finally {
      exitBusy.current = false
      setExiting(false)
    }
  }

  const workHours = shiftActive ? (() => {
    try {
      const parts = (shiftStartTime || '').split(' ')
      if (parts.length !== 2) return '—'
      const [dd, mm, yyyy] = parts[0].split('.').map(Number)
      const [hh, min] = parts[1].split(':').map(Number)
      const d = new Date(yyyy, mm - 1, dd, hh, min)
      if (isNaN(d.getTime())) return '—'
      const ms = Math.max(0, now - d.getTime())
      const h = Math.floor(ms / 3600000)
      const m = Math.floor((ms % 3600000) / 60000)
      if (h > 0) return `${h} ${t('ч', 's', 'h')} ${m} ${t('мин', 'daq', 'min')}`
      return `${m} ${t('мин', 'daq', 'min')}`
    } catch {
      return '—'
    }
  })() : '—'

  useEffect(() => {
    if (shiftEnding) {
      const timer = setTimeout(() => {
        onChangeRole?.()
      }, 3000)
      return () => clearTimeout(timer)
    }
  }, [shiftEnding, onChangeRole])

  function showToast(msg: string) {
    setToast(msg)
    setTimeout(() => setToast(null), 2500)
  }

  function handleShiftAction() {
    if (networkBlocked) {
      showToast(tr('Сначала создайте IP или подключитесь к кассе в настройках', 'Avval sozlamalarda IP yarating yoki kassaga ulaning', 'Please create an IP or connect to the cash register in Settings first'))
      return
    }
    if (!shiftActive) {
      onShiftStart?.(formatTime(new Date()))
    } else if (activeTableCount > 0) {
      showToast(tr('Сначала завершите все активные заказы', 'Avval barcha faol buyurtmalarni yakunlang', 'Please complete all active orders first'))
    } else {
      setShiftError('')
      setConfirmShift(true)
    }
  }

  async function confirmShiftEnd() {
    if (shiftBusy.current) return
    shiftBusy.current = true
    setClosingShift(true)
    setShiftError('')
    try {
      await onShiftEnd?.(formatTime(new Date()))
      setConfirmShift(false)
    } catch (error) {
      setShiftError(error instanceof Error ? error.message : t('Не удалось завершить смену', 'Smenani yakunlab bo‘lmadi', 'Could not end the shift'))
    } finally {
      shiftBusy.current = false
      setClosingShift(false)
    }
  }

  return <div className="pos-profile-overlay" onClick={() => { if (!closingShift && !shiftEnding) onClose?.() }} onKeyDown={event => {
    if (event.key === 'Escape' && !confirmLogout && !confirmShift && !shiftEnding) onClose?.()
  }}>
    <section ref={profileDialog} id="pos-profile-dialog" tabIndex={-1} className="pos-profile-card" role="dialog" aria-modal="true" aria-label={t('Профиль', 'Profil', 'Profile')} onClick={event => event.stopPropagation()}>
      {onClose && <button className="pos-profile-close pos-icon-btn" disabled={closingShift || shiftEnding} onClick={onClose} aria-label={t('Закрыть', 'Yopish', 'Close')}><img src="/pos-design/close.png" alt="" /></button>}
      <div className="pos-profile-avatar-wrap"><img className="pos-profile-avatar" src={photo || '/pos-design/profile-avatar.png'} alt="" /><button className="pos-profile-camera" onClick={() => photoInput.current?.click()} aria-label={t('Изменить фото', 'Rasmni o‘zgartirish', 'Change photo')}><img src="/pos-design/profile-camera.png" alt="" /></button></div>
      <input ref={photoInput} hidden type="file" accept="image/*" onChange={event => {
        const file = event.target.files?.[0]
        if (!file?.type.startsWith('image/')) return
        const reader = new FileReader()
        reader.onload = () => { try { if (typeof reader.result === 'string') setPhoto(reader.result) } catch { showToast(t('Не удалось сохранить фото', 'Rasmni saqlab bo‘lmadi', 'Unable to save photo')) } }
        reader.readAsDataURL(file)
      }} />
      <button className="pos-profile-name" onClick={() => setDetailsOpen(!detailsOpen)} aria-expanded={detailsOpen} title={t('Данные профиля и смены', 'Profil va smena ma’lumotlari', 'Profile and shift details')}>{staffName}</button>
      <div className="pos-profile-language-wrap"><button className="pos-profile-language-btn" aria-expanded={languagesOpen} onClick={() => setLanguagesOpen(!languagesOpen)}><img src="/pos-design/language.png" alt="" /><span>{t('Язык', 'Til', 'Language')}</span><img className="pos-language-chevron" src="/pos-design/chevron-down.png" alt="" /></button>
        {languagesOpen && <div className="pos-profile-language-options" role="radiogroup" aria-label={t('Язык', 'Til', 'Language')}>{(['uz', 'ru', 'en'] as const).map(language => <button key={language} role="radio" aria-checked={getLang() === language} onClick={() => setLang(language)}><span>{({ uz: 'O‘zbekcha', ru: 'Русский', en: 'English' })[language]}</span><span className="pos-language-radio" aria-hidden="true" /></button>)}</div>}
      </div>
      {userRole === 'admin' ? updateAction
        : <button className="pos-primary-btn" disabled={closingShift || shiftEnding} onClick={handleShiftAction}>{shiftActive || shiftEnding ? t('Завершить смену', 'Smenani yakunlash', 'End shift') : t('Начать смену', 'Smenani boshlash', 'Start shift')}</button>}
      <button className="pos-primary-btn pos-profile-logout" disabled={!canExit} onClick={() => { if (canExit) { setExitError(false); setConfirmLogout(true) } }}><img src="/pos-design/logout.png" alt="" />{t('Выйти', 'Chiqish', 'Exit')}</button>
      {detailsOpen && <div className="pos-profile-details"><dl>
        <div><dt>{t('Роль', 'Rol', 'Role')}</dt><dd>{roleLabel}</dd></div><div><dt>ID</dt><dd>{staffId || '—'}</dd></div><div><dt>{t('Телефон', 'Telefon', 'Phone')}</dt><dd>{staffPhone || '—'}</dd></div>
        {userRole !== 'admin' && <>
          <div><dt>{t('Смена', 'Smena', 'Shift')}</dt><dd>{shiftNumber}</dd></div><div><dt>{t('Начало', 'Boshlanishi', 'Start')}</dt><dd>{shiftStartTime}</dd></div><div><dt>{t('Время работы', 'Ish vaqti', 'Working time')}</dt><dd>{workHours}</dd></div>
          <div><dt>{t('Продажи', 'Savdolar', 'Sales')}</dt><dd>{paidTotal.toLocaleString()}</dd></div><div><dt>{t('Обслужено столов', 'Xizmat qilingan stollar', 'Tables served')}</dt><dd>{servedTables}</dd></div>
        </>}
      </dl></div>}
      {toast && <PosToast message={toast} />}
      {shiftEnding && <p>{t('Смена завершена, перенаправление…', 'Smena yakunlandi…', 'Shift ended, redirecting…')}</p>}
    </section>
    {confirmShift && <div className="modal-overlay" onClick={event => { event.stopPropagation(); if (!closingShift) setConfirmShift(false) }}><div className="modal-content" role="dialog" aria-modal="true" aria-busy={closingShift} onClick={event => event.stopPropagation()}>
      <h3 className="modal-title">{t('Завершить смену?', 'Smenani yakunlash?', 'End shift?')}</h3>
      <p>{t('Все заказы закрыты. После завершения откроется ввод PIN-кода.', 'Barcha buyurtmalar yopilgan. Smenani yakunlagach, PIN-kod oynasi ochiladi.', 'All orders are closed. Ending the shift returns to PIN entry.')}</p>
      {userRole === 'cashier' && <p>{t('Очередь кухни очистится. Чеки останутся в истории.', 'Oshxona navbati tozalanadi. Cheklar tarixda qoladi.', 'The kitchen queue will clear. Receipts stay in History.')}</p>}
      {shiftError && <p className="pos-profile-message" role="alert">{shiftError}</p>}
      <div className="modal-actions"><button className="modal-btn cancel" disabled={closingShift} onClick={() => setConfirmShift(false)}>{t('Отмена', 'Bekor qilish', 'Cancel')}</button><button className="modal-btn save" disabled={closingShift} onClick={() => void confirmShiftEnd()}>{closingShift ? t('Завершение…', 'Yakunlanmoqda…', 'Ending…') : t('Подтвердить', 'Tasdiqlash', 'Confirm')}</button></div>
    </div></div>}
    {confirmLogout && createPortal(<div className="pos-exit-overlay" onClick={event => { event.stopPropagation(); if (!exitBusy.current) setConfirmLogout(false) }}>
      <section ref={exitDialog} className="pos-exit-modal" tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="pos-exit-title" aria-describedby="pos-exit-description" aria-busy={exiting} onClick={event => event.stopPropagation()}>
        <img className="pos-exit-illustration" src="/pos-design/exit-confirm.png" alt="" />
        <h2 id="pos-exit-title">{t('Закрыть приложение?', 'Tizimdan chiqasizmi?', 'Close the application?')}</h2>
        <p id="pos-exit-description">{t('Приложение закроется. Смена не завершится.', 'Dastur yopiladi. Smena yakunlanmaydi.', 'The application will close. Your shift stays open.')}<br />{t('Открытые заказы сохранятся.', 'Ochiq buyurtmalar saqlanadi.', 'Open orders will be saved.')}</p>
        {exitError && <p className="pos-exit-error" role="alert">{t('Не удалось выйти. Проверьте сохранение данных и повторите попытку.', 'Chiqib bo‘lmadi. Ma’lumotlar saqlanganini tekshiring va qayta urinib ko‘ring.', 'Unable to exit. Check that your data is saved and try again.')}</p>}
        <div className="pos-exit-actions"><button className="pos-exit-cancel" disabled={exiting} onClick={() => setConfirmLogout(false)}>{t('Отмена', 'Bekor qilish', 'Cancel')}</button><button className="pos-exit-confirm" disabled={exiting} onClick={() => void handleExit()}><img src="/pos-design/logout.png" alt="" />{exiting ? t('Закрытие…', 'Yopilmoqda…', 'Closing…') : t('Выйти', 'Chiqish', 'Exit')}</button></div>
      </section>
    </div>, document.body)}
  </div>
}
