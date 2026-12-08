import type { OrderItem } from '../data/types'
import type { SentCount } from './kitchenItems'

/** Kitchen routing can split a dish into positive and negative menu IDs. */
export function sentQuantity(item: OrderItem, sent: SentCount[]): number {
  const quantity = sent.reduce((sum, row) => Math.abs(row.menuItemId) === item.menuItem.id ? sum + row.quantity : sum, 0)
  return quantity + 1e-9 >= item.quantity ? item.quantity : quantity
}

export function protectSentItems(previous: OrderItem[], next: OrderItem[], sent: SentCount[]): OrderItem[] {
  const result = [...next]
  for (const item of previous) {
    const minimum = sentQuantity(item, sent)
    if (!minimum) continue
    const index = result.findIndex(row => row.id === item.id)
    if (index < 0) { result.push(item); continue }
    const updated = result[index]
    if (updated.menuItem.id !== item.menuItem.id) {
      result[index] = { ...updated, id: Math.max(...previous.map(row => row.id), ...result.map(row => row.id)) + 1 }
      result.push(item)
      continue
    }
    const quantity = Math.max(minimum, updated.quantity)
    result[index] = { ...updated, menuItem: item.menuItem, unitPrice: item.unitPrice, printerId: item.printerId, dishBindings: item.dishBindings,
      quantity, total: item.menuItem.draft
        ? Math.round(item.unitPrice * quantity / (item.menuItem.draftLiters || 1))
        : item.unitPrice * quantity,
      markCodes: [...new Set([...(item.markCodes || []), ...(updated.markCodes || [])])],
    }
  }
  return result
}

export function hasRequiredMarking(item: OrderItem, quantity = item.quantity): boolean {
  if (!item.menuItem.mxikMarking) return true
  if (item.menuItem.draft && item.draftMarkPaid) return true
  const count = new Set((item.markCodes || []).filter(code => code.trim())).size
  return count >= (item.menuItem.draft ? 1 : Math.ceil(quantity))
}

export function canIssueBill(items: OrderItem[], sent: SentCount[], delivered: Record<number, number>): boolean {
  return items.length > 0 && items.every(item =>
    sentQuantity(item, sent) >= item.quantity && (delivered[item.id] || 0) >= item.quantity && hasRequiredMarking(item))
}
