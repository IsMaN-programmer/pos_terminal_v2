import type { KitchenItem, KitchenTicket, OrderItem } from '../data/types'

export interface SentCount {
  menuItemId: number
  quantity: number
  printerId?: string
}

export function kitchenSentKey(item: { menuItemId?: number; printerId?: string }): string {
  return JSON.stringify([item.menuItemId, item.printerId || ''])
}

export function addKitchenSent(sent: SentCount[], printed: { menuItemId?: number; quantity: number; printerId?: string }[]): SentCount[] {
  const map = new Map(sent.map(item => [kitchenSentKey(item), { ...item }]))
  for (const item of printed) {
    if (item.menuItemId == null) continue
    const key = kitchenSentKey(item)
    const previous = map.get(key)
    map.set(key, { menuItemId: item.menuItemId, printerId: item.printerId, quantity: (previous?.quantity || 0) + item.quantity })
  }
  return [...map.values()]
}

export function kitchenQuantities(printed: SentCount[], tickets: KitchenTicket[]) {
  return {
    sent: addKitchenSent(printed, tickets.flatMap(ticket => ticket.items)),
    ready: addKitchenSent(printed, tickets.filter(ticket => ticket.status === 'ready').flatMap(ticket => ticket.items)),
  }
}

export function kitchenDestinations(items: KitchenItem[], useScreen: boolean) {
  return {
    screen: useScreen ? items.filter(item => !item.printerId) : [],
    print: useScreen ? items.filter(item => item.printerId) : items,
  }
}

export function buildKitchenItems(orderItems: OrderItem[], sent: SentCount[] = [], printers?: { id: string }[]): { kitchenItems: KitchenItem[]; kitchenPrintItems: KitchenItem[]; routedPrintItems: KitchenItem[] } {
  const route = (id?: string) => !printers || printers.some(p => p.id === id) ? id : undefined
  const dishItems = orderItems.filter(item => item.menuItem.category !== 'Добавка')
  const generalAddons = orderItems.filter(item => item.menuItem.category === 'Добавка' && !item.dishBindings?.length)
  const attachedAddons = orderItems.filter(item => item.menuItem.category === 'Добавка' && !!item.dishBindings?.length)
  const kitchenItems: KitchenItem[] = []
  const matchedDishIds = new Set<number>()
  for (const dish of dishItems) {
    const attached = attachedAddons.filter(a => a.dishBindings?.some(b => b.id === dish.menuItem.id))
    if (attached.length === 0) {
      kitchenItems.push({ id: dish.id, menuItemId: dish.menuItem.id, name: dish.menuItem.name, quantity: dish.quantity, unitPrice: dish.unitPrice, total: dish.total, printerId: route(dish.printerId), status: 'waiting' as const })
      continue
    }
    matchedDishIds.add(dish.menuItem.id)
    const covered = Math.min(dish.quantity, Math.max(...attached.map(a => a.dishBindings!.find(b => b.id === dish.menuItem.id)!.count)))
    if (covered > 0) {
      kitchenItems.push({ id: dish.id, menuItemId: dish.menuItem.id, name: dish.menuItem.name, quantity: covered, unitPrice: dish.unitPrice, total: dish.unitPrice * covered, printerId: route(dish.printerId), status: 'waiting' as const })
      for (const a of attached) {
        kitchenItems.push({ id: a.id, menuItemId: a.menuItem.id, name: a.menuItem.name, quantity: a.quantity, unitPrice: a.unitPrice, total: a.total, printerId: route(a.printerId || dish.printerId), status: 'waiting' as const, sub: true })
      }
    }
    const rest = dish.quantity - covered
    if (rest > 0) {
      kitchenItems.push({ id: -dish.id, menuItemId: -dish.menuItem.id, name: dish.menuItem.name, quantity: rest, unitPrice: dish.unitPrice, total: dish.unitPrice * rest, printerId: route(dish.printerId), status: 'waiting' as const, rest: true })
    }
  }
  for (const a of attachedAddons) {
    if (!matchedDishIds.has(a.dishBindings![0].id)) {
      kitchenItems.push({ id: a.id, menuItemId: a.menuItem.id, name: a.menuItem.name, quantity: a.quantity, unitPrice: a.unitPrice, total: a.total, printerId: route(a.printerId), status: 'waiting' as const })
    }
  }
  for (const ga of generalAddons) {
    kitchenItems.push({ id: ga.id, menuItemId: ga.menuItem.id, name: ga.menuItem.name, quantity: ga.quantity, unitPrice: ga.unitPrice, total: ga.total, printerId: route(ga.printerId), status: 'waiting' as const })
  }
  const sentMap = new Map<string, number>()
  for (const item of sent) {
    const key = kitchenSentKey({ ...item, printerId: route(item.printerId) })
    sentMap.set(key, (sentMap.get(key) || 0) + item.quantity)
  }
  const kitchenPrintItems: KitchenItem[] = kitchenItems
    .map(item => {
      const printed = sentMap.get(kitchenSentKey(item)) || 0
      const diff = Math.max(0, item.quantity - printed)
      return { ...item, quantity: diff, total: diff * item.unitPrice }
    })
    .filter(item => item.quantity > 1e-9)
  return {
    kitchenItems: kitchenItems.filter(item => !item.printerId),
    kitchenPrintItems: kitchenPrintItems.filter(item => !item.printerId),
    routedPrintItems: kitchenPrintItems,
  }
}
