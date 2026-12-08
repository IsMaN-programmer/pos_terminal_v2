import { syncCompanyDataFromCabinet } from '../utils/companyInfo'
import {
  assertCabinetContext, deleteCatalogs, fetchAllProducts, fetchCatalogs, getCabinetContext,
  loadCatalogMapping, saveCatalogMapping, upsertCatalog, type CabinetCatalog, type CabinetContext,
} from './cabinetSync'
import { dataStore } from './dataStore'
import { loadCategories, loadGoods, loadMenuItems, saveCategories, saveGoods, saveMenuItems } from './menuInventory'
import { applyCabinetProducts, syncMenuProducts } from './menuProductsSync'

export function renameCategoryContents(oldName: string, name: string) {
  const goods = loadGoods()
  if (goods.some(item => item.category === oldName)) saveGoods(goods.map(item => item.category === oldName ? { ...item, category: name } : item))
  const menu = loadMenuItems()
  if (menu.some(item => item.category === oldName)) saveMenuItems(menu.map(item => item.category === oldName ? { ...item, category: name } : item))
}

async function reconcileCategories(catalogs: CabinetCatalog[], ctx: CabinetContext, pushChanges: boolean) {
  const active = catalogs.filter(c => !c.isDelete)
  const activeById = new Map(active.map(c => [c.id, c]))
  const activeNames = new Set(active.map(c => c.name))
  const categories = loadCategories()
  const next = [...categories]
  const mapping = loadCatalogMapping()
  const handled = new Set(mapping.map(entry => entry.id))
  let added = 0, updated = 0, removed = 0

  for (const entry of [...mapping]) {
    const fresh = activeById.get(entry.id)
    const index = next.indexOf(entry.name)
    if (!fresh) {
      const replacement = active.find(c => c.name === entry.name)
      if (replacement) {
        entry.id = replacement.id
        entry.sortOrder = replacement.sortOrder
      } else {
        if (index !== -1) { next.splice(index, 1); removed++ }
        mapping.splice(mapping.indexOf(entry), 1)
      }
      continue
    }
    if (index !== -1) {
      if (fresh.name !== entry.name) {
        next[index] = fresh.name
        renameCategoryContents(entry.name, fresh.name)
        entry.name = fresh.name
        updated++
      }
      entry.sortOrder = fresh.sortOrder
      continue
    }
    // A mapped category missing locally is a pending rename or removal.
    if (!pushChanges) continue
    const candidate = next.find(name => !activeNames.has(name) && !mapping.some(value => value.name === name))
    try {
      if (candidate) {
        await upsertCatalog({ id: entry.id, name: candidate, sortOrder: entry.sortOrder }, ctx)
        entry.name = candidate
        updated++
      } else if (fresh.name !== entry.name) {
        if (!next.includes(fresh.name)) next.push(fresh.name)
        renameCategoryContents(entry.name, fresh.name)
        entry.name = fresh.name
        updated++
      } else {
        await deleteCatalogs([entry.id], ctx)
        mapping.splice(mapping.indexOf(entry), 1)
        removed++
      }
    } catch { /* Keep the mapping for a retry. */ }
    assertCabinetContext(ctx)
  }

  for (const catalog of active) {
    if (handled.has(catalog.id) || mapping.some(entry => entry.id === catalog.id)) continue
    if (!next.includes(catalog.name)) { next.push(catalog.name); added++ }
    mapping.push({ id: catalog.id, name: catalog.name, sortOrder: catalog.sortOrder })
  }

  if (pushChanges) {
    for (const name of next) {
      if (mapping.some(entry => entry.name === name) || activeNames.has(name)) continue
      try {
        const sortOrder = active.length + 1
        const id = await upsertCatalog({ name, sortOrder }, ctx)
        const existing = mapping.find(entry => entry.id === id)
        if (existing) existing.name = name
        else mapping.push({ id, name, sortOrder })
        added++
      } catch { /* Leave the local category available for the next sync. */ }
      assertCabinetContext(ctx)
    }
  }

  saveCatalogMapping(mapping)
  saveCategories([...new Set(next)])
  return { added, updated, removed }
}

async function runMenuSync(pushChanges: boolean) {
  if (!getCabinetContext() && dataStore.getItem('pos_v2_cabinet_token')) await syncCompanyDataFromCabinet()
  const ctx = getCabinetContext()
  if (!ctx) throw new Error('cabinet_no_context')
  const [catalogs, products] = await Promise.all([fetchCatalogs(ctx), fetchAllProducts(ctx)])
  assertCabinetContext(ctx)
  const categories = await reconcileCategories(catalogs, ctx, pushChanges)
  assertCabinetContext(ctx)
  const dishes = pushChanges ? await syncMenuProducts(ctx, products) : applyCabinetProducts(products)
  return { categories, dishes }
}

type MenuSyncState = { syncing: boolean; automaticError: unknown }
let state: MenuSyncState = { syncing: false, automaticError: null }
const listeners = new Set<() => void>()
let active: { pushChanges: boolean; token: string | null; result: ReturnType<typeof runMenuSync> } | undefined

export const getMenuSyncState = () => state

export function subscribeMenuSync(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function setMenuSyncState(next: MenuSyncState) {
  state = next
  listeners.forEach(listener => listener())
}

export function syncCabinetMenu(pushChanges = false): ReturnType<typeof runMenuSync> {
  const token = dataStore.getItem('pos_v2_cabinet_token')
  if (active) {
    if (active.token === token && (!pushChanges || active.pushChanges)) return active.result
    return active.result.catch(() => undefined).then(() => syncCabinetMenu(pushChanges))
  }
  let automaticError: unknown = null
  const result = runMenuSync(pushChanges).catch(error => {
    if (!pushChanges) automaticError = error
    throw error
  }).finally(() => {
    active = undefined
    setMenuSyncState({ syncing: false, automaticError })
  })
  active = { pushChanges, token, result }
  setMenuSyncState({ syncing: true, automaticError: null })
  return result
}
