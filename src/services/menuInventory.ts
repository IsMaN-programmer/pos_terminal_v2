import { useMemo, useSyncExternalStore } from 'react'
import type { MenuItem, OrderItem } from '../data/types'
import { dataStore } from './dataStore'

export interface StockGood {
  id: number
  goodsId?: number
  name: string
  mxik: string
  mxikName: string
  barcode?: string
  unit: string
  unitCode?: string
  sum: number
  qqs: number
  category: string
  type: 'dish' | 'additive'
  quantity: number
  unlimited: boolean
  photo?: string
  marking?: boolean
  markingValue?: number
  cashSale?: number
  cabinetId?: number
  draft?: boolean
  draftLiters?: number
  draftContainerVersion?: number
  activeDraftMarkCode?: string
  syncPending?: boolean
  available?: boolean
}

const GOODS_KEY = 'pos_v2_stock_goods'
const MENU_KEY = 'pos_v2_menu'
const PENDING_DELETIONS_KEY = 'pos_v2_stock_goods_pending_deletions'
const subscribeGoods = (listener: () => void) => dataStore.subscribe(GOODS_KEY, listener)
const readGoods = () => dataStore.getItem(GOODS_KEY)

function parseStockGoods(raw: string | null): StockGood[] {
  try {
    const parsed = JSON.parse(raw || '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter((good: StockGood) => typeof good?.name === 'string' && good.name)
  } catch { return [] }
}

export function loadGoods(): StockGood[] {
  return parseStockGoods(readGoods()).filter(good => good.mxik)
}

export function useStockGoods(): StockGood[] {
  const raw = useSyncExternalStore(subscribeGoods, readGoods)
  return useMemo(() => parseStockGoods(raw), [raw])
}

export function findStockGoodForMenuItem(goods: StockGood[], item: MenuItem): StockGood | undefined {
  if (item.goodsId != null) {
    const linked = goods.find(good => good?.id === item.goodsId) ?? goods.find(good => good?.goodsId === item.goodsId)
    if (linked) return linked
  }
  const name = item.name.toLowerCase()
  return goods.find(good => good?.name?.toLowerCase() === name)
}

export function activeDraftMarkCode(good: StockGood | undefined) {
  return good?.draft && (good.unlimited || good.quantity > 0) ? good.activeDraftMarkCode : undefined
}

export function applyDraftMarking(items: OrderItem[], goods: StockGood[]): OrderItem[] {
  return items.map(item => {
    if (!item.menuItem.draft || !item.menuItem.mxikMarking) return item
    const good = findStockGoodForMenuItem(goods, item.menuItem)
    const version = good?.draftContainerVersion ?? 0
    const paid = !!activeDraftMarkCode(good)
    const sameContainer = item.draftContainerVersion == null || item.draftContainerVersion === version
    const code = !paid && sameContainer ? item.markCodes?.find(value => value.trim()) : undefined
    return { ...item, draftContainerVersion: version, draftMarkPaid: paid || undefined, markCodes: code ? [code] : undefined }
  })
}

export function saveGoods(list: StockGood[]) { dataStore.setItem(GOODS_KEY, JSON.stringify(list)) }

export function loadPendingDeletions(): number[] {
  try {
    const raw = dataStore.getItem(PENDING_DELETIONS_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    if (!Array.isArray(parsed)) return []
    return [...new Set(parsed.map(Number).filter(id => Number.isFinite(id) && id > 0))]
  } catch { return [] }
}

export function savePendingDeletions(ids: number[]) {
  dataStore.setItem(PENDING_DELETIONS_KEY, JSON.stringify([...new Set(ids)]))
}

export function queuePendingDeletion(cabinetId?: number) {
  if (!cabinetId) return
  savePendingDeletions([...loadPendingDeletions(), cabinetId])
}

export function loadMenuItems(): MenuItem[] {
  try { const r = dataStore.getItem(MENU_KEY); return r ? JSON.parse(r) : [] } catch { return [] }
}
export function saveMenuItems(list: MenuItem[]) { dataStore.setItem(MENU_KEY, JSON.stringify(list)) }

export function loadCategories(): string[] {
  try {
    const raw = dataStore.getItem('pos_v2_menu_categories')
    return raw ? JSON.parse(raw) : []
  } catch { return [] }
}

export function saveCategories(categories: string[]) {
  dataStore.setItem('pos_v2_menu_categories', JSON.stringify(categories))
}

export function findMenuDishIndex(menu: MenuItem[], item: Pick<StockGood, 'id' | 'mxik' | 'name'>) {
  const bound = menu.findIndex(dish => dish.goodsId === item.id)
  if (bound !== -1) return bound
  const legacy = (dish: MenuItem) => dish.goodsId == null && dish.mxik === item.mxik
  const exact = menu.findIndex(dish => legacy(dish) && dish.id === item.id)
  if (exact !== -1) return exact
  const matches = menu.filter(dish => legacy(dish) && dish.name === item.name)
  return matches.length === 1 ? menu.indexOf(matches[0]) : -1
}

export function removeMenuDish(menu: MenuItem[], item: StockGood) {
  const index = findMenuDishIndex(menu, item)
  return index === -1 ? menu : menu.filter((_, position) => position !== index)
}

export function menuWithGood(menu: MenuItem[], good: StockGood, source: StockGood = good): MenuItem[] {
  if (good.type !== 'dish') return menu
  const index = findMenuDishIndex(menu, source)
  const existing = index === -1 ? undefined : menu[index]
  const item: MenuItem = {
    ...existing,
    id: existing?.id ?? (menu.some(dish => dish.id === good.id) ? Math.max(...menu.map(dish => dish.id), good.id) + 1 : good.id),
    goodsId: good.id,
    name: good.name,
    price: good.sum,
    category: good.category,
    unit: good.unit,
    unitCode: good.unitCode,
    mxik: good.mxik,
    mxikName: good.mxikName || undefined,
    photo: good.photo,
    vatPercent: good.qqs,
    mxikMarking: good.marking,
    draft: good.draft,
    draftLiters: good.draftLiters,
    available: good.available ?? existing?.available,
  }
  return index === -1 ? [item, ...menu] : menu.map((dish, position) => index === position ? item : dish)
}

export function syncMenuForGoods(good: StockGood, source: StockGood = good) {
  if (good.type === 'dish') saveMenuItems(menuWithGood(loadMenuItems(), good, source))
}

const MODIFIERS_KEY = 'pos_v2_modifier_groups'

function loadModifiers(): { label: string; options: string[] }[] {
  try {
    const raw = dataStore.getItem(MODIFIERS_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed
    }
  } catch {}
  return []
}
function saveModifiers(list: { label: string; options: string[] }[]) {
  dataStore.setItem(MODIFIERS_KEY, JSON.stringify(list))
}

export function syncModifiersAdditive(additiveName: string, remove?: boolean) {
  let mods = loadModifiers()
  const additiveIdx = mods.findIndex(g => g.label === 'Добавка')
  if (remove) {
    if (additiveIdx !== -1) {
      mods[additiveIdx] = {
        ...mods[additiveIdx],
        options: mods[additiveIdx].options.filter(o => o !== additiveName),
      }
      if (mods[additiveIdx].options.length === 0) {
        mods = mods.filter((_, i) => i !== additiveIdx)
      }
      saveModifiers(mods)
    }
    return
  }
  if (additiveIdx !== -1) {
    if (!mods[additiveIdx].options.includes(additiveName)) {
      mods[additiveIdx] = {
        ...mods[additiveIdx],
        options: [...mods[additiveIdx].options, additiveName],
      }
    }
  } else {
    mods.push({ label: 'Добавка', options: [additiveName] })
  }
  saveModifiers(mods)
}

export function deleteMenuGoods(items: StockGood[]) {
  if (!items.length) return
  const deleted = new Set(items.map(item => item.id))
  const remaining = loadGoods().filter(item => !deleted.has(item.id))
  const menu = loadMenuItems()
  let updated = menu
  for (const item of items) {
    if (item.type === 'dish') {
      queuePendingDeletion(item.cabinetId)
      updated = removeMenuDish(updated, item)
    } else if (!remaining.some(good => good.type === 'additive' && good.name === item.name)) {
      syncModifiersAdditive(item.name, true)
    }
  }
  if (updated !== menu) saveMenuItems(updated)
  saveGoods(remaining)
}
