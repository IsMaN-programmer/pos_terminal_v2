import { useState } from 'react'
import type { OrderItem } from '../data/types'
import { useT } from '../i18n'
import type { StockGood } from '../services/menuInventory'
import DraftPourModal from './DraftPourModal'
import MarkingModal from './MarkingModal'
import PosIcon from './PosIcon'

interface Props {
  item: OrderItem
  stock?: StockGood
  minimum?: number
  deferMarking?: boolean
  onChange: (item: OrderItem) => void
  onRemove?: () => void
}

const roundLiters = (liters: number) => Math.round(liters * 1000) / 1000

export default function OrderItemQuantity({ item, stock, minimum = 0, deferMarking, onChange, onRemove }: Props) {
  const t = useT()
  const [dialog, setDialog] = useState<'pour' | 'marking' | null>(null)
  const { menuItem, quantity, unitPrice } = item
  const draft = !!menuItem.draft
  const step = draft ? 0.1 : 1
  const stockQuantity = stock?.unlimited ? undefined : stock?.quantity
  const remainingLiters = stockQuantity == null ? undefined : Math.max(0, roundLiters(stockQuantity - quantity))
  const unitQuantity = stock?.unit?.match(/=\s*([\d.]+)/)?.[1]
  const factor = Number.parseFloat(unitQuantity || '') || 1
  const canIncrease = draft ? remainingLiters !== 0 : stockQuantity == null || (quantity + 1) * factor <= stockQuantity

  function changeQuantity(next: number, markCodes = item.markCodes) {
    onChange({ ...item, quantity: next, markCodes,
      total: draft ? Math.round(unitPrice * next / (menuItem.draftLiters || 1)) : unitPrice * next })
  }

  function decrease() {
    if (onRemove && quantity <= step) {
      onRemove()
      return
    }
    const next = Math.max(minimum || step, draft ? roundLiters(quantity - step) : quantity - step)
    changeQuantity(next, onRemove && !draft ? item.markCodes?.slice(0, Math.ceil(next)) : item.markCodes)
  }

  function increase() {
    if (draft) setDialog('pour')
    else if (menuItem.mxikMarking && !deferMarking) setDialog('marking')
    else changeQuantity(quantity + 1)
  }

  return <>
    <div className="qty-controls">
      <button type="button" className="qty-btn" disabled={!onRemove && quantity <= (minimum || step)} onClick={decrease}
        aria-label={t(`Уменьшить количество: ${menuItem.name}`, `Soni kamaytirish: ${menuItem.name}`, `Decrease quantity: ${menuItem.name}`)}><PosIcon name="minus" /></button>
      <span className="qty-value">{quantity}</span>
      <button type="button" className="qty-btn" disabled={!canIncrease} style={!canIncrease ? { opacity: 0.4, cursor: 'default' } : undefined}
        onClick={increase} aria-label={t(`Увеличить количество: ${menuItem.name}`, `Soni ko‘paytirish: ${menuItem.name}`, `Increase quantity: ${menuItem.name}`)}><PosIcon name="plus" /></button>
    </div>
    {dialog === 'marking' && <MarkingModal itemName={menuItem.name} existingCodes={item.markCodes || []} onCancel={() => setDialog(null)}
      onConfirm={code => {
        const next = stockQuantity == null ? quantity + 1 : Math.min(quantity + 1, Math.floor(stockQuantity / factor))
        changeQuantity(next, [...(item.markCodes || []), code])
        setDialog(null)
      }} />}
    {dialog === 'pour' && <DraftPourModal itemName={menuItem.name} containerLiters={menuItem.draftLiters || 1} bottlePrice={menuItem.price}
      availableLiters={remainingLiters} onCancel={() => setDialog(null)} onConfirm={liters => {
        changeQuantity(roundLiters(quantity + liters))
        setDialog(null)
      }} />}
  </>
}
