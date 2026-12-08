import { useState, useCallback, useEffect, useRef } from 'react'
import PosToast from './PosToast'
import type { FiscalCheckoutReference, KitchenTicket, OrderItem } from '../data/types'
import { useT, tr, locale } from '../i18n'
import UzQrDialog from './UzQrDialog'
import { calculateOrderTotals } from '../utils/orderTotals'
import { hasRequiredMarking } from '../utils/orderWorkflow'
import type { Table } from '../data/types'
import PosCashierBill, { FiscalPaymentButtons } from './PosCashierBill'
import CheckReceipt, { type FiscalData } from './CheckReceipt'
import MarkingModal from './MarkingModal'

export interface CashierPaymentData {
  items: OrderItem[]
  tableName: string
  guestCount: number
  servicePercent: number
  discountType: 'percent' | 'amount'
  discountPercent: number
  discountAmount: number
  selectedMethod: 'cash' | 'card' | 'uzqr' | null
  splitAmounts?: { cash: number; card: number; uzqr: number }
  uzqr?: { payId?: string; invoiceId?: string }
}

interface CashierPaymentProps {
  embed?: boolean
  onItemsChange?: (items: OrderItem[]) => void
  table?: Table | null
  staffName?: string
  staffId?: number
  userRole?: string
  waiterName?: string
  selfOrder?: boolean
  directPayment?: boolean
  kitchenTickets?: KitchenTicket[]
  fiscalCheckout?: FiscalCheckoutReference
  onSaveFiscalCheckout?: (reference: FiscalCheckoutReference) => Promise<void>
  shiftNumber?: string
  totalSum: number
  tableName: string
  guestCount: number
  onBack: () => void
  items: OrderItem[]
  onComplete: (data: CashierPaymentData, receipt: FiscalData) => void
  onLockChange?: (locked: boolean) => void
  servicePercent: number
  discountType: 'percent' | 'amount'
  discountPercent: number
  discountAmount: number
  selectedMethod: 'cash' | 'card' | 'uzqr' | null
  onDiscountTypeChange: (v: 'percent' | 'amount') => void
  onDiscountPercentChange: (v: number) => void
  onDiscountAmountChange: (v: number) => void
  onSelectedMethodChange: (v: 'cash' | 'card' | 'uzqr' | null) => void
  splitAmounts: { cash: number; card: number; uzqr: number } | null
  onSplitAmountsChange: (v: { cash: number; card: number; uzqr: number } | null) => void
  uzqrMeta: { payId?: string; invoiceId?: string } | null
  onUzqrMetaChange: (v: { payId?: string; invoiceId?: string } | null) => void
}

type ActiveModal = 'discount' | 'promo' | 'split' | null

