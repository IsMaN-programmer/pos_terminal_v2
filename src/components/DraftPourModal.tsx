import { useEffect, useRef, useState } from 'react'
import { useT } from '../i18n'

interface DraftPourModalProps {
  itemName: string
  containerLiters: number
  bottlePrice: number
  availableLiters?: number
  onConfirm: (liters: number) => void
  onCancel: () => void
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000
}

export default function DraftPourModal({ itemName, containerLiters, bottlePrice, availableLiters, onConfirm, onCancel }: DraftPourModalProps) {
  const t = useT()
  const maxLiters = Math.max(0, Math.min(availableLiters ?? containerLiters, containerLiters))
  const canPour = maxLiters >= 0.001
  const [volume, setVolume] = useState(() => String(round3(maxLiters / 2) || ''))
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => { inputRef.current?.focus() }, [])

  const quickButtons = Array.from(new Set([0.1, 0.3, 0.5, round3(maxLiters)])).filter(v => v > 0 && v <= maxLiters).sort((a, b) => a - b)

  const liters = Number(volume.replace(',', '.'))
  const quantity = round3(liters)
  const sum = Number.isFinite(quantity) && quantity > 0 ? Math.round(bottlePrice * quantity / (containerLiters || 1)) : 0

  function handleChange(raw: string) {
    setError('')
    setVolume(raw)
  }

  function handleConfirm() {
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setError(t('Введите количество литров', 'Litrlarni kiriting', 'Enter number of liters'))
      return
    }
    if (liters > maxLiters || quantity > maxLiters) {
      setError(t('Выберите объём в пределах доступного остатка и объёма ёмкости', 'Qoldiq va idish hajmidan oshmaydigan miqdorni tanlang', 'Choose a volume within the available stock and container size'))
      return
    }
    onConfirm(quantity)
  }

  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal-content draft-modal" onClick={e => e.stopPropagation()}>
        <h3 className="modal-title">{t('Налить', 'Quyish', 'Pour')}</h3>
        <div className="marking-modal-name">{itemName}</div>
        <div className="draft-modal-remaining">
          {availableLiters != null && `${t('Доступно', 'Mavjud', 'Available')} ${availableLiters.toLocaleString('ru-RU')} ${t('л', 'l', 'L')}`}
          {(availableLiters == null || availableLiters > maxLiters) && <>
            {availableLiters != null && ' · '}
            {t('За один налив до', 'Bir quyishda ko‘pi bilan', 'Per pour up to')} {maxLiters.toLocaleString('ru-RU')} {t('л', 'l', 'L')}
          </>}
        </div>
        <div className="draft-modal-quick">
          {quickButtons.map(v => (
            <button
              key={v}
              className={`draft-quick-btn${quantity === v ? ' active' : ''}`}
              onClick={() => handleChange(String(v))}
            >
              {v}
            </button>
          ))}
        </div>
        <input
          ref={inputRef}
          className="modal-input marking-modal-input"
          type="text"
          inputMode="decimal"
          disabled={!canPour}
          placeholder={t('Литр (напр. 0.3)', 'Litr (masalan 0.3)', 'Liters (e.g. 0.3)')}
          value={volume}
          onChange={e => handleChange(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') handleConfirm() }}
        />
        {!canPour ? <div className="marking-modal-error">{t('Нет доступного остатка', 'Qoldiq yo‘q', 'No stock available')}</div>
          : error && <div className="marking-modal-error">{error}</div>}
        <div className="draft-modal-sum">
          {t('Сумма:', 'Summa:', 'Amount:')} {sum.toLocaleString('ru-RU')} {t('сум', 'so\'m', 'sum')}
        </div>
        <div className="modal-actions">
          <button className="modal-btn cancel" onClick={onCancel}>{t('Отмена', 'Bekor qilish', 'Cancel')}</button>
          <button className="modal-btn save" disabled={!canPour} onClick={handleConfirm}>{t('Налить', 'Quyish', 'Pour')}</button>
        </div>
      </div>
    </div>
  )
}
