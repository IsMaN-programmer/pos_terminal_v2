import { getCompanyTin } from '../utils/companyInfo'
import { tr } from '../i18n'
import { dataStore } from './dataStore'
import { assertCabinetContext, createProduct, updateProduct, deleteProducts, loadCatalogMapping, type CabinetContext, type CabinetProduct, type ProductPushInput } from './cabinetSync'
import { findMenuDishIndex, loadGoods, loadMenuItems, loadPendingDeletions, menuWithGood, queuePendingDeletion, removeMenuDish, saveGoods, saveMenuItems, savePendingDeletions, type StockGood } from './menuInventory'

async function pushGoodToCabinet(item: StockGood, ctx: CabinetContext): Promise<StockGood> {
  let cabinetItem = item
  if (item.markingValue == null || item.cashSale == null) {
    try {
      const params = new URLSearchParams({ mxikCode: item.mxik, lang: 'uz' })
      const tin = getCompanyTin().trim()
      const terminalId = dataStore.getItem('pos_v2_fm_terminal_id') || ''
      if (tin) params.set('tin', tin)
      if (terminalId) params.set('terminalId', terminalId)
      const response = await fetch(`https://tasnif.soliq.uz/api/cl-api/integration-mxik/get/information?${params.toString()}`)
      if (response.ok) {
        const body = await response.json()
        const rows = Array.isArray(body?.data) ? body.data : (body?.data ? [body.data] : [])
        const mxikInfo = rows.find((row: any) => String(row?.mxik ?? row?.mxikCode ?? '') === item.mxik) || rows[0]
        if (mxikInfo) {
          const markingValue = Number(mxikInfo.label ?? mxikInfo.hasMark ?? 0) || 0
          cabinetItem = {
            ...item,
            marking: markingValue > 0,
            markingValue,
            cashSale: Number(mxikInfo.cashSale ?? 0) || 0,
          }
        }
      }
    } catch { /* the cabinet request below will return the authoritative error */ }
  }
  if (!cabinetItem.unitCode || !cabinetItem.unit) {
    throw new Error(tr(
      `Выберите единицу измерения из списка МХИК (код обязателен)`,
      `O\'lchov birligini MXIK ro\'yxatidan tanlang (kod majburiy)`,
    ))
  }
  const mapping = loadCatalogMapping()
  const cat = mapping.find(m => m.name === cabinetItem.category)
  if (!cat) {
    throw new Error(tr(
      `Категория «${cabinetItem.category}» не синхронизирована с кабинетом. Откройте Управление Меню → Синхронизация.`,
      `«${cabinetItem.category}» kategoriyasi kabinet bilan sinxronlanmagan. Menyu boshqaruvi → Sinxronlash bo'limini oching.`,
    ))
  }
  const input: ProductPushInput = {
    id: cabinetItem.cabinetId,
    catalogId: cat.id,
    name: cabinetItem.name,
    shortName: cabinetItem.name,
    classCode: cabinetItem.mxik,
    className: cabinetItem.mxikName || undefined,
    barcode: cabinetItem.barcode || undefined,
    price: cabinetItem.sum,
    vatPercent: cabinetItem.qqs,
    vatSum: cabinetItem.qqs > 0 ? Math.round(cabinetItem.sum * cabinetItem.qqs / (100 + cabinetItem.qqs) * 100) / 100 : 0,
    perAmount: 1,
    packageCode: cabinetItem.unitCode || undefined,
    packageName: cabinetItem.unit || undefined,
    isMark: cabinetItem.markingValue ?? (cabinetItem.marking ? 1 : 0),
    cashSale: cabinetItem.cashSale ?? 0,
  }
  if (cabinetItem.cabinetId) {
    await updateProduct(input, ctx)
    return cabinetItem
  }
  const id = await createProduct(input, ctx)
  return { ...cabinetItem, cabinetId: id }
}