export default function CashierPayment({
  totalSum, tableName, guestCount, onBack, items, onComplete, onLockChange, embed, onItemsChange, table, staffName = '', staffId = 1, userRole = 'cashier', waiterName, shiftNumber = '001',
  selfOrder, directPayment, kitchenTickets, fiscalCheckout, onSaveFiscalCheckout,
  servicePercent, discountType, discountPercent, discountAmount, selectedMethod,
  onDiscountTypeChange, onDiscountPercentChange, onDiscountAmountChange, onSelectedMethodChange,
  splitAmounts, onSplitAmountsChange, uzqrMeta, onUzqrMetaChange,
}: CashierPaymentProps) {
  const [activeModal, setActiveModal] = useState<ActiveModal>(null)
  const [tempDiscountType, setTempDiscountType] = useState<'percent' | 'amount'>('percent')
  const [tempDiscountPercent, setTempDiscountPercent] = useState(0)
  const [tempDiscountAmount, setTempDiscountAmount] = useState(0)
  const [tempPromoCode, setTempPromoCode] = useState('')
  const [promoError, setPromoError] = useState(false)
  const [tempSplitCash, setTempSplitCash] = useState(0)
  const [tempSplitCard, setTempSplitCard] = useState(0)
  const [tempSplitUzqr, setTempSplitUzqr] = useState(0)
  const [splitError, setSplitError] = useState('')
  const [toast, setToast] = useState<string | null>(null)
  const [uzqrOpen, setUzQrOpen] = useState(false)
  const paymentSnapshot = useRef<CashierPaymentData | null>(null)

  const t = useT()

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(null), 2000)
  }, [])

  const [markingId, setMarkingId] = useState<number | null>(null)
  const markingItem = items.find(item => item.id === markingId)
  const previousTotal = useRef<number | null>(null)
  const discountValue = discountType === 'percent'
    ? Math.round(totalSum * discountPercent / 100)
    : discountAmount
  const totals = calculateOrderTotals(items, servicePercent, discountValue)
  const serviceAmount = totals.service
  const qqsAmount = totals.vat
  const итого = totals.total

  useEffect(() => {
    if (previousTotal.current !== null && previousTotal.current !== итого) {
      onUzqrMetaChange(null)
      if (selectedMethod === 'uzqr') onSelectedMethodChange(null)
      if (splitAmounts) onSplitAmountsChange(null)
    }
    previousTotal.current = итого
  }, [итого])

  function validatePayment() {
    const unmarked = items.find(item => !hasRequiredMarking(item))
    if (unmarked) { setMarkingId(unmarked.id); return false }
    if (!items.length || (!selectedMethod && !splitAmounts)) return false
    if (!splitAmounts || splitAmounts.cash + splitAmounts.card + splitAmounts.uzqr === итого) return true
    showToast(t('Сумма смешанной оплаты не совпадает с итогом', 'Aralash to‘lov summasi jamiga teng emas', 'Split payment must match the total'))
    return false
  }

  const now = new Date()
  const dateStr = now.toLocaleDateString(locale())
  const timeStr = now.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })

  function openModal(type: ActiveModal) {
    setTempDiscountType(discountType)
    setTempDiscountPercent(discountPercent)
    setTempDiscountAmount(discountAmount)
    setTempPromoCode('')
    setPromoError(false)
    if (type === 'split') {
      setTempSplitCash(splitAmounts?.cash ?? 0)
      setTempSplitCard(splitAmounts?.card ?? 0)
      setTempSplitUzqr(splitAmounts?.uzqr ?? 0)
      setSplitError('')
    }
    setActiveModal(type)
  }

  function applyDiscount() {
    onDiscountTypeChange(tempDiscountType)
    onDiscountPercentChange(Math.min(100, Math.max(0, tempDiscountPercent)))
    onDiscountAmountChange(Math.min(totalSum, Math.max(0, tempDiscountAmount)))
    // UzQR invoice is issued for an exact total — re-scan after any change.
    onUzqrMetaChange(null)
    if (selectedMethod === 'uzqr') onSelectedMethodChange(null)
    setActiveModal(null)
  }

  function applyPromo() {
    if (tempPromoCode.toUpperCase() === 'POS') {
      onDiscountTypeChange('percent')
      onDiscountPercentChange(10)
      onDiscountAmountChange(0)
      onUzqrMetaChange(null)
      if (selectedMethod === 'uzqr') onSelectedMethodChange(null)
      setActiveModal(null)
      setPromoError(false)
      showToast(tr('Промокод успешно добавлен', 'Promokod muvaffaqiyatli qo\'shildi', 'Promo code successfully added'))
    } else {
      setPromoError(true)
    }
  }

  function applySplit() {
    if ([tempSplitCash, tempSplitCard, tempSplitUzqr].some(value => !Number.isFinite(value) || value < 0)) {
      setSplitError(tr('Введите неотрицательные суммы', 'Manfiy bo‘lmagan summalarni kiriting', 'Enter non-negative amounts'))
      return
    }
    const total = tempSplitCash + tempSplitCard + tempSplitUzqr
    if (total !== итого) {
      setSplitError(tr(`Общая сумма разделения (${total.toLocaleString()} сум) не равна итого (${итого.toLocaleString()} сум)`, `Bo'lish summasi (${total.toLocaleString()} so'm) jami (${итого.toLocaleString()} so'm)ga teng emas`))
      return
    }
    onSplitAmountsChange({ cash: tempSplitCash, card: tempSplitCard, uzqr: tempSplitUzqr })
    onSelectedMethodChange(null)
    onUzqrMetaChange(null)
    setActiveModal(null)
  }

  function clearSplit() {
    onSplitAmountsChange(null)
  }

  function pickMethod(method: 'cash' | 'card') {
    onUzqrMetaChange(null)
    onSelectedMethodChange(method)
  }

  const currentPayment: CashierPaymentData = { items, tableName, guestCount, servicePercent, discountType, discountPercent, discountAmount,
    selectedMethod, splitAmounts: splitAmounts || undefined, uzqr: uzqrMeta || undefined }
  const payment = paymentSnapshot.current ?? currentPayment
  return <CheckReceipt {...payment} staffName={staffName} staffId={staffId} userRole={userRole} shiftNumber={shiftNumber}
    fiscalCheckout={fiscalCheckout} onSaveFiscalCheckout={onSaveFiscalCheckout}
    validate={validatePayment}
    onLockChange={locked => {
      paymentSnapshot.current = locked ? currentPayment : null
      onLockChange?.(locked)
    }}
    onComplete={receipt => onComplete(paymentSnapshot.current ?? payment, receipt)}>
    {checkout => (
    <div className={embed ? 'pos-cashier-panel' : 'screen'}>
      {embed ? <PosCashierBill items={items} table={table || null} tableName={tableName} waiterName={waiterName}
        selfOrder={selfOrder} directPayment={directPayment} kitchenTickets={kitchenTickets}
        servicePercent={servicePercent} totals={totals} onBack={onBack} onItemsChange={onItemsChange}
        selectedMethod={selectedMethod} split={!!splitAmounts} checkout={checkout}
        onMethod={method => { clearSplit(); if (method === 'uzqr') setUzQrOpen(true); else pickMethod(method) }}
        onSplit={() => openModal('split')} onDiscount={() => openModal('discount')} onPromo={() => openModal('promo')} onMarking={setMarkingId} /> : <>
      <div className="screen-header">
        <h1 className="screen-title">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="2" y="4" width="20" height="16" rx="2" />
            <path d="M12 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />
            <path d="M2 12h20" />
            <path d="M12 18h0" />
          </svg>
          {t('Прием оплаты', 'To\'lovni qabul qilish', 'Accept payment')}
        </h1>
        <div className="menu-header-btns">
          <button className="menu-header-btn back" disabled={checkout.busy || checkout.issued} onClick={onBack}>{t('Назад', 'Orqaga', 'Back')}</button>
          <FiscalPaymentButtons checkout={checkout} ready={items.length > 0 && (!!selectedMethod || !!splitAmounts)} />
        </div>
      </div>

      <div className="order-info-bar">
        <div className="order-info-item">
          <span className="order-info-label">{t('Стол:', 'Stol:', 'Table:')}</span>
          <span className="order-info-value">{tableName}</span>
        </div>
        <div className="order-info-item">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
          </svg>
          <span>{guestCount} {t('чел.', 'kishi', 'persons')}</span>
        </div>
        <div className="order-info-item">
          <span>{dateStr}</span>
          <span className="order-info-time">{timeStr}</span>
        </div>
      </div>

      <div className="cashier-payment-layout" inert={checkout.busy || checkout.issued}>
        <div className="cashier-payment-left">
          <div className="payment-summary-box">
            <div className="payment-summary-inner">
              <h3 className="payment-summary-title">{t('Сумма платежа', 'To\'lov summasi', 'Payment amount')}</h3>
              <div className="payment-summary-rows">
                <div className="payment-summary-row">
                  <span className="ps-label">{t('Общая сумма', 'Umumiy summa', 'Total amount')}</span>
                  <span className="ps-value">{totalSum.toLocaleString()} {t('сум', 'so\'m', 'sum')}</span>
                </div>
                <div className="payment-summary-row">
                  <span className="ps-label">{t(`Сервис (${servicePercent}%)`, `Xizmat (${servicePercent}%)`, `Service (${servicePercent}%)`)}</span>
                  <span className="ps-value">{serviceAmount.toLocaleString()} {t('сум', 'so\'m', 'sum')}</span>
                </div>
                <div className="payment-summary-row">
                  <span className="ps-label">{t('Скидка', 'Chegirma', 'Discount')}</span>
                  <span className={`ps-value${discountValue > 0 ? ' ps-negative' : ''}`}>{discountValue > 0 ? `−${discountValue.toLocaleString()}` : '0'} {t('сум', 'so\'m', 'sum')}</span>
                </div>
                <div className="payment-summary-row">
                  <span className="ps-label">QQS</span>
                  <span className="ps-value">{qqsAmount.toLocaleString()} {t('сум', 'so\'m', 'sum')}</span>
                </div>
              </div>
              <div className="payment-summary-divider" />
              <div className="payment-summary-total">
                <span className="pst-label">{t('Итого', 'Jami', 'Total')}</span>
                <span className="pst-value">{итого.toLocaleString()} {t('сум', 'so\'m', 'sum')}</span>
              </div>
            </div>
          </div>

          <div className="payment-action-btns">
            <button className="payment-action-btn" onClick={() => openModal('discount')}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" /><circle cx="8" cy="8" r="1.5" fill="currentColor" /><circle cx="16" cy="16" r="1.5" fill="currentColor" />
              </svg>
              {t('Скидка', 'Chegirma', 'Discount')}
            </button>
            <button className="payment-action-btn" onClick={() => openModal('promo')}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 12 20 22 4 22 4 12" /><rect x="2" y="7" width="20" height="5" /><line x1="12" y1="22" x2="12" y2="7" /><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z" /><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" />
              </svg>
              {t('Промокод', 'Promokod', 'Promo code')}
            </button>
          </div>
          <button className={`payment-action-btn split-btn${splitAmounts ? ' active' : ''}`} onClick={() => splitAmounts ? clearSplit() : openModal('split')}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="2" x2="12" y2="22" /><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
            </svg>
            {t('Разделение счета', 'Hisobni bo\'lish', 'Split bill')}
          </button>
        </div>

        <div className="cashier-payment-right">
          <h3 className="payment-methods-title">{splitAmounts ? t('Разделение счета', 'Hisobni bo\'lish', 'Split bill') : t('Выбор оплаты', 'To\'lov usuli', 'Select payment')}</h3>
          <div className="payment-methods">
            {splitAmounts ? (
              <>
                <div className="payment-method-box selected">
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="3" />
                  </svg>
                  <span className="pm-label">{t('Наличной', 'Naqd', 'Cash')}</span>
                  <span className="pm-amount">{splitAmounts.cash.toLocaleString()} {t('сум', 'so\'m', 'sum')}</span>
                </div>
                <div className="payment-method-box selected">
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="1" y="4" width="22" height="16" rx="2" /><line x1="1" y1="10" x2="23" y2="10" />
                  </svg>
                  <span className="pm-label">{t('Карта', 'Karta', 'Card')}</span>
                  <span className="pm-amount">{splitAmounts.card.toLocaleString()} {t('сум', 'so\'m', 'sum')}</span>
                </div>
                <div className="payment-method-box selected">
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="5" y="2" width="14" height="20" rx="2" /><line x1="12" y1="18" x2="12.01" y2="18" />
                  </svg>
                  <span className="pm-label">UzQR</span>
                  <span className="pm-amount">{splitAmounts.uzqr.toLocaleString()} {t('сум', 'so\'m', 'sum')}</span>
                </div>
              </>
            ) : (
              <>
                <div className={`payment-method-box${selectedMethod === 'cash' ? ' selected' : ''}`} onClick={() => pickMethod('cash')}>
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="3" />
                  </svg>
                  <span className="pm-label">{t('Наличной', 'Naqd', 'Cash')}</span>
                </div>
                <div className={`payment-method-box${selectedMethod === 'card' ? ' selected' : ''}`} onClick={() => pickMethod('card')}>
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="1" y="4" width="22" height="16" rx="2" /><line x1="1" y1="10" x2="23" y2="10" />
                  </svg>
                  <span className="pm-label">{t('Карта', 'Karta', 'Card')}</span>
                </div>
                <div className={`payment-method-box${selectedMethod === 'uzqr' ? ' selected' : ''}`} onClick={() => setUzQrOpen(true)}>
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="5" y="2" width="14" height="20" rx="2" /><line x1="12" y1="18" x2="12.01" y2="18" />
                  </svg>
                  <span className="pm-label">UzQR</span>
                  {uzqrMeta?.payId && <span className="pm-amount">✓</span>}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      </>}
      {markingItem && <MarkingModal key={`${markingItem.id}:${markingItem.markCodes?.length || 0}`} itemName={markingItem.menuItem.name}
        existingCodes={items.flatMap(item => item.markCodes || [])} allowDuplicates={!!markingItem.menuItem.draft} onCancel={() => setMarkingId(null)} onConfirm={code => {
          const updated = { ...markingItem, markCodes: [...(markingItem.markCodes || []), code] }
          onItemsChange?.(items.map(item => item.id === updated.id ? updated : item))
          if (hasRequiredMarking(updated)) setMarkingId(null)
        }} />}
      {activeModal === 'discount' && (
        <div className="modal-overlay" onClick={() => setActiveModal(null)}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <h3 className="modal-title">{t('Скидка', 'Chegirma', 'Discount')}</h3>
            <div className="discount-toggle">
              <button className={`dt-btn${tempDiscountType === 'percent' ? ' active' : ''}`} onClick={() => setTempDiscountType('percent')}>{t('Процент', 'Foiz', 'Percent')}</button>
              <button className={`dt-btn${tempDiscountType === 'amount' ? ' active' : ''}`} onClick={() => setTempDiscountType('amount')}>{t('Сумма', 'Summa', 'Amount')}</button>
            </div>
            {tempDiscountType === 'percent' ? (
              <input type="number" className="modal-input" placeholder={t('Процент...', 'Foiz...', 'Percent...')} value={tempDiscountPercent || ''} onChange={e => setTempDiscountPercent(Number(e.target.value) || 0)} />
            ) : (
              <input type="number" className="modal-input" placeholder={t('Сумма...', 'Summa...', 'Amount...')} value={tempDiscountAmount || ''} onChange={e => setTempDiscountAmount(Number(e.target.value) || 0)} />
            )}
            <div className="modal-actions">
              <button className="modal-btn cancel" onClick={() => setActiveModal(null)}>{t('Назад', 'Orqaga', 'Back')}</button>
              <button className="modal-btn save" onClick={applyDiscount}>{t('Применить', 'Qo\'llash', 'Apply')}</button>
            </div>
          </div>
        </div>
      )}

      {activeModal === 'promo' && (
        <div className="modal-overlay" onClick={() => setActiveModal(null)}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <h3 className="modal-title">{t('Промокод', 'Promokod', 'Promo code')}</h3>
            <input type="text" className="modal-input" placeholder={t('Введите промокод...', 'Promokodni kiriting...', 'Enter promo code...')} value={tempPromoCode} onChange={e => setTempPromoCode(e.target.value)} />
            {promoError && <div className="promo-error">{t('Такого промокода нету', 'Bunday promokod mavjud emas', 'Promo code not found')}</div>}
            <div className="modal-actions">
              <button className="modal-btn cancel" onClick={() => setActiveModal(null)}>{t('Назад', 'Orqaga', 'Back')}</button>
              <button className="modal-btn save" onClick={applyPromo}>{t('Применить', 'Qo\'llash', 'Apply')}</button>
            </div>
          </div>
        </div>
      )}

      {activeModal === 'split' && (
        <div className="modal-overlay" onClick={() => setActiveModal(null)}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <h3 className="modal-title">{t('Разделение счета', 'Hisobni bo\'lish', 'Split bill')}</h3>
            <div className="split-input-group">
              <label className="split-label">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="3" />
                </svg>
                {t('Наличные', 'Naqd', 'Cash')}
              </label>
              <input type="number" className="modal-input" placeholder="0" value={tempSplitCash || ''} onChange={e => { setTempSplitCash(Number(e.target.value) || 0); setSplitError('') }} />
            </div>
            <div className="split-input-group">
              <label className="split-label">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="1" y="4" width="22" height="16" rx="2" /><line x1="1" y1="10" x2="23" y2="10" />
                </svg>
                {t('Карта', 'Karta', 'Card')}
              </label>
              <input type="number" className="modal-input" placeholder="0" value={tempSplitCard || ''} onChange={e => { setTempSplitCard(Number(e.target.value) || 0); setSplitError('') }} />
            </div>
            <div className="split-input-group">
              <label className="split-label">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="5" y="2" width="14" height="20" rx="2" /><line x1="12" y1="18" x2="12.01" y2="18" />
                </svg>
                UzQR
              </label>
              <input type="number" className="modal-input" placeholder="0" value={tempSplitUzqr || ''} onChange={e => { setTempSplitUzqr(Number(e.target.value) || 0); setSplitError('') }} />
            </div>
            <div className="split-total-info">
              {t('Итого:', 'Jami:', 'Total:')} {(tempSplitCash + tempSplitCard + tempSplitUzqr).toLocaleString()} / {итого.toLocaleString()} {t('сум', 'so\'m', 'sum')}
            </div>
            {splitError && <div className="promo-error">{splitError}</div>}
            <div className="modal-actions">
              <button className="modal-btn cancel" onClick={() => setActiveModal(null)}>{t('Назад', 'Orqaga', 'Back')}</button>
              <button className="modal-btn save" onClick={applySplit}>{t('Применить', 'Qo\'llash', 'Apply')}</button>
            </div>
          </div>
        </div>
      )}

      {toast && <PosToast message={toast} tone="success" />}

      {uzqrOpen && (
        <UzQrDialog
          amount={итого}
          onSuccess={(meta) => {
            onUzqrMetaChange(meta)
            onSelectedMethodChange('uzqr')
            setUzQrOpen(false)
          }}
          onCancel={() => setUzQrOpen(false)}
        />
      )}
    </div>
    )}
  </CheckReceipt>
}
