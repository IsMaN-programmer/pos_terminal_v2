import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { isNativeMobile } from '../services/capacitor'
import { mobileConnection } from '../services/mobileConnection'
import { getMobileSyncState, subscribeMobileSync } from '../services/dataStore'
import type { Screen } from '../data/types'
import { UpdateButton, DesktopAutoUpdate } from '../updater'
import { MobileUpdateButton, MobileUpdateModals, useMobileUpdate } from '../mobileUpdater'
import { useT } from '../i18n'
import { useNetworkStore } from '../services/networkSocket'
import chairIcon from '../assets/icons/chair.png'
import cutleryIcon from '../assets/icons/cutlery.png'
import PosNavIcon from './PosNavIcon'
import PosHeader from './PosHeader'
import { AdminGlyph, AdminIcon } from './AdminUi'
import TouchKeyboard from './TouchKeyboard'

interface LayoutProps {
  currentScreen: Screen
  onNavigate: (screen: Screen) => void
  staffName: string
  onLogout: () => void
  onProfile?: () => void
  profileOpen?: boolean
  renderAdminProfile?: (updateAction: ReactNode) => ReactNode
  role: string
  children: ReactNode
}

export default function Layout({ currentScreen, onNavigate, staffName, onLogout, onProfile, profileOpen = false, renderAdminProfile, role, children }: LayoutProps) {
  const t = useT()
  const admin = role === 'admin'
  const kitchen = role === 'kitchen'
  const [expanded, setExpanded] = useState(false)
  const net = useNetworkStore()
  const sync = useSyncExternalStore(subscribeMobileSync, getMobileSyncState)
  const mobile = isNativeMobile()
  const blocked = mobile && !!mobileConnection().host && (net.connection !== 'connected' || !sync.ready)

  const isSlave = net.role === 'slave'
  const connLost = isSlave && net.connection !== 'connected'
  const bannerText = isSlave && connLost
    ? net.connection === 'kicked'
      ? t('Отключено администратором кассы', 'Kassa administratori tomonidan uzildi', 'Disconnected by cash register administrator')
      : t('Нет связи с кассой — переподключение...', 'Kassa bilan aloqa yo\'q — qayta ulanmoqda...', 'No connection to cash register — reconnecting...')
    : ''

  const LABEL: Record<string, string> = {
    tables: t('Столы', 'Stollar', 'Tables'),
    menu: t('Меню', 'Menyu', 'Menu'),
    history: t('История', 'Tarix', 'History'),
    fiscal_module: t('ФМ', 'FM', 'FM'),
    z_reports: t('Z-отчёт', 'Z-hisobot', 'Z report'),
    kitchen_display: t('Кухня', 'Oshxona', 'Kitchen'),
    admin_dashboard: t('Главная', 'Bosh sahifa', 'Dashboard'),
    admin_tables: t('Столы', 'Stollar', 'Tables'),
    admin_menu: t('Меню', 'Menyu', 'Menu'),
    admin_ingredients: t('Ингредиенты', 'Ingredientlar', 'Ingredients'),
    admin_history: t('История', 'Tarix', 'History'),
    admin_shift: t('Смена', 'Smena', 'Shift'),
    admin_roles: t('Роли', 'Rollar', 'Roles'),
    admin_branches: t('Филиалы', 'Filiallar', 'Branches'),
    admin_settings: t('Настройки', 'Sozlamalar', 'Settings'),
    admin_support: t('Помощь', 'Yordam', 'Help'),
    admin_modifiers: t('Модификаторы', 'Modifikatorlar', 'Modifiers'),
    admin_usage: t('Расходы', 'Xarajatlar', 'Expenses'),
    admin_salary: t('Зарплаты', 'Maoshlar', 'Salaries'),
  }

  const WAITER_NAV_ITEMS: { screen: Screen; icon: ReactNode; label: string }[] = [
    { screen: 'tables', icon: <img src={chairIcon} alt="" className="sidebar-nav-img" />, label: LABEL.tables },
    { screen: 'menu', icon: <img src={cutleryIcon} alt="" className="sidebar-nav-img" />, label: LABEL.menu },
    { screen: 'history', icon: <span className="pos-history-icon"><img src="/pos-design/nav-history.png" alt="" /></span>, label: LABEL.history },
  ]

  const CASHIER_NAV_ITEMS: { screen: Screen; icon: ReactNode; label: string }[] = [
    { screen: 'tables', icon: <img src={chairIcon} alt="" className="sidebar-nav-img" />, label: LABEL.tables },
    { screen: 'menu', icon: <img src={cutleryIcon} alt="" className="sidebar-nav-img" />, label: LABEL.menu },
    { screen: 'history', icon: <span className="pos-history-icon"><img src="/pos-design/nav-history.png" alt="" /></span>, label: LABEL.history },
    ...(!mobile ? [
      { screen: 'fiscal_module' as const, icon: <PosNavIcon name="fiscal" />, label: LABEL.fiscal_module },
      { screen: 'z_reports' as const, icon: <PosNavIcon name="report" />, label: LABEL.z_reports },
    ] : []),
  ]

  const adminScreens = ['dashboard', 'tables', 'menu', 'history', 'roles', 'shift', 'branches', 'settings'] as const
  const extraNav = [
    { screen: 'admin_ingredients', icon: <AdminIcon name="nav-ingredients.svg" />, label: LABEL.admin_ingredients },
    { screen: 'admin_usage', icon: <AdminIcon name="nav-expenses.svg" />, label: LABEL.admin_usage },
    { screen: 'admin_salary', icon: <AdminIcon name="nav-salaries.svg" />, label: LABEL.admin_salary },
    { screen: 'admin_support', icon: <AdminIcon name="nav-help.svg" />, label: LABEL.admin_support },
  ] satisfies { screen: Screen; icon: ReactNode; label: string }[]
  const activeExtra = extraNav.find(item => item.screen === currentScreen)
  const navItems = admin
    ? adminScreens.map(name => ({ screen: ('admin_' + name) as Screen, icon: <AdminIcon name={'nav-' + name + '.svg'} />, label: LABEL['admin_' + name] }))
        .concat(expanded ? extraNav : activeExtra ? [activeExtra] : [])
    : kitchen ? [{ screen: 'kitchen_display' as const, icon: <PosNavIcon name="kitchen" />, label: LABEL.kitchen_display }]
    : role === 'cashier' ? CASHIER_NAV_ITEMS : WAITER_NAV_ITEMS
  const mu = useMobileUpdate()
  return (
    <div className={`layout${admin ? ' admin-layout' : ' pos-layout'}${blocked ? ' mobile-connection-blocked' : ''}`}>
      <aside className="sidebar" inert={blocked ? true : undefined}>
        <img className="pos-brand" src={admin ? "/admin-design/brand.svg" : "/pos-design/logo.png"} alt="Virtual Kassa" />
        <nav className="sidebar-nav" id={admin ? "admin-nav" : undefined}>
          {navItems.map(item => (
            <button
              key={item.screen}
              className={`sidebar-btn${currentScreen === item.screen || (item.screen === 'menu' && ['order', 'payment', 'cashier_payment', 'kitchen'].includes(currentScreen)) ? ' active' : ''}`}
              onClick={() => onNavigate(item.screen)}
              title={item.label}
              aria-current={currentScreen === item.screen ? 'page' : undefined}
            >
              <span className="sidebar-icon">{!admin && (item.screen === 'tables' || item.screen === 'menu') ? <img src={`/pos-design/nav-${item.screen}.png`} alt="" className="sidebar-nav-img" /> : item.icon}</span>
              <span className="sidebar-label">{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          {admin && <button className="admin-more" aria-label={t('Дополнительные разделы', 'Qo‘shimcha bo‘limlar', 'More sections')} aria-expanded={expanded} aria-controls="admin-nav" onClick={() => setExpanded(open => !open)}><AdminGlyph name="down" /></button>}
          <button className="pos-lock-btn" title={t('Заблокировать', 'Qulflash', 'Lock')} onClick={onLogout}>
            <span className="sidebar-icon profile-nav-icon">
              <img src={admin ? "/admin-design/nav-lock.svg" : "/pos-design/lock.png"} alt="" />
            </span>
            <span className="sidebar-label">{t('Блок', 'Qulflash', 'Lock')}</span>
          </button>
        </div>
      </aside>
      <main className="main-content" data-admin-screen={admin ? currentScreen : undefined}>
        <PosHeader screen={currentScreen} title={admin || kitchen || currentScreen === 'z_reports' ? LABEL[currentScreen] : undefined} staffName={staffName} role={role} onProfile={kitchen ? undefined : onProfile || (() => onNavigate('profile'))} profileOpen={profileOpen} />
        {isSlave && (
          <div style={{
            position: 'sticky', top: 0, zIndex: 50,
            padding: '8px 16px', fontSize: 13, fontWeight: 600, textAlign: 'center',
            background: connLost ? '#fef2f2' : '#f0fdf4',
            color: connLost ? '#dc2626' : '#16a34a',
            borderBottom: `1px solid ${connLost ? '#fecaca' : '#bbf7d0'}`,
          }}>
            {connLost ? bannerText : `${t('Подключено к кассе', 'Kassaga ulangan', 'Connected to cash register')} ${net.masterIp}`}
          </div>
        )}
        {mobile && !!mobileConnection().host && sync.error && <div role="alert" className="pin-error" style={{ padding: 12 }}>{sync.error}</div>}
        <div className="mobile-content-shell" inert={blocked ? true : undefined}>{children}</div>
        {admin && !blocked && profileOpen && renderAdminProfile?.(mobile
          ? <MobileUpdateButton hasUpdate={!!mu.info} busy={mu.checking} onClick={mu.openPanel} icon="/admin-design/nav-update.svg" inProfile />
          : <UpdateButton icon="/admin-design/nav-update.svg" inProfile />)}
      </main>
      <TouchKeyboard key={currentScreen} />
      <DesktopAutoUpdate />
      <MobileUpdateModals info={mu.info} infoOpen={mu.infoOpen} onClose={() => mu.setInfoOpen(false)} />
    </div>
  )
}
