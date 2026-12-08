import { useEffect, useState, useRef, type ReactNode } from 'react'
import { dataStore } from '../services/dataStore'
import type { FiscalCheckoutReference, OrderItem } from '../data/types'
import PrintLoadingModal from './PrintLoadingModal'
import { fiscalDriveApi, registerDesktopReceipt, runFullOfdSync } from '../services/fiscalDriveApi'
import { registerNativeReceipt } from '../services/fiscalNative'
import { isNativeMobile } from '../services/capacitor'
import { getCompanyTin, getCompanyName, getCompanyAddress, getCompanyPhone, fetchAndStoreCompanyData } from '../utils/companyInfo'
import type { FiscalReceiptData, PaperSize } from '../utils/receiptHtml'
import { resolveLogicalPrinter } from '../utils/printService'
import { fiscalReceiptDateTime, printFiscalReceipt } from '../utils/fiscalReceiptPrint'
import { formatFiscalTime } from '../../backend/server/fiscalClock.js'
import { getNextOrderNumber } from '../utils/avansPrint'
import PosToast from './PosToast'
import { useT, tr, locale } from '../i18n'
import { buildCabinetReceiptPayload, newUuid, queueCabinetReceipt, sendCabinetReceipt } from '../services/receiptSync'
import { receiptVat, receiptVatItems, snapshotOrderItems } from '../utils/vat'

const PAPER_KEY = 'pos_v2_paper_size'

export interface FiscalData {
  fiscalSign: string
  qrCodeUrl: string
  terminalId: string
  receiptSeq: number
  receiptId: string
  locId: string
  factoryId?: string
  ofdStatus?: 'synced' | 'pending'
  dateTime?: string
}

export interface FiscalCheckoutActions {
  issue: () => void
  complete: () => void
  busy: boolean
  issued: boolean
  canRetryPrint?: boolean
}

type PrintJob = { printer: string } & (
  | { orderNum: number; factoryId: string; terminalId: string }
  | { receipt: FiscalReceiptData }
)

interface CheckReceiptProps {
  items: OrderItem[]
  tableName: string
  guestCount: number
  staffName: string
  staffId: number
  userRole: string
  shiftNumber?: string
  servicePercent: number
  discountType: 'percent' | 'amount'
  discountPercent: number
  discountAmount: number
  selectedMethod: 'cash' | 'card' | 'uzqr' | null
  splitAmounts?: { cash: number; card: number; uzqr: number } | null
  fiscalCheckout?: FiscalCheckoutReference
  onSaveFiscalCheckout?: (reference: FiscalCheckoutReference) => Promise<void>
  validate: () => boolean
  onLockChange?: (locked: boolean) => void
  onComplete: (fiscalData: FiscalData) => void
  children: (actions: FiscalCheckoutActions) => ReactNode
}

