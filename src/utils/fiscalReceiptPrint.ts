import QRCode from 'qrcode'
import { parseFiscalTime } from '../../backend/server/fiscalClock.js'
import { formatFiscalReceipt, printText } from './printService'
import { buildFiscalReceiptHtml, printReceiptHtml, type FiscalReceiptData, type PaperSize } from './receiptHtml'

export function fiscalReceiptDateTime(value: string | undefined, language: string) {
  const date = new Date(parseFiscalTime(value) ?? Date.now())
  const timeZone = 'Asia/Tashkent'
  return {
    dateStr: date.toLocaleDateString(language, { timeZone, day: '2-digit', month: '2-digit', year: 'numeric' }),
    timeStr: date.toLocaleTimeString(language, { timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }),
  }
}

export async function printFiscalReceipt(printer: string, data: FiscalReceiptData, paperSize: PaperSize): Promise<void> {
  let qrImage = ''
  if (data.qrCodeUrl) {
    try { qrImage = await QRCode.toDataURL(data.qrCodeUrl, { width: 480, margin: 1, errorCorrectionLevel: 'M' }) }
    catch { /* Text mode still includes the receipt verification URL. */ }
  }
  try {
    await printReceiptHtml(printer, buildFiscalReceiptHtml(data, qrImage), paperSize, 'receipt')
  } catch {
    await printText(printer, formatFiscalReceipt(data, paperSize), 'receipt')
  }
}
