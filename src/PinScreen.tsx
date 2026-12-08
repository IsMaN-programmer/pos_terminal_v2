import { useState, useEffect, useRef } from 'react'
import { dataStore } from './services/dataStore'
import { useT, getLang, setLang, type Lang } from './i18n'
import { isNativeMobile } from './services/capacitor'
import { saveMobileConnection } from './services/mobileConnection'
import type { TerminalStaff } from './data/types'

const PIN_LANGS: Lang[] = ['ru', 'uz', 'en']
const PIN_LANG_SHORT: Record<Lang, string> = { ru: 'RU', uz: 'UZ', en: 'EN' }
const PIN_BACKGROUNDS = [55, 68, 67, 70, 71, 56, 63, 65]
const BACKGROUND_KEY = 'pos_v2_pin_background'

interface PinScreenProps {
  onComplete: (staff: TerminalStaff) => void
  validatePin?: (pin: string) => Promise<TerminalStaff | undefined>
}

const STORAGE_KEY = 'pos_v2_staff'

function loadStaff(): TerminalStaff[] {
  try {
    const raw = dataStore.getItem(STORAGE_KEY)
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function saveStaff(staff: TerminalStaff[]) {
  dataStore.setItem(STORAGE_KEY, JSON.stringify(staff))
}

export default function PinScreen({ onComplete, validatePin }: PinScreenProps) {
  const t = useT()
  const [staff, setStaff] = useState<TerminalStaff[]>(() => validatePin ? [] : loadStaff())
  const [pin, setPin] = useState('')
  const [step, setStep] = useState<'setup' | 'login'>('login')
  const [error, setError] = useState('')
  const pinRef = useRef('')
  const verifying = useRef(false)
  const [background, setBackground] = useState(() => localStorage.getItem(BACKGROUND_KEY) || '/pos-design/pin-background-67.png')
  const [choosingBackground, setChoosingBackground] = useState(false)
  const backgroundInput = useRef<HTMLInputElement>(null)
  function chooseBackground(value: string) {
    try { localStorage.setItem(BACKGROUND_KEY, value); setBackground(value); setChoosingBackground(false) }
    catch { setError(t('Не удалось сохранить изображение', 'Rasmni saqlab bo‘lmadi', 'Unable to save image')) }
  }

  useEffect(() => {
    if (validatePin) return
    if (staff.length === 0) setStep('setup')
    else setStep('login')
  }, [])
  useEffect(() => validatePin ? undefined : dataStore.subscribe(STORAGE_KEY, () => setStaff(loadStaff())), [validatePin])
  useEffect(() => {
    if (staff.length && step === 'setup') setStep('login')
  }, [staff, step])

  function handleNumpad(val: string) {
    if (verifying.current) return
    setError('')
    if (val === 'clear') { pinRef.current = ''; setPin(''); return }
    if (val === 'back') { pinRef.current = pinRef.current.slice(0, -1); setPin(pinRef.current); return }
    if (pinRef.current.length >= 4) return
    const next = pinRef.current + val
    pinRef.current = next
    setPin(next)

    if (next.length === 4) {
      if (validatePin) {
        verifying.current = true
        void validatePin(next).then(found => {
          if (found) onComplete(found)
          else setError(t('Неверный PIN-код', 'PIN-kod noto‘g‘ri', 'Invalid PIN'))
        }).catch(error => {
          setError(error instanceof Error ? error.message : String(error))
        }).finally(() => {
          verifying.current = false
          pinRef.current = ''
          setPin('')
        })
        return
      }
      if (step === 'setup') {
        // Staff is managed on the cash register.
        if (isNativeMobile()) {
          setError(t('Создайте сотрудника на кассе во вкладке «Роли».', 'Kassadagi «Rollar» bo‘limida xodim yarating.', 'Create a staff member in the Roles tab on the cash register.'))
          setTimeout(() => { pinRef.current = ''; setPin('') }, 1200)
          return
        }
        const nextId = Math.max(...staff.map(s => s.id), 0) + 1
        const account: TerminalStaff = { id: nextId, name: t('Администратор', 'Administrator', 'Administrator'), pin: next, role: 'admin' }
        const updated = [...staff, account]
        saveStaff(updated)
        setStaff(updated)
        setStep('login')
        pinRef.current = ''
        setPin('')
      } else {
        const found = staff.find(s => s.pin === next)
        if (found && isNativeMobile() && found.role !== 'waiter' && found.role !== 'kitchen') {
          setError(t('Другие роли недоступны', 'Boshqa rollar mavjud emas', 'Other roles are not available'))
          setTimeout(() => { pinRef.current = ''; setPin('') }, 1200)
        } else if (found) {
          onComplete(found)
        } else {
          setError(t('Неверный PIN-код', 'PIN-kod noto‘g‘ri', 'Invalid PIN'))
          setTimeout(() => { pinRef.current = ''; setPin('') }, 600)
        }
      }
    }
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (choosingBackground) { if (e.key === 'Escape') setChoosingBackground(false); return }
      if (/^[0-9]$/.test(e.key)) { handleNumpad(e.key); return }
      if (e.key === 'Backspace') { handleNumpad('back'); return }
      if (e.key === 'Escape' || e.key === 'c' || e.key === 'C') { handleNumpad('clear'); return }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  return (
    <div className="pin-overlay pos-pin-screen" style={{ backgroundImage: `url("${background}")` }}>
      {isNativeMobile() && (
        <button
          type="button"
          className="pin-lang-btn pin-exit-btn"
          title={t('Отключиться от кассы', 'Kassadan uzilish', 'Disconnect from cash register')}
          onClick={() => {
            saveMobileConnection('')
            window.dispatchEvent(new Event('pos:mobile-connection-changed'))
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
          </svg>
        </button>
      )}
      {isNativeMobile() && (
        <button
          type="button"
          className="pin-lang-btn"
          onClick={() => {
            const cur = getLang()
            setLang(PIN_LANGS[(PIN_LANGS.indexOf(cur) + 1) % PIN_LANGS.length])
          }}
          title="Language / Til / Язык"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" />
            <line x1="2" y1="12" x2="22" y2="12" />
            <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
          </svg>
          <span>{PIN_LANG_SHORT[getLang()]}</span>
        </button>
      )}
      <section className={`pos-pin-card${error ? ' has-error' : ''}`} aria-labelledby="pin-title">
        <img className="pos-pin-logo" src="/pos-design/logo.png" alt="Virtual Kassa" />
        <h1 id="pin-title">{validatePin ? t('Кухня', 'Oshxona', 'Kitchen') : step === 'setup' ? t('Создание PIN-кода', 'PIN-kod yaratish', 'Create PIN') : t('Вход в систему', 'Tizimga kirish', 'Sign in')}</h1>
        <p className="pos-pin-subtitle">{step === 'setup'
          ? t('Придумайте PIN-код администратора', 'Administrator PIN-kodini yarating', 'Create the administrator PIN')
          : t('Введите PIN-код для входа', 'Kirish uchun PIN-kodingizni tering', 'Enter your PIN to sign in')}</p>
        <div className="pin-dots" aria-label={`${pin.length} / 4`}>
          {[0, 1, 2, 3].map(i => <span key={i} className={`pin-dot${i < pin.length ? ' filled' : ''}${i === pin.length ? ' current' : ''}${error ? ' error' : ''}`} />)}
        </div>
        {error && <div className="pos-pin-error" role="alert"><img src="/pos-design/pin-error.png" alt="" /><span>{error}</span></div>}
        <div className="numpad">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => <button key={n} type="button" className="numpad-btn" onClick={() => handleNumpad(String(n))}>{n}</button>)}
          <button type="button" className="numpad-btn" onClick={() => handleNumpad('clear')} aria-label={t('Очистить', 'Tozalash', 'Clear')}>C</button>
          <button type="button" className="numpad-btn" onClick={() => handleNumpad('0')}>0</button>
          <button type="button" className="numpad-btn" onClick={() => handleNumpad('back')} aria-label={t('Удалить цифру', 'Raqamni o‘chirish', 'Delete digit')}><img src="/pos-design/pin-delete.png" alt="" /></button>
        </div>
      </section>
      <button className="pos-pin-palette" type="button" onClick={() => setChoosingBackground(true)} aria-label={t('Изменить фон', 'Fon rasmini o‘zgartirish', 'Change background')}><img src="/pos-design/palette.png" alt="" /></button>
      {choosingBackground && <div className="pos-pin-background-overlay" onClick={() => setChoosingBackground(false)}>
        <section className="pos-pin-background-dialog" role="dialog" aria-modal="true" aria-labelledby="background-title" onClick={event => event.stopPropagation()}>
          <button type="button" className="pos-pin-background-close" onClick={() => setChoosingBackground(false)} aria-label={t('Закрыть', 'Yopish', 'Close')}>×</button>
          <h2 id="background-title">{t('Изменить фон', 'Fon rasmini o‘zgartirish', 'Change background')}</h2>
          <p>{t('Выберите готовый фон или загрузите свой', 'Tayyor fonni tanlang yoki o‘z rasmingizni yuklang', 'Choose a background or upload your image')}</p>
          <div className="pos-pin-background-grid">
            {PIN_BACKGROUNDS.map(id => { const url = `/pos-design/pin-background-${id}.png`; return <button key={id} className={background === url ? 'selected' : ''} onClick={() => chooseBackground(url)} aria-label={`${t('Фон', 'Fon', 'Background')} ${id}`}><img src={url} alt="" />{background === url && <span>✓</span>}</button> })}
            <button className="pos-pin-upload" onClick={() => backgroundInput.current?.click()}><img src="/pos-design/image-add.png" alt="" /><strong>{t('Добавить фото', 'Rasim qo‘shish', 'Add image')}</strong></button>
          </div>
          <input ref={backgroundInput} type="file" accept="image/*" hidden onChange={event => {
            const file = event.target.files?.[0]
            if (!file?.type.startsWith('image/')) return
            const reader = new FileReader()
            reader.onload = () => { if (typeof reader.result === 'string') chooseBackground(reader.result) }
            reader.readAsDataURL(file)
          }} />
        </section>
      </div>}
    </div>
  )
}