export default function CheckReceipt({
  items, tableName, guestCount, staffName, staffId, userRole, shiftNumber = '001', servicePercent,
  discountType, discountPercent, discountAmount, selectedMethod, splitAmounts,
  fiscalCheckout, onSaveFiscalCheckout, validate, onLockChange, onComplete, children,
}: CheckReceiptProps) {
  const t = useT()
  const methodLabel: Record<string, string> = {
    cash: t('Наличной', 'Naqd', 'Cash'),
    card: t('Карта', 'Karta', 'Card'),
    click: 'UzQR',
    uzqr: 'UzQR',
  }
  const ROLE_LABELS: Record<string, string> = { waiter: t('Официант', 'Ofitsiant', 'Waiter'), cashier: t('Кассир', 'Kassir', 'Cashier'), admin: t('Администратор', 'Administrator', 'Administrator') }
  const [notice, setNotice] = useState<{ message: string; tone: 'success' | 'error' } | null>(null)
  const [busy, setBusy] = useState(false)
  const [job, setJob] = useState<PrintJob | null>(null)
  const [issued, setIssued] = useState(false)
  const [canRetryPrint, setCanRetryPrint] = useState(false)
  const inProgress = useRef(false)
  const issuedReceipt = useRef<FiscalData | null>(null)
  const printableReceipt = useRef<FiscalReceiptData | null>(null)
  const checkoutRef = useRef<FiscalCheckoutReference | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(toastTimer.current), [])

  async function checkInternet(): Promise<boolean> {
    try {
      const res = await fetch('/api/internet-check')
      if (!res.ok) return false
      const data = await res.json()
      return data.ok !== false
    } catch {
      return false
    }
  }

  async function getLocation(): Promise<{ latitude: string; longitude: string } | null> {
    const cached = dataStore.getItem('pos_v2_location')
    if (cached) try { return JSON.parse(cached) } catch {}
    if ('geolocation' in navigator) {
      try {
        const pos = await new Promise<GeolocationPosition>((res, rej) =>
          navigator.geolocation.getCurrentPosition(res, rej, { timeout: 10000, enableHighAccuracy: false })
        )
        const loc = { latitude: String(pos.coords.latitude), longitude: String(pos.coords.longitude) }
        dataStore.setItem('pos_v2_location', JSON.stringify(loc))
        return loc
      } catch {}
    }
    try {
      const res = await fetch('https://ipapi.co/json/')
      if (res.ok) {
        const data = await res.json()
        if (data.latitude && data.longitude) {
          const loc = { latitude: String(data.latitude), longitude: String(data.longitude) }
          dataStore.setItem('pos_v2_location', JSON.stringify(loc))
          return loc
        }
      }
    } catch {}
    return null
  }

  async function probeFiscalModule() {
    let connected = false
    let factoryId = ''
    let terminalId = ''
    let description = ''
    try {
      const data = await fiscalDriveApi.listFiscalDrives()
      let list = Array.isArray(data) ? data : (Array.isArray((data as any)?.data) ? (data as any).data : [])

      if (list.length > 0) {
        const fm = list[0]
        factoryId = fm.FactoryID || fm.factoryId || ''
        try {
          const info = await fiscalDriveApi.getFiscalMemoryInfo(factoryId)
          const i = info?.data || info || {}
          terminalId = i.TerminalID || i.terminalId || i.terminal_id || ''
        } catch {}
        connected = true
        description = fm.Description || fm.description || ''
      }
    } catch {}
    return { connected, factoryId, terminalId, description }
  }

  const totalSum = items.reduce((s, i) => s + i.total, 0)
  const serviceAmount = Math.round(totalSum * servicePercent / 100)
  const discountValue = discountType === 'percent'
    ? Math.round(totalSum * discountPercent / 100)
    : discountAmount
  const qqsBase = totalSum + serviceAmount - discountValue
  const qqsAmount = Math.round(receiptVat(items, serviceAmount, discountValue))
  const итого = qqsBase

  function notify(message: string, tone: 'success' | 'error' = 'error') {
    clearTimeout(toastTimer.current)
    setNotice({ message, tone })
    toastTimer.current = setTimeout(() => setNotice(null), 3500)
  }

  function finishAttempt() {
    setJob(null)
    setBusy(false)
    inProgress.current = false
    if (!issuedReceipt.current) onLockChange?.(false)
  }

  function buildFiscalPayload(loc: { latitude: string; longitude: string } | null): any {
    const taxes = receiptVatItems(items, serviceAmount, discountValue)
    const fdItems: any[] = []
    const cabinetProducts: any[] = []
    let stockGoods: any[] = []
    try { stockGoods = JSON.parse(dataStore.getItem('pos_v2_stock_goods') || '[]') } catch {}
    const receiptId = checkoutRef.current?.receiptId || ''
    items.forEach((i, itemIndex) => {
      const tax = taxes[itemIndex]
      const base = {
        Name: i.menuItem.name.slice(0, 72),
        VATPercent: tax.vatPercent,
        SPIC: i.menuItem.mxik || '09901001001000000',
        PackageCode: String(i.menuItem.unitCode || '0'),
        Units: Number(i.menuItem.unitCode) || 1,
        Other: 0,
        OwnerType: 0,
      }
      const codes = i.menuItem.draft && i.draftMarkPaid ? [] : i.markCodes || []
      const stockGood = stockGoods.find(g => g.id === i.menuItem.goodsId)
        || stockGoods.find(g => g.mxik === i.menuItem.mxik)
      const cabinetBase = {
        productId: Number(stockGood?.cabinetId || 0),
        productName: i.menuItem.name,
        mxikCode: i.menuItem.mxik || base.SPIC,
        packageCode: String(i.menuItem.unitCode || stockGood?.unitCode || ''),
        packageName: i.menuItem.unit || stockGood?.unit || '',
        perAmount: 1,
      }
      const sumPrice = tax.grossTiyin
      const sumVat = tax.vatTiyin
      const sumDisc = tax.discountTiyin
      if (codes.length <= 1) {
        const fdItem = {
          ...base,
          Amount: Math.round(i.quantity * 1000),
          Price: sumPrice,
          VAT: sumVat,
          Discount: sumDisc,
          ...(codes.length === 1 ? { label: codes[0] } : {}),
        }
        fdItems.push(fdItem)
        cabinetProducts.push({
          ...cabinetBase,
          id: `${receiptId}-${fdItems.length}`,
          amount: i.quantity,
          salePrice: Math.round(i.unitPrice * 100),
          totalPrice: sumPrice,
          discountSum: sumDisc,
          vatSum: sumVat,
          label: codes[0] || undefined,
        })
      } else {
        let remPrice = sumPrice
        let remVat = sumVat
        let remDisc = sumDisc
        let remAmount = Math.round(i.quantity * 1000)
        codes.forEach((code, idx) => {
          const left = codes.length - idx
          const p = Math.floor(remPrice / left)
          const v = Math.floor(remVat / left)
          const d = Math.floor(remDisc / left)
          const a = Math.floor(remAmount / left)
          fdItems.push({ ...base, Amount: a, Price: p, VAT: v, Discount: d, label: code })
          cabinetProducts.push({
            ...cabinetBase,
            id: `${receiptId}-${fdItems.length}`,
            amount: a / 1000,
            salePrice: Math.round(i.unitPrice * 100),
            totalPrice: p,
            discountSum: d,
            vatSum: v,
            label: code,
          })
          remPrice -= p
          remVat -= v
          remDisc -= d
          remAmount -= a
        })
      }
    })
    const receivedCash = Math.round((splitAmounts?.cash ?? (selectedMethod === 'cash' ? итого : 0)) * 100)
    // Fiscal protocol knows only cash/card: UzQR folds into the card sum.
    const receivedCard = Math.round((splitAmounts ? splitAmounts.card + splitAmounts.uzqr : selectedMethod === 'cash' ? 0 : итого) * 100)
    return {
      Time: formatFiscalTime(),
      ReceivedCash: receivedCash,
      ReceivedCard: receivedCard,
      PaymentType: receivedCash > 0 && receivedCard > 0 ? 4 : receivedCash > 0 ? 1 : 2,
      Type: 0,
      Operation: 0,
      Items: fdItems,
      ExtraInfo: {
        TIN: getCompanyTin().trim(),
        ...(loc || {}),
      },
      Location: loc ? { latitude: Number(loc.latitude), longitude: Number(loc.longitude) } : undefined,
      _receiptId: receiptId,
      _cashier: staffName,
      _userId: staffId || 1,
      _companyId: Number(dataStore.getItem('pos_v2_cabinet_company_id') || 0),
      _shiftId: `SHIFT-${shiftNumber}-${staffId}`,
      _receiptTypeId: 0,
      _operationTypeId: 0,
      _cabinetProducts: cabinetProducts,
      _vatIncludedAfterDiscount: true,
    }
  }

  async function handleFiscalIssue() {
    const retryReceipt = canRetryPrint ? printableReceipt.current : null
    if (inProgress.current || (issuedReceipt.current ? !retryReceipt : !validate())) return
    inProgress.current = true
    setBusy(true)
    if (!retryReceipt) onLockChange?.(true)
    let started = false
    try {
      const printer = await resolveLogicalPrinter('receipt')
      if (!printer) { notify(tr('Подключите принтер в настройках', 'Sozlamalarda printerni ulang', 'Connect a printer in Settings')); return }
      if (retryReceipt) {
        setJob({ printer, receipt: retryReceipt })
        started = true
        return
      }
      await fetchAndStoreCompanyData().catch(() => null)

      const tin = getCompanyTin().trim()
      if (!/^\d{9}$/.test(tin)) {
        notify(tr('Укажите ИНН (9 цифр) в настройках → Данные организации', 'Sozlamalarda INN (9 raqam) ko\'rsating → Tashkilot ma\'lumotlari', 'Specify TIN (9 digits) in Settings → Organization details'))
        return
      }

      const fm = await probeFiscalModule()
      if (!fm.connected || !fm.factoryId) {
        notify(tr('Подключите фискальный модуль', 'Fiskal modulni ulang', 'Connect fiscal module'))
        return
      }

      const online = isNativeMobile() || await checkInternet()
      if (!online) {
        notify(tr('Нет подключения к интернету', 'Internetga ulanish yo\'q', 'No internet connection'))
        return
      }

      const shiftOpen = dataStore.getItem('pos_v2_shift_open') === 'true'
      if (!shiftOpen && !fiscalCheckout) { notify(tr('Сначала откройте смену в Фискальном модуле', 'Avval Fiskal modulda smenani oching', 'Please open a shift in the fiscal module first')); return }
      if (!checkoutRef.current) {
        const orderNum = fiscalCheckout?.orderNum || getNextOrderNumber()
        const receiptId = fiscalCheckout?.receiptId || newUuid()
        checkoutRef.current = { orderNum, receiptId }
      }
      await onSaveFiscalCheckout?.(checkoutRef.current)
      setJob({ orderNum: checkoutRef.current.orderNum, factoryId: fm.factoryId, terminalId: fm.terminalId, printer })
      started = true
    } catch (error) {
      notify(error instanceof Error ? error.message : t('Не удалось подготовить чек', 'Chek tayyorlanmadi', 'Could not prepare receipt'))
    } finally {
      if (!started) finishAttempt()
    }
  }

  async function fiscalPrintTask(print: NonNullable<typeof job>) {
    const { printer } = print
    const paperSize: PaperSize = (dataStore.getItem(PAPER_KEY) as PaperSize) || '58'
    if ('receipt' in print) {
      await printFiscalReceipt(printer, print.receipt, paperSize)
      return
    }
    const { orderNum, factoryId: fmFactoryId, terminalId: fmTerminalId } = print
    const orgStir = getCompanyTin()
    const orgName = getCompanyName()
    const orgAddress = getCompanyAddress()
    const orgPhone = getCompanyPhone()

    const loc = await getLocation()
    const payload = buildFiscalPayload(loc)
    const regData = isNativeMobile() ? await registerNativeReceipt(payload) : await registerDesktopReceipt(fmFactoryId, payload)
    if (!regData?.fiscalSign && !(Number(regData?.receiptSeq) > 0)) {
      throw new Error(t('Фискальный модуль не подтвердил выдачу чека', 'Fiskal modul chekni tasdiqlamadi', 'The fiscal module did not confirm the receipt'))
    }

    const fd: FiscalData = {
      fiscalSign: regData.fiscalSign || '',
      qrCodeUrl: regData.qrCodeUrl || '',
      terminalId: regData.terminalId || fmTerminalId,
      receiptSeq: regData.receiptSeq || 0,
      receiptId: regData.receiptId || payload._receiptId || '',
      locId: regData.locId || '',
      factoryId: fmFactoryId,
      ofdStatus: 'pending',
      dateTime: regData.dateTime,
    }
    issuedReceipt.current = fd
    setIssued(true)
    const printData: FiscalReceiptData = {
      orgName: orgName || '—', orgAddress: orgAddress || '', orgPhone: orgPhone || '', orgStir: orgStir || '—',
      ...fiscalReceiptDateTime(fd.dateTime, locale()), orderNum,
      tableLabel: tableName, guestCount, staffName, roleLabel: ROLE_LABELS[userRole] || userRole, shiftNumber,
      items: snapshotOrderItems(items, serviceAmount, discountValue),
      totalSum, serviceAmount, servicePercent, discountValue, qqsAmount, итого,
      selectedMethod: selectedMethod ? methodLabel[selectedMethod] : t('Не выбран', 'Tanlanmagan', 'Not selected'),
      splitAmounts, fmTerminalId: fd.terminalId || fmTerminalId, fiscalSign: fd.fiscalSign, qrCodeUrl: fd.qrCodeUrl,
    }
    printableReceipt.current = printData
    let ofdStat: 'synced' | 'pending' = 'pending'
    try {
      const syncRes = await runFullOfdSync(fmFactoryId)
      if (syncRes.totalRemaining === 0) {
        ofdStat = 'synced'
      }
    } catch {}

    const cabinetPayload = buildCabinetReceiptPayload(payload, { ...regData, terminalId: fd.terminalId }, fmFactoryId, regData.txId)
    fd.receiptId = cabinetPayload.id
    try {
      await sendCabinetReceipt(cabinetPayload)
    } catch (error) {
      queueCabinetReceipt(cabinetPayload, error)
    }

    fd.ofdStatus = ofdStat
    dataStore.setItem('pos_v2_last_fiscal', JSON.stringify(fd))

    await printFiscalReceipt(printer, printData, paperSize)
  }

  function handleCompletePayment() {
    if (inProgress.current) return
    const receipt = issuedReceipt.current
    if (!receipt) {
      notify(t('Сначала распечатайте счёт', 'Avval hisobni chop eting', 'Print the bill first'))
      return
    }
    inProgress.current = true
    try {
      onComplete(receipt)
      onLockChange?.(false)
    } catch (error) {
      inProgress.current = false
      notify(error instanceof Error ? error.message : t('Не удалось завершить оплату', 'To‘lov yakunlanmadi', 'Could not complete payment'))
    }
  }

  return <>
    {children({ issue: () => void handleFiscalIssue(), complete: handleCompletePayment, busy, issued, canRetryPrint })}
    {job && <PrintLoadingModal
      task={() => fiscalPrintTask(job)}
      onError={error => {
        finishAttempt()
        setCanRetryPrint(!!printableReceipt.current)
        const message = error instanceof Error ? error.message : String(error)
        notify(issuedReceipt.current
          ? t('Чек зарегистрирован. Ошибка печати: ', 'Chek ro‘yxatdan o‘tdi. Chop etish xatosi: ', 'Receipt registered. Print error: ') + message
          : t('Не удалось зарегистрировать чек: ', 'Chek ro‘yxatdan o‘tmadi: ', 'Could not register receipt: ') + message)
      }}
      onComplete={() => {
        finishAttempt()
        setCanRetryPrint(false)
        notify(t('Чек распечатан', 'Chek chop etildi', 'Receipt printed'), 'success')
      }}
    />}
    {notice && <PosToast message={notice.message} tone={notice.tone} />}
  </>
}
