import type { MenuItem, OrderItem } from '../data/types'
import { dataStore } from '../services/dataStore'

export interface VatItem {
  total: number
  vatPercent?: number
  vatSum?: number
  goodsId?: number
  mxik?: string
  menuItem?: MenuItem
}

/** VAT is included in the price. The result uses the input's currency unit. */
export function includedVat(amount: number, percent: number): number {
  if (amount <= 0 || percent <= 0) return 0
  return Math.round(amount * percent / (100 + percent))
}

export function vatPercent(item: VatItem): number {
  const saved = item.vatPercent ?? item.menuItem?.vatPercent
  if (saved != null) return Number(saved)
  // Orders/menu entries saved before VAT was carried into the menu still
  // resolve their rate from stock. Never replace a valid zero with a default.
  try {
    const goods: Array<{ id: number; mxik: string; qqs?: number }> = JSON.parse(dataStore.getItem('pos_v2_stock_goods') || '[]')
    const goodsId = item.goodsId ?? item.menuItem?.goodsId
    const mxik = item.mxik ?? item.menuItem?.mxik
    const good = goods.find(g => goodsId != null && g.id === goodsId)
      ?? goods.find(g => !!mxik && g.mxik === mxik)
    if (good?.qqs != null) return Number(good.qqs)
  } catch {}
  return 12 // Compatibility with old menu entries without a stock record.
}

/** Allocate service and discount in tiyin, retaining every rounding remainder. */
export function receiptVatItems(items: VatItem[], service = 0, discount = 0) {
  const total = items.reduce((sum, item) => sum + item.total, 0)
  const serviceTiyin = Math.round(service * 100)
  const discountTiyin = Math.round(discount * 100)
  let remainingService = serviceTiyin
  let remainingDiscount = discountTiyin
  return items.map((item, index) => {
    const share = total > 0 ? item.total / total : 1 / items.length
    const last = index === items.length - 1
    const itemService = last ? remainingService : Math.round(serviceTiyin * share)
    const itemDiscount = last ? remainingDiscount : Math.round(discountTiyin * share)
    remainingService -= itemService
    remainingDiscount -= itemDiscount
    const grossTiyin = Math.round(item.total * 100) + itemService
    const rate = vatPercent(item)
    const vatTiyin = includedVat(Math.max(0, grossTiyin - itemDiscount), rate)
    return { vatPercent: rate, vatSum: vatTiyin / 100, grossTiyin, discountTiyin: itemDiscount, vatTiyin }
  })
}

export function receiptVat(items: VatItem[], service = 0, discount = 0): number {
  return receiptVatItems(items, service, discount).reduce((sum, item) => sum + item.vatTiyin, 0) / 100
}

export function itemVat(item: VatItem): number {
  return item.vatSum ?? includedVat(Math.round(item.total * 100), vatPercent(item)) / 100
}

export function vatLabel(item: VatItem): string {
  // A Cabinet history response may contain the recorded VAT amount but omit
  // its rate. Do not infer a historical rate from today's stock settings.
  if (item.vatSum != null && item.vatPercent == null && !item.menuItem) return 'QQS'
  return `QQS ${vatPercent(item)}%`
}

export function snapshotOrderItems(items: OrderItem[], service = 0, discount = 0) {
  const taxes = receiptVatItems(items, service, discount)
  return items.map((item, index) => ({
    id: item.id, name: item.menuItem.name, quantity: item.quantity,
    unitPrice: item.unitPrice, total: item.total, mxik: item.menuItem.mxik || '',
    goodsId: item.menuItem.goodsId, photo: item.menuItem.photo, markCodes: item.markCodes,
    vatPercent: taxes[index].vatPercent, vatSum: taxes[index].vatSum,
  }))
}