const productName = (p: CabinetProduct) => [p.shortName, p.name, p.className]
  .find(v => v && String(v).trim().length > 0)?.toString().trim() || ''
const productMxik = (p: CabinetProduct) => [p.classCode, p.mxikCode]
  .find(v => v && String(v).trim().length > 0)?.toString().trim() || ''
const productBarcode = (p: CabinetProduct) => String(p.barcode ?? '').trim()
const productDeleted = (p: CabinetProduct) => p.isDelete === true || p.isDelete === 1 || p.isDelete === 'true' || p.isDelete === '1'
const normalized = (value: string) => value.trim().toLocaleLowerCase()

export async function syncMenuProducts(ctx: CabinetContext, products: CabinetProduct[]) {
  assertCabinetContext(ctx)
  let pushedAdded = 0, pushedUpdated = 0, pushedRemoved = 0
  const pushedCabinetIds = new Set<number>()

  const pendingDeletions = loadPendingDeletions()
  const deletedCabinetIds = new Set(pendingDeletions)
  if (pendingDeletions.length > 0) {
    await deleteProducts(pendingDeletions, ctx)
    assertCabinetContext(ctx)
    pushedRemoved = pendingDeletions.length
    savePendingDeletions(loadPendingDeletions().filter(id => !deletedCabinetIds.has(id)))
  }

  const current = loadGoods()
  const claimedCabinetIds = new Set(current.map(g => g.cabinetId).filter((id): id is number => !!id))

  function findCabinetMatch(local: StockGood): CabinetProduct | undefined {
    const available = products.filter(p => {
      const id = Number(p?.id)
      return id > 0 && !productDeleted(p) && !deletedCabinetIds.has(id) && !claimedCabinetIds.has(id)
    })
    const barcode = String(local.barcode ?? '').trim()
    if (barcode) {
      const byBarcode = available.filter(p => productBarcode(p) === barcode)
      if (byBarcode.length === 1) return byBarcode[0]
    }
    const byMxikAndName = available.filter(p =>
      productMxik(p) === local.mxik && normalized(productName(p)) === normalized(local.name))
    if (byMxikAndName.length === 1) return byMxikAndName[0]
    return undefined
  }

  const pendingIds = current.filter(good => good.type === 'dish' && good.syncPending).map(good => good.id)
  for (const id of pendingIds) {
    const local = loadGoods().find(good => good.id === id)
    if (!local?.syncPending || local.type !== 'dish') continue
    let pending = local
    if (!pending.cabinetId) {
      const match = findCabinetMatch(pending)
      if (match) {
        pending = { ...pending, cabinetId: Number(match.id) }
        claimedCabinetIds.add(Number(match.id))
      }
    }
    const existedInCabinet = !!pending.cabinetId
    const saved = await pushGoodToCabinet(pending, ctx)
    assertCabinetContext(ctx)
    if (saved.cabinetId) {
      pushedCabinetIds.add(saved.cabinetId)
      claimedCabinetIds.add(saved.cabinetId)
    }
    const latest = loadGoods()
    const live = latest.find(good => good.id === local.id)
    if (!live || live.type !== 'dish') {
      queuePendingDeletion(saved.cabinetId)
    } else {
      // Retain changes made on another terminal during the network request.
      const next = JSON.stringify(live) === JSON.stringify(local)
        ? { ...saved, syncPending: false }
        : { ...live, cabinetId: live.cabinetId ?? saved.cabinetId, syncPending: true }
      saveGoods(latest.map(good => good.id === live.id ? next : good))
    }
    if (existedInCabinet) pushedUpdated++
    else pushedAdded++
  }

  const pulled = applyCabinetProducts(products, new Set([...deletedCabinetIds, ...pushedCabinetIds]))
  return { added: pushedAdded + pulled.added, updated: pushedUpdated + pulled.updated, removed: pushedRemoved + pulled.removed }
}

