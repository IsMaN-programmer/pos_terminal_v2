import { useEffect, useState } from 'react'
import { locale, useT } from '../i18n'
import type { Screen } from '../data/types'
import { useProfilePhoto } from '../utils/profilePhoto'

export default function PosHeader({ screen, title, staffName, role, onProfile, profileOpen = false }: {
  screen: Screen; title?: string; staffName: string; role: string; onProfile?: () => void; profileOpen?: boolean
}) {
  const t = useT()
  const [now, setNow] = useState(() => new Date())
  const [photo] = useProfilePhoto(staffName)
  const uzMonths = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr']
  const uzDays = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba']
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(id) }, [])
  const screenTitle = title ?? (screen === 'tables' || screen === 'profile' ? t('Столы', 'Stollar', 'Tables')
    : screen === 'history' ? t('История', 'Tarix', 'History')
    : screen === 'orders' ? t('Заказы', 'Buyurtmalar', 'Orders')
    : screen === 'fiscal_module' ? t('Фискальный модуль', 'Fiskal modul', 'Fiscal module')
    : t('Меню', 'Menyu', 'Menu'))
  const profile = <>
    {role === 'admin' && !photo
      ? <span className="admin-default-avatar"><img src="/admin-design/header-avatar.svg" alt="" /></span>
      : <img src={photo || '/pos-design/avatar.png'} alt="" />}
    <span><strong title={staffName}>{staffName}</strong><small>{role === 'admin' ? t('Администратор', 'Rahbar', 'Administrator') : role === 'cashier' ? t('Кассир', 'Kassir', 'Cashier') : role === 'kitchen' ? t('Кухня', 'Oshxona', 'Kitchen') : t('Официант', 'Ofitsiant', 'Waiter')}</small></span>
  </>
  return <header className="pos-topbar">
    <h1>{screenTitle}</h1>
    <div className="pos-clock"><strong>{now.toLocaleTimeString(locale(), { hour12: false })}</strong>
      <span>{t(now.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }), `${now.getDate()}-${uzMonths[now.getMonth()]}`, now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }))} | {t(now.toLocaleDateString('ru-RU', { weekday: 'long' }), uzDays[now.getDay()], now.toLocaleDateString('en-GB', { weekday: 'long' }))}</span>
    </div>
    {onProfile ? <button className="pos-profile-trigger" onClick={onProfile} aria-expanded={profileOpen} aria-controls="pos-profile-dialog" aria-label={t('Открыть профиль', 'Profilni ochish', 'Open profile')}>{profile}</button>
      : <div className="pos-profile-trigger">{profile}</div>}
  </header>
}
