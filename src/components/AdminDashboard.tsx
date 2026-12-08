import { useState } from 'react'
import type { HistoryEntry, Screen, StaffRecord, Table, TableOrderData } from '../data/types'
import { useT } from '../i18n'
import { cashierStatus, isCashierHistory, localDateKey, readAdminData, receiptBranch, receiptInRange, useAdminBranches } from '../utils/adminData'
import { entryItogo, entryQqs } from '../utils/historyTotals'
import { loadIngredients, loadRecipes } from '../services/ingredients'
import { AdminDateRange, AdminGlyph, AdminHeading, AdminIcon, adminInitials } from './AdminUi'

interface Props {
  history: HistoryEntry[]
  tables: Table[]
  tableOrders: Record<number, TableOrderData>
  onNavigate: (screen: Screen) => void
}

type Period = 'day' | 'week' | 'month' | 'year'

const branchIcons = ['dashboard-branch.svg', 'dashboard-branch-blue.svg', 'dashboard-branch-orange.svg', 'dashboard-branch-green.svg']

function DashboardIcon({ name }: { name: string }) {
  return <span className="admin-dashboard-icon"><AdminIcon name={name} /></span>
}

function dateRange(period: Period, reference = new Date()): [string, string] {
  const from = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate())
  if (period === 'week') from.setDate(from.getDate() - (from.getDay() + 6) % 7)
  if (period === 'month') from.setDate(1)
  if (period === 'year') from.setMonth(0, 1)
  return [localDateKey(from), localDateKey(reference)]
}

function ingredientCost(entries: HistoryEntry[]) {
  const recipes = loadRecipes()
  const prices = new Map(loadIngredients().map(ingredient => [ingredient.id, ingredient.price]))
  let total = 0
  for (const entry of entries) {
    if (!entry.items?.length) return null
    for (const item of entry.items) {
      const recipe = (item.mxik && recipes[item.mxik]) || (item.goodsId && recipes[item.goodsId])
      if (!recipe || !recipe.length) return null
      for (const ingredient of recipe) {
        const price = prices.get(ingredient.ingredientId)
        if (price == null || !Number.isFinite(price) || price <= 0) return null
        total += price * ingredient.qty * item.quantity
      }
    }
  }
  return total
}

function payments(entries: HistoryEntry[]) {
  const totals = { cash: 0, card: 0, uzqr: 0 }
  for (const entry of entries) {
    const amount = entryItogo(entry)
    if (entry.paymentMethod === 'split') {
      const cash = entry.cashPaymentSum || 0
      const uzqr = entry.uzqrPaymentSum || 0
      totals.cash += cash
      totals.uzqr += uzqr
      totals.card += entry.cardPaymentSum ?? Math.max(0, amount - cash - uzqr)
    } else if (entry.paymentMethod === 'cash') totals.cash += amount
    else if (entry.paymentMethod === 'card') totals.card += amount
    else if (entry.paymentMethod === 'uzqr' || entry.paymentMethod === 'click') totals.uzqr += amount
  }
  return totals
}

