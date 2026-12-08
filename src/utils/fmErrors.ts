import { tr } from '../i18n'

// Human-readable translations of fiscal-module errors, so cashiers
// understand what happened (same idea as posvk_mobile fm_sw_messages).

function errText(err: unknown): string {
  if (typeof err === 'string') return err
  if (err instanceof Error) return `${err.message} ${(err as any)?.cause ? String((err as any).cause) : ''}`
  try {
    const s = JSON.stringify(err)
    return s === '{}' ? String(err) : s
  } catch {
    return String(err)
  }
}

/**
 * Returns a friendly message when the error means "a different fiscal
 * module is plugged in" (applet select fails with SW 6A82 =
 * SW_FILE_NOT_FOUND), otherwise null (caller shows the raw error).
 */
export function fmUserMessage(err: unknown): string | null {
  const text = errText(err)
  if (/6A82|SW_FILE_NOT_FOUND|applet select error/i.test(text)) {
    return tr(
      'Подключён другой фискальный модуль. Проверьте ФМ и попробуйте снова.',
      'Boshqa fiskal modul ulangan. FM ni tekshiring va qayta urinib ko‘ring.',
      'A different fiscal module is connected. Check the FM and try again.',
    )
  }
  return null
}

export function fiscalReceiptError(code: string | undefined, reason: string) {
  const message = fmUserMessage(reason)
  if (message) return message
  if (code === 'FISCAL_TIME_SYNC_FAILED') {
    return tr('Не удалось синхронизировать время ФМ с сервером ОФД. Проверьте связь с ОФД и повторите операцию.',
      'FM vaqtini OFD serveri bilan sinxronlab bo‘lmadi. Aloqani tekshirib, qayta urinib ko‘ring.',
      'Could not synchronize the fiscal module clock with the OFD server. Check the OFD connection and retry.')
  }
  if (code === 'FISCAL_TIME_SYNC_REQUIRED' || /DATETIME_SYNC_WITH_SERVER|\b(?:0x)?9091\b/i.test(reason)) {
    return tr('ФМ требует синхронизации времени с сервером ОФД (9091).',
      'FM vaqtini OFD serveri bilan sinxronlash kerak (9091).',
      'The fiscal module needs to synchronize its clock with the OFD server (9091).')
  }
  switch (code) {
    case 'FISCAL_SHIFT_CLOSED':
      return tr('Откройте фискальную смену во вкладке «ФМ».', '«FM» bo‘limida fiskal smenani oching.', 'Open the fiscal shift in the FM tab.')
    case 'FISCAL_TIME_PAST':
    case 'FISCAL_TIME_FUTURE':
      return tr('ФМ отклонил дату и время чека. Проверьте дату, время и часовой пояс кассы.',
        'FM chek sanasi va vaqtini rad etdi. Kassaning sanasi, vaqti va vaqt mintaqasini tekshiring.',
        'The fiscal module rejected the receipt time. Check the register date, time and time zone.')
    case 'FISCAL_CONNECTION':
      return tr('Связь с фискальным модулем прервалась. Проверьте подключение и повторите операцию.',
        'Fiskal modul bilan aloqa uzildi. Ulanishni tekshirib, qayta urinib ko‘ring.',
        'Connection to the fiscal module was interrupted. Check the connection and retry.')
    case 'FISCAL_RECEIPT_CHANGED':
      return tr('Параметры оплаты изменились после отправки чека в ФМ. Верните исходные параметры и повторите.',
        'Chek FMga yuborilgandan keyin to‘lov parametrlari o‘zgargan. Avvalgi parametrlarni tiklab, qayta urinib ko‘ring.',
        'Payment details changed after the receipt was sent. Restore the original payment details and retry.')
    default:
      return reason
  }
}