export function applyCabinetProducts(products: CabinetProduct[], excluded = new Set<number>()) {
  const mapping = loadCatalogMapping()
  const catName = new Map(mapping.map(m => [m.id, m.name]))
  const next = loadGoods()
  let menu = loadMenuItems()
  let nextId = next.reduce((latest, good) => Math.max(latest, good.id), 0) + 1
  const queuedDeletions = new Set(loadPendingDeletions())
  let added = 0, updated = 0, removed = 0

  for (const p of products) {
    const cabinetId = Number(p?.id)
    if (!Number.isSafeInteger(cabinetId) || cabinetId <= 0 || queuedDeletions.has(cabinetId) || excluded.has(cabinetId)) continue
    const linked = next.find(g => g.cabinetId === cabinetId)
    if (linked?.syncPending) continue
    if (productDeleted(p)) {
      if (linked) {
        next.splice(next.indexOf(linked), 1)
        menu = removeMenuDish(menu, linked)
        removed++
      }
      continue
    }
    const name = productName(p)
    const mxik = productMxik(p)
    if (!name || !mxik) continue
    const existing = linked
      || next.find(g => !g.cabinetId && g.type === 'dish' && (
        (!!productBarcode(p) && productBarcode(p) === String(g.barcode ?? '').trim())
        || (g.mxik === mxik && normalized(g.name) === normalized(name))
      ))
    if (existing?.syncPending) continue
    const count = Number(p.count ?? 0) || 0
    const entry: StockGood = {
      id: existing?.id ?? nextId++,
      cabinetId,
      name,
      mxik,
      mxikName: String(p.className ?? '').trim(),
      barcode: String(p.barcode ?? '').trim() || undefined,
      unit: existing?.draft ? 'л' : String(p.packageName ?? '').trim(),
      unitCode: String(p.packageCode ?? '').trim() || undefined,
      sum: Number(p.salePrice ?? 0) || 0,
      qqs: Number(p.vatPercent ?? 0) || 0,
      category: catName.get(Number(p.catalogId)) || '',
      type: 'dish',
      quantity: existing?.draft ? existing.quantity : count,
      unlimited: existing?.draft ? existing.unlimited : !(count > 0),
      marking: p.isMark === true || Number(p.isMark ?? 0) > 0,
      markingValue: Number(p.isMark ?? 0) || 0,
      cashSale: Number(p.cashSale ?? 0) || 0,
      draft: existing?.draft,
      available: existing?.available,
      photo: existing?.photo ?? (existing ? menu[findMenuDishIndex(menu, existing)]?.photo : undefined),
      draftLiters: existing?.draftLiters,
      syncPending: false,
    }
    if (existing) {
      const i = next.indexOf(existing)
      const same = existing.cabinetId === entry.cabinetId
        && existing.name === entry.name
        && (existing.mxik || '') === (entry.mxik || '')
        && (existing.mxikName || '') === (entry.mxikName || '')
        && (existing.barcode || '') === (entry.barcode || '')
        && (existing.unit || '') === (entry.unit || '')
        && (existing.unitCode || '') === (entry.unitCode || '')
        && (existing.category || '') === (entry.category || '')
        && (existing.sum ?? 0) === (entry.sum ?? 0)
        && (existing.qqs ?? 0) === (entry.qqs ?? 0)
        && (existing.quantity ?? 0) === (entry.quantity ?? 0)
        && (existing.unlimited ?? true) === (entry.unlimited ?? true)
        && (existing.marking ?? false) === (entry.marking ?? false)
        && (existing.markingValue ?? (existing.marking ? 1 : 0)) === (entry.markingValue ?? 0)
        && (existing.cashSale ?? 0) === (entry.cashSale ?? 0)
      if (!same) {
        next[i] = { ...existing, ...entry, id: existing.id }
        updated++
      }
    } else {
      next.push(entry)
      added++
    }
    menu = menuWithGood(menu, existing ? { ...existing, ...entry } : entry, existing)
  }

  saveGoods(next)
  saveMenuItems(menu)
  return { added, updated, removed }
}