export default function AdminDashboard({ history, tables, tableOrders, onNavigate }: Props) {
  const t = useT()
  const branches = useAdminBranches()
  const [period, setPeriod] = useState<Period>('day')
  const [[from, to], setRange] = useState(() => dateRange('day'))
  const [branchId, setBranchId] = useState('')
  const branchesShown = branchId ? branches.filter(branch => String(branch.id) === branchId) : branches
  const cashHistory = history.filter(isCashierHistory)
  const branchHistory = branchId ? cashHistory.filter(entry => String(receiptBranch(entry, branches)?.id) === branchId) : cashHistory
  const lower = from && to && from > to ? to : from
  const upper = from && to && from > to ? from : to
  const inRange = branchHistory.filter(entry => receiptInRange(entry, lower, upper))
  const sales = inRange.filter(entry => cashierStatus(entry) === 'paid')
  const refunds = inRange.filter(entry => cashierStatus(entry) === 'refunded')
  const sum = (entries: HistoryEntry[]) => entries.reduce((total, entry) => total + entryItogo(entry), 0)
  const revenue = sum(sales)
  const costs = ingredientCost(sales)
  const vat = sales.reduce((total, entry) => total + entryQqs(entry), 0)
  const profit = costs === null ? null : Math.round(revenue - vat - costs)
  const waiters = readAdminData<StaffRecord[]>('pos_v2_staff', []).filter(person => person.role === 'waiter')
  const shifts = readAdminData<Record<number, { active?: boolean }>>('pos_v2_shiftByStaff', {})
  const active = tables.filter(table => ['occupied', 'ordered', 'payment_pending'].includes(table.status) && tableOrders[table.id]?.items.some(item => item.quantity > 0))
  const waiting = active.filter(table => table.status === 'payment_pending').length
  const ready = active.filter(table => {
    if (table.status === 'payment_pending') return false
    const order = tableOrders[table.id]
    return order.items.filter(item => item.quantity > 0).every(item => (order.deliveredQuantities?.[item.id] || 0) >= item.quantity)
  }).length
  const paymentTotals = payments(sales)
  const money = (value: number) => `${value.toLocaleString(t('ru-RU', 'uz-UZ', 'en-GB'))} ${t('сум', 'so‘m', 'sum')}`
  const orderUnit = t('заказов', 'ta', 'orders')
  const tableUnit = t('столов', 'ta', 'tables')
  const payLabels = { cash: t('Наличные', 'Naqd', 'Cash'), card: t('Карта', 'Karta', 'Card'), uzqr: 'UzQR' }
  const periods: [Period, string, string][] = [
    ['day', t('День', 'Kunlik', 'Daily'), t('Показатели за день', 'Kunlik ko‘rsatkichlar', 'Daily overview')],
    ['week', t('Неделя', 'Haftalik', 'Weekly'), t('Показатели за неделю', 'Haftalik ko‘rsatkichlar', 'Weekly overview')],
    ['month', t('Месяц', 'Oylik', 'Monthly'), t('Показатели за месяц', 'Oylik ko‘rsatkichlar', 'Monthly overview')],
    ['year', t('Год', 'Yillik', 'Yearly'), t('Показатели за год', 'Yillik ko‘rsatkichlar', 'Yearly overview')],
  ]
  const [customRange, setCustomRange] = useState(false)
  const metrics = [
    ['revenue', t('Выручка', 'Jami tushum', 'Total revenue'), money(revenue), `${sales.length} ${orderUnit}`],
    ['profit', t('Валовая прибыль', 'Yalpi foyda', 'Gross profit'), profit == null ? '—' : money(profit), profit == null
      ? t('Нет данных о себестоимости', 'Tannarx ma’lumoti yo‘q', 'Item costs unavailable')
      : t('По текущей себестоимости', 'Joriy tannarx bo‘yicha', 'Based on current item costs')],
    ['refund', t('Сумма возвратов', 'Qaytarilgan summa', 'Refunded amount'), money(Math.abs(sum(refunds))), `${refunds.length} ${orderUnit}`],
    ['orders', t('Заказы', 'Buyurtmalar', 'Orders'), String(inRange.length), t(`${sales.length} оплачено`, `${sales.length} ta yakunlangan`, `${sales.length} paid`)],
  ]
  const tableStats = [
    ['free', t('Свободные', 'Bo‘sh stollar', 'Free'), tables.filter(table => table.status === 'free').length],
    ['occupied', t('Занятые', 'Band stollar', 'Occupied'), tables.filter(table => table.status === 'occupied' || table.status === 'ordered').length],
    ['waiting', t('Ожидают оплаты', 'To‘lov kutilmoqda', 'Awaiting payment'), tables.filter(table => table.status === 'payment_pending').length],
    ['reserved', t('Забронированы', 'Bron qilingan', 'Reserved'), tables.filter(table => table.status === 'reserved').length],
  ]
  const statusRows = [
    ['preparing', t('Готовятся', 'Tayyorlanmoqda', 'Preparing'), active.length - ready - waiting],
    ['ready', t('Доставлены', 'Yetkazilgan', 'Delivered'), ready],
    ['waiting', t('Ожидают оплаты', 'To‘lov kutilmoqda', 'Awaiting payment'), waiting],
    ['completed', t('Завершены', 'Yakunlangan', 'Completed'), sales.length],
  ]
  const viewAll = t('Смотреть все', 'Barchasini ko‘rish', 'View all')

  return <div className="admin-page admin-dashboard-page">
    <AdminHeading title={customRange ? t('Показатели за период', 'Davr ko‘rsatkichlari', 'Period overview') : periods.find(option => option[0] === period)![2]} description={t('Сводка по работе ресторана', 'Restoran faoliyati bir sahifada', 'Restaurant activity at a glance')}>
      {periods.map(([value, label]) => <button className={`admin-button${!customRange && period === value ? ' admin-primary' : ''}`} key={value} aria-pressed={!customRange && period === value} onClick={() => { setPeriod(value); setRange(dateRange(value)); setCustomRange(false) }}>{label}</button>)}
      <AdminDateRange from={from} to={to} onChange={(minimum, maximum) => { setRange([minimum, maximum]); setCustomRange(true) }} />
      <select className="admin-select" aria-label={t('Филиал', 'Filial', 'Branch')} value={branchId} onChange={e => setBranchId(e.target.value)}><option value="">{t('Все филиалы', 'Barcha filiallar', 'All branches')}</option>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select>
    </AdminHeading>
    <div className="admin-kpi-grid">{metrics.map(([key, label, value, description]) => <section className={`admin-panel admin-kpi ${key}`} key={key}>
      <h3><DashboardIcon name={`dashboard-${key}.svg`} />{label}</h3><strong>{value}</strong><small>{description}</small>
    </section>)}</div>

    <div className="admin-dashboard-grid">
      <section className="admin-panel admin-dashboard-card">
        <div className="admin-card-heading"><h3><DashboardIcon name="dashboard-payment.svg" />{t('Оплата', 'To‘lovlar', 'Payments')}</h3><span className="admin-badge purple">{money(revenue)}</span></div>
        <div className="admin-payment-stack">{(Object.keys(payLabels) as (keyof typeof payLabels)[]).map(key => <div className={`admin-payment-row ${key}`} key={key}><AdminIcon name={`payment-${key}.png`} /><strong>{payLabels[key]}</strong><b>{money(paymentTotals[key])}</b></div>)}</div>
      </section>
      <section className="admin-panel admin-dashboard-card">
        <div className="admin-card-heading"><h3><DashboardIcon name="dashboard-tables.svg" />{t('Столы', 'Stollar holati', 'Table status')}</h3><span className="admin-badge purple">{tables.length} {tableUnit}</span></div>
        <div className="admin-dash-tables">{tableStats.map(([key, label, value]) => <div className={`admin-dash-table ${key}`} key={key}><span>{label}</span><div><AdminIcon name={`tables-${key}.png`} /><strong>{value}</strong></div></div>)}</div>
        {branchId && <small className="admin-muted">{t('Столы этой кассы', 'Ushbu kassa stollari', 'Tables on this register')}</small>}
      </section>
      <section className="admin-panel admin-dashboard-card">
        <div className="admin-card-heading"><h3><DashboardIcon name="dashboard-order-status.svg" />{t('Статусы заказов', 'Buyurtmalar holati', 'Order status')}</h3></div>
        <div className="admin-status-stack">{statusRows.map(([key, label, value]) => <div className={String(key)} key={key}><AdminIcon name={`status-${key === 'completed' ? 'ready' : key}.svg`} /><span>{label}</span><strong>{value}</strong></div>)}</div>
        {branchId && <small className="admin-muted">{t('Активные заказы этой кассы', 'Ushbu kassadagi faol buyurtmalar', 'Active orders on this register')}</small>}
      </section>
    </div>

    <div className="admin-dashboard-lists">
      <section className="admin-panel admin-dashboard-card">
        <div className="admin-card-heading"><h3><DashboardIcon name="dashboard-waiters.svg" />{t('Официанты', 'Ofitsiantlar', 'Waiters')} · {waiters.length}</h3><button className="admin-button admin-soft" onClick={() => onNavigate('admin_roles')}>{viewAll}<AdminGlyph name="right" /></button></div>
        {waiters.length ? <div className="admin-table-scroll"><table className="admin-table admin-waiter-table">
          <thead><tr><th>{t('Имя', 'Ism va familiya', 'Name')}</th><th>{t('Телефон', 'Telefon raqami', 'Phone')}</th><th>{t('Смена', 'Smena', 'Shift')}</th><th>{t('Заказы', 'Buyurtmalar', 'Orders')}</th></tr></thead>
          <tbody>{waiters.slice(0, 7).map(person => <tr key={person.id}><td><span className="admin-person"><i>{adminInitials(person.name)}</i><strong>{person.name}</strong></span></td><td>{person.phone || '—'}</td><td><span className={`admin-badge ${shifts[person.id]?.active ? 'paid' : 'refunded'}`}>{shifts[person.id]?.active ? t('На смене', 'Smenada', 'On shift') : t('Вне смены', 'Damda', 'Off shift')}</span></td>
            <td><span className="admin-badge purple">{sales.filter(entry => entry.waiterId === person.id || (!entry.waiterId && entry.waiterName === person.name)).length}</span></td></tr>)}</tbody>
        </table></div> : <div className="admin-empty">
          <span className="admin-waiters-empty-icon"><AdminIcon name="dashboard-waiters.svg" /></span>
          <strong>{t('Нет официантов', 'Ofitsiantlar yo‘q', 'No waiters')}</strong>
          <button className="admin-button admin-primary" onClick={() => onNavigate('admin_roles')}>{t('Добавить сотрудника', 'Xodim qo‘shish', 'Add employee')}</button>
        </div>}
      </section>
      <section className="admin-panel admin-dashboard-card">
        <div className="admin-card-heading"><h3><DashboardIcon name="dashboard-branch.svg" />{t('Филиалы', 'Filiallar', 'Branches')}</h3><button className="admin-button admin-soft" onClick={() => onNavigate('admin_branches')}>{viewAll}<AdminGlyph name="right" /></button></div>
        {branchesShown.length ? <div className="admin-branch-cards">{branchesShown.map((branch, index) => {
          const salesAtBranch = sales.filter(entry => receiptBranch(entry, branches)?.id === branch.id)
          const refundsAtBranch = refunds.filter(entry => receiptBranch(entry, branches)?.id === branch.id)
          const branchCosts = ingredientCost(salesAtBranch)
          const branchRevenue = sum(salesAtBranch)
          const branchVat = salesAtBranch.reduce((total, entry) => total + entryQqs(entry), 0)
          return <section key={branch.id}><h4><DashboardIcon name={branchIcons[index % branchIcons.length]} />{branch.name}</h4><dl>
            <div><dt>{t('Выручка', 'Tushum', 'Revenue')}</dt><dd>{money(branchRevenue)}</dd></div>
            <div><dt>{t('Заказы', 'Buyurtmalar', 'Orders')}</dt><dd>{salesAtBranch.length}</dd></div>
            <div><dt>{t('Валовая прибыль', 'Yalpi foyda', 'Gross profit')}</dt><dd>{branchCosts == null ? '—' : money(Math.round(branchRevenue - branchVat - branchCosts))}</dd></div>
            <div><dt>{t('Возвраты', 'Qaytarilgan', 'Refunds')}</dt><dd>{refundsAtBranch.length}</dd></div>
          </dl></section>
        })}</div> : <div className="admin-empty admin-branches-empty"><AdminIcon name="branches-empty.png" /><strong>{t('Нет филиалов', 'Filiallar yo‘q', 'No branches')}</strong><button className="admin-button admin-primary" onClick={() => onNavigate('admin_branches')}>{t('Добавить филиал', 'Filial qo‘shish', 'Add branch')}</button></div>}
      </section>
    </div>
  </div>
}
