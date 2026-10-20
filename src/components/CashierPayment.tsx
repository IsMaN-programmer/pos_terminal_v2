import { useState, useCallback } from 'react'
import type { OrderItem } from '../data/types'
import { useT, tr, locale } from '../i18n'
import UzQrDialog from './UzQrDialog'
import { receiptVat } from '../utils/vat'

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
  totalSum: number
  tableName: string
  guestCount: number
  onBack: () => void
  items: OrderItem[]
  onContinue: (data: CashierPaymentData) => void
  servicePercent: number
  discountType: 'percent' | 'amount'
  discountPercent: number
  discountAmount: number
  selectedMethod: 'cash' | 'card' | 'uzqr' | null
  onServicePercentChange: (v: number) => void
  onDiscountTypeChange: (v: 'percent' | 'amount') => void
  onDiscountPercentChange: (v: number) => void
  onDiscountAmountChange: (v: number) => void
  onSelectedMethodChange: (v: 'cash' | 'card' | 'uzqr' | null) => void
  splitAmounts: { cash: number; card: number; uzqr: number } | null
  onSplitAmountsChange: (v: { cash: number; card: number; uzqr: number } | null) => void
  uzqrMeta: { payId?: string; invoiceId?: string } | null
  onUzqrMetaChange: (v: { payId?: string; invoiceId?: string } | null) => void
}

type ActiveModal = 'discount' | 'promo' | 'service' | 'split' | null

export default function CashierPayment({
  totalSum, tableName, guestCount, onBack, items, onContinue,
  servicePercent, discountType, discountPercent, discountAmount, selectedMethod,
  onServicePercentChange, onDiscountTypeChange, onDiscountPercentChange, onDiscountAmountChange, onSelectedMethodChange,
  splitAmounts, onSplitAmountsChange, uzqrMeta, onUzqrMetaChange,
}: CashierPaymentProps) {
  const [activeModal, setActiveModal] = useState<ActiveModal>(null)
  const [tempDiscountType, setTempDiscountType] = useState<'percent' | 'amount'>('percent')
  const [tempDiscountPercent, setTempDiscountPercent] = useState(0)
  const [tempDiscountAmount, setTempDiscountAmount] = useState(0)
  const [tempPromoCode, setTempPromoCode] = useState('')
  const [tempServicePercent, setTempServicePercent] = useState(0)
  const [promoError, setPromoError] = useState(false)
  const [tempSplitCash, setTempSplitCash] = useState(0)
  const [tempSplitCard, setTempSplitCard] = useState(0)
  const [tempSplitUzqr, setTempSplitUzqr] = useState(0)
  const [splitError, setSplitError] = useState('')
  const [toast, setToast] = useState<string | null>(null)
  const [uzqrOpen, setUzQrOpen] = useState(false)

  const t = useT()

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(null), 2000)
  }, [])

  const serviceAmount = Math.round(totalSum * servicePercent / 100)
  const discountValue = discountType === 'percent'
    ? Math.round(totalSum * discountPercent / 100)
    : discountAmount
  const qqsBase = totalSum + serviceAmount - discountValue
  const qqsAmount = Math.round(receiptVat(items, serviceAmount, discountValue))
  const итого = qqsBase

  const now = new Date()
  const dateStr = now.toLocaleDateString(locale())
  const timeStr = now.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })

  function openModal(type: ActiveModal) {
    setTempDiscountType(discountType)
    setTempDiscountPercent(discountPercent)
    setTempDiscountAmount(discountAmount)
    setTempPromoCode('')
    setTempServicePercent(servicePercent)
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
    onDiscountPercentChange(tempDiscountPercent)
    onDiscountAmountChange(tempDiscountAmount)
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

  function applyService() {
    onServicePercentChange(tempServicePercent)
    onUzqrMetaChange(null)
    if (selectedMethod === 'uzqr') onSelectedMethodChange(null)
    setActiveModal(null)
  }

  function applySplit() {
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

  return (
    <div className="screen">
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
          <button className="menu-header-btn back" onClick={onBack}>{t('Назад', 'Orqaga', 'Back')}</button>
          <button className={`menu-header-btn continue${!selectedMethod && !splitAmounts ? ' disabled' : ''}`} disabled={!selectedMethod && !splitAmounts} onClick={() => onContinue({
            items, tableName, guestCount, servicePercent,
            discountType, discountPercent, discountAmount, selectedMethod,
            splitAmounts: splitAmounts || undefined,
            uzqr: uzqrMeta || undefined,
          })}>{t('Продолжить', 'Davom etish', 'Continue')}</button>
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

      <div className="cashier-payment-layout">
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
            <button className="payment-action-btn" onClick={() => openModal('service')}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              </svg>
              {t('Сервис', 'Xizmat', 'Service charge')}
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

      {activeModal === 'service' && (
        <div className="modal-overlay" onClick={() => setActiveModal(null)}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <h3 className="modal-title">{t('Сервис', 'Xizmat', 'Service charge')}</h3>
            <input type="number" className="modal-input" placeholder={t('Процент...', 'Foiz...', 'Percent...')} value={tempServicePercent || ''} onChange={e => setTempServicePercent(Number(e.target.value) || 0)} />
            <div className="modal-actions">
              <button className="modal-btn cancel" onClick={() => setActiveModal(null)}>{t('Назад', 'Orqaga', 'Back')}</button>
              <button className="modal-btn save" onClick={applyService}>{t('Применить', 'Qo\'llash', 'Apply')}</button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="toast-overlay">
          <div className="toast-msg">{toast}</div>
        </div>
      )}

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
  )
}
