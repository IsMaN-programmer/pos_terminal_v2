import { dataStore } from '../services/dataStore'
import type { KitchenItem, OrderItem } from '../data/types'
import { buildKitchenReceiptHtml, printReceiptHtml, type PaperSize } from './receiptHtml'
import { formatKitchenReceipt, printText, resolveLogicalPrinter } from './printService'
import { locale, tr } from '../i18n'
import { loadExtraPrinters, type PrintDestination } from '../services/extraPrinters'

export const KITCHEN_PAPER_KEY = 'pos_v2_kitchen_paper_size'

export function getManualModifiers(mods: string[]): string[] {
  try {
    const raw = dataStore.getItem('pos_v2_modifier_groups')
    const groups: { label: string; options: string[] }[] = raw ? JSON.parse(raw) : []
    const addonNames = new Set(
      groups.filter(g => g.label === 'Добавка').flatMap(g => g.options || [])
    )
    return mods.filter(m => !addonNames.has(m))
  } catch { return mods }
}

export interface KitchenPrintTask {
  items: KitchenItem[]
  kitchenName: string
  printer?: string
  paperSize?: PaperSize
  logical?: PrintDestination
}

/** Validate all destinations before starting the first physical print job. */
export async function prepareKitchenPrints(items: KitchenItem[], kitchenName: string): Promise<KitchenPrintTask[]> {
  const extra = loadExtraPrinters()
  const groups = new Map<string, KitchenItem[]>()
  for (const item of items) {
    const id = item.printerId || ''
    groups.set(id, [...(groups.get(id) || []), item])
  }
  const tasks: KitchenPrintTask[] = []
  for (const [id, group] of groups) {
    if (id) {
      const destination = extra.find(p => p.id === id)
      if (!destination?.printer) throw new Error(tr(`Настройте принтер: ${destination?.name || id}`, `Printerni sozlang: ${destination?.name || id}`, `Configure printer: ${destination?.name || id}`))
      tasks.push({ items: group, kitchenName: destination.name, printer: destination.printer, paperSize: destination.paperSize, logical: `extra:${id}` })
    } else {
      const printer = await resolveLogicalPrinter('kitchen')
      if (!printer) throw new Error(tr('Выберите принтер для кухни в настройках', 'Sozlamalarda oshxona printerni tanlang', 'Select kitchen printer in Settings'))
      tasks.push({ items: group, kitchenName, printer, logical: 'kitchen' })
    }
  }
  return tasks
}

export async function runKitchenPrints(tasks: KitchenPrintTask[], ctx: KitchenPrintContext, onPrinted: (items: KitchenItem[]) => void) {
  for (const task of tasks) {
    await runKitchenPrint(task, ctx)
    onPrinted(task.items)
  }
}

export interface KitchenPrintContext {
  tableLabel?: string
  guestCount?: number
  orderComment?: string
  orderTags?: string[]
  orderModifiers?: string[]
  orderItems?: OrderItem[]
}

export async function runKitchenPrint(p: KitchenPrintTask, ctx: KitchenPrintContext = {}) {
  const printer = p.printer || (await resolveLogicalPrinter('kitchen')) || ''
  const paperSize: PaperSize = p.paperSize || ((dataStore.getItem(KITCHEN_PAPER_KEY) as PaperSize) || '58')
  const now = new Date()
  const dateStr = now.toLocaleDateString(locale())
  const timeStr = now.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
  const receiptData = {
    kitchenName: p.kitchenName,
    tableLabel: ctx.tableLabel || 'Стол',
    guestCount: ctx.guestCount || 2,
    dateStr,
    timeStr,
    items: p.items.map(i => ({
      name: i.name,
      quantity: i.quantity,
      sub: i.sub,
      comment: (ctx.orderItems || []).find(oi => oi.id === i.id)?.comment,
    })),
    orderComment: ctx.orderComment || '',
    orderTags: ctx.orderTags || [],
    orderModifiers: getManualModifiers(ctx.orderModifiers || []),
  }
  const html = buildKitchenReceiptHtml(receiptData)
  const logical = p.logical || 'kitchen'
  try {
    await printReceiptHtml(printer, html, paperSize, logical)
  } catch (e) {
    console.error('Печать изображением не удалась, пробуем текстом:', e)
    const text = formatKitchenReceipt(receiptData, paperSize)
    await printText(printer, text, logical)
  }
}
