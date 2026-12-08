import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { io } from 'socket.io-client'
import type { KitchenTicket, KitchenTicketItem, KitchenTicketStatus, TableOrderData, TerminalStaff } from '../data/types'
import { tr } from '../i18n'
import type { SentCount } from '../utils/kitchenItems'
import { dataStore } from './dataStore'
import { isNativeMobile } from './capacitor'
import { masterOrigin, posFetch } from './mobileConnection'
import { staffHeaders } from './terminalStaff'
import type { SyncableShiftLogEntry } from './shiftSync'

const SCREEN_KEY = 'pos_v2_kitchen_screen'
const readScreenMode = () => dataStore.getItem(SCREEN_KEY) === 'true'
const subscribeScreenMode = (listener: () => void) => dataStore.subscribe(SCREEN_KEY, listener)

export function useKitchenScreenMode() {
  return useSyncExternalStore(subscribeScreenMode, readScreenMode)
}

function requestError(code: string) {
  if (code === 'forbidden') return tr('У этой роли нет доступа или PIN был изменён', 'Bu rolga ruxsat yo‘q yoki PIN o‘zgargan', 'This role has no access or its PIN has changed')
  if (code === 'mode-changed') return tr('Режим кухни изменился. Проверьте заказ и повторите отправку.', 'Oshxona rejimi o‘zgardi. Buyurtmani tekshirib, qayta yuboring.', 'Kitchen mode changed. Check the order and try again.')
  if (code === 'order-changed') return tr('Заказ уже изменился. Проверьте его перед повтором.', 'Buyurtma o‘zgargan. Qayta urinishdan oldin tekshiring.', 'The order changed. Check it before trying again.')
  if (code === 'open-orders') return tr('Сначала завершите все активные заказы', 'Avval barcha faol buyurtmalarni yakunlang', 'Complete all active orders first')
  return tr('Не удалось связаться с экраном кухни', 'Oshxona ekrani bilan bog‘lanib bo‘lmadi', 'Could not reach the kitchen display')
}

async function request<T>(path: string, staff?: TerminalStaff, method = 'GET', payload?: unknown): Promise<T> {
  const response = await posFetch(`/api/kitchen/${path}`, {
    method,
    headers: { ...(staff ? staffHeaders(staff) : {}), ...(payload ? { 'Content-Type': 'application/json' } : {}) },
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(8000),
  }).catch(() => { throw new Error(requestError('offline')) })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result?.ok) throw new Error(requestError(result?.error))
  return result as T
}

export async function signInToKitchen(pin: string): Promise<TerminalStaff | undefined> {
  const response = await posFetch('/api/kitchen/sign-in', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => { throw new Error(requestError('offline')) })
  if (response.status === 401) return
  const result = await response.json().catch(() => null)
  if (!response.ok || !result?.staff) throw new Error(requestError('offline'))
  return { ...result.staff, pin }
}

export async function setKitchenScreenMode(staff: TerminalStaff, enabled: boolean) {
  await request('mode', staff, 'PUT', { enabled })
  dataStore.applyExternal(SCREEN_KEY, JSON.stringify(enabled))
}

export function sendKitchenTicket(staff: TerminalStaff, payload: {
  tableId: number
  previousOrder?: TableOrderData
  order: TableOrderData
  printed: SentCount[]
  items: KitchenTicketItem[]
  sequence: number
}) {
  return request<{ ticket: KitchenTicket; updates: { key: string; value: string }[] }>('tickets', staff, 'POST', payload)
}

export function changeKitchenStatus(staff: TerminalStaff, id: string, status: Exclude<KitchenTicketStatus, 'sent'>) {
  return request(`tickets/${encodeURIComponent(id)}`, staff, 'PATCH', { status })
}

export async function finishCashierShift(staff: TerminalStaff, shift: SyncableShiftLogEntry) {
  const { update } = await request<{ update: { key: string; value: string } }>('end-cashier-shift', staff, 'POST', shift)
  dataStore.applyExternal(update.key, update.value)
}

const emptyTickets: KitchenTicket[] = []

export function useKitchenTickets(staff: TerminalStaff | null, orderId?: string) {
  const scope = staff && (staff.role === 'kitchen' || orderId) ? `${staff.id}:${orderId || 'queue'}` : ''
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState({ scope: '', tickets: emptyTickets, error: '', loaded: false })
  const refresh = useCallback(() => setRevision(value => value + 1), [])
  const isQueue = staff?.role === 'kitchen' && !orderId

  useEffect(() => {
    if (!isQueue) return
    const native = isNativeMobile()
    const origin = native ? masterOrigin() : undefined
    if (native && !origin) return
    const socket = io(origin, native ? { transports: ['websocket'] } : undefined)
    socket.on('kitchen:updated', refresh)
    return () => { socket.disconnect() }
  }, [isQueue, refresh])

  useEffect(() => {
    if (!staff || !scope) return
    const operator = staff
    let alive = true
    let loading = false
    async function load() {
      if (loading) return
      loading = true
      try {
        const path = orderId ? `tickets?orderId=${encodeURIComponent(orderId)}` : 'tickets'
        const { tickets } = await request<{ tickets: KitchenTicket[] }>(path, operator)
        if (alive) setState({ scope, tickets, error: '', loaded: true })
      } catch (error) {
        if (alive) setState(previous => ({
          scope, tickets: previous.scope === scope ? previous.tickets : emptyTickets,
          error: error instanceof Error ? error.message : requestError('offline'), loaded: true,
        }))
      } finally { loading = false }
    }
    void load()
    const interval = setInterval(load, 2500)
    return () => { alive = false; clearInterval(interval) }
  }, [scope, orderId, staff, revision])

  function acceptTicket(ticket: KitchenTicket) {
    const nextScope = `${staff?.id}:${ticket.orderId}`
    setState(previous => ({
      scope: nextScope,
      tickets: [...(previous.scope === nextScope ? previous.tickets.filter(item => item.id !== ticket.id) : []), ticket],
      error: '', loaded: true,
    }))
    refresh()
  }

  return {
    tickets: state.scope === scope ? state.tickets : emptyTickets,
    error: state.scope === scope ? state.error : '',
    loaded: state.scope === scope && state.loaded,
    refresh, acceptTicket,
  }
}
