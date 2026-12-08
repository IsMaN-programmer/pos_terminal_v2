import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { getLang, useT } from '../i18n'
import { getPosKeyboardMode, hasPosKeyboard } from '../utils/posKeyboard'

type TextField = HTMLInputElement | HTMLTextAreaElement
type FieldMode = 'text' | 'numeric' | 'decimal' | 'tel'
type KeyboardTarget = { field: TextField; inputMode: string | null; mode: FieldMode }

const TEXT_TYPES = new Set(['text', 'search', 'email', 'password', 'url', 'number', 'tel'])
const LATIN = [
  ['qwertyuiop', '1234567890'],
  ['asdfghjkl', "@#$&*()'\""],
  ['zxcvbnm,.', '%-+=/;:!?'],
]
const CYRILLIC = [
  ['йцукенгшщзхъ', '1234567890«»'],
  ['фывапролджэё', '@#$&*()\'":;?'],
  ['ячсмитьбю,.', '%-+=/;:€₽!?'],
]
const SYMBOLS = ['1234567890', '@#$&*()\'"‘', '%-+=/;:!?,.']
const ARROW = { left: 'm10 6-6 6 6 6m-6-6h16', right: 'm14 6 6 6-6 6M4 12h16' }
const GLYPHS = {
  ...ARROW,
  tab: 'M3 12h15m-6-6 6 6-6 6M21 5v14',
  caps: 'M3 12 12 4l9 8h-5v4H8v-4H3zm5 8h8',
  shift: 'M3 12 12 4l9 8h-5v7H8v-7H3z',
  backspace: 'M21 6H9l-6 6 6 6h12V6zm-9 3 6 6m0-6-6 6',
  enter: 'M20 5v8H4m6-6-6 6 6 6',
  language: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18Z',
  hide: 'M3 4h18v12H3zm3 4h.1M9 8h.1M12 8h.1M15 8h.1M18 8h.1M7 12h10m-8 7 3 2 3-2',
}

function KeyIcon({ name }: { name: keyof typeof GLYPHS }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={GLYPHS[name]} /></svg>
}

function textField(source: EventTarget | null): TextField | null {
  if (!(source instanceof Element)) return null
  const field = source instanceof HTMLInputElement || source instanceof HTMLTextAreaElement
    ? source
    : source.closest('button, a, select') ? null : source.closest('label')?.control
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return null
  if (field instanceof HTMLInputElement && !TEXT_TYPES.has(field.type)) return null
  if (field.matches(':disabled') || field.readOnly || field.dataset.keyboard === 'off' || field.closest('[inert]')) return null
  if (!field.closest('.layout, .login-overlay, .modal-overlay') || !field.getClientRects().length) return null
  return field
}

function fieldMode(field: TextField): FieldMode {
  const mode = field.inputMode
  if (mode === 'numeric' || mode === 'decimal' || mode === 'tel') return mode
  if (field instanceof HTMLInputElement) {
    if (field.type === 'tel') return 'tel'
    if (field.type === 'number') return 'decimal'
  }
  return 'text'
}

function editField(field: TextField, text: string | null) {
  // Number inputs have no selection API. Chromium's editing commands preserve
  // their caret and in-progress decimal value as a physical keyboard would.
  if (field instanceof HTMLInputElement && field.type === 'number' &&
      document.execCommand(text === null ? 'delete' : 'insertText', false, text ?? '')) return

  const selectionStart = field.selectionStart
  const start = selectionStart ?? field.value.length
  const end = field.selectionEnd ?? start
  const previousCharacter = text === null && start === end ? field.value.slice(0, start).match(/.$/su)?.[0] : undefined
  const from = start - (previousCharacter?.length ?? 0)
  const value = field.value.slice(0, from) + (text ?? '') + field.value.slice(end)
  if (value === field.value || (field.maxLength >= 0 && value.length > field.maxLength)) return
  if (field instanceof HTMLInputElement && field.type === 'number' && value && !Number.isFinite(Number(value))) return
  const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(field, value)
  if (selectionStart !== null) {
    const caret = from + (text?.length ?? 0)
    field.setSelectionRange(caret, caret)
  }
  field.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: text === null ? 'deleteContentBackward' : 'insertText' }))
}

const inKeyboard = (element: EventTarget | null) => element instanceof Element && !!element.closest('.pos-keyboard')

export default function TouchKeyboard() {
  const t = useT()
  const [target, setTarget] = useState<KeyboardTarget | null>(null)
  const active = useRef<KeyboardTarget | null>(null)
  const panel = useRef<HTMLElement>(null)
  const [cyrillic, setCyrillic] = useState(false)
  const [caps, setCaps] = useState(false)
  const [shift, setShift] = useState(false)
  const [symbols, setSymbols] = useState(false)

  const restoreField = useCallback(() => {
    const current = active.current
    if (!current) return
    if (current.inputMode === null) current.field.removeAttribute('inputmode')
    else current.field.setAttribute('inputmode', current.inputMode)
    active.current = null
  }, [])

  const close = useCallback(() => {
    restoreField()
    setTarget(null)
  }, [restoreField])

  const open = useCallback((field: TextField) => {
    if (active.current?.field === field) return
    if (!active.current) setCyrillic(getLang() === 'ru')
    restoreField()
    const next = { field, inputMode: field.getAttribute('inputmode'), mode: fieldMode(field) }
    active.current = next
    field.inputMode = 'none'
    setCaps(false)
    setShift(false)
    setSymbols(false)
    setTarget(next)
  }, [restoreField])

  useEffect(() => {
    if (!hasPosKeyboard()) return
    let pressed: TextField | null = null
    const onPointerDown = (event: PointerEvent) => {
      pressed = null
      const mode = getPosKeyboardMode()
      if (event.button === 0 && mode !== 'off' &&
          (mode === 'always' || event.pointerType === 'touch' || event.pointerType === 'pen')) {
        pressed = textField(event.target)
      }
    }
    const clearPress = () => { pressed = null }
    const onFocus = (event: FocusEvent) => {
      if (inKeyboard(event.target)) return
      const field = textField(event.target)
      if (field && (pressed === field || getPosKeyboardMode() === 'always')) open(field)
      else if (active.current && active.current.field !== field) close()
    }
    const onBlur = (event: FocusEvent) => {
      if (active.current?.field === event.target && !inKeyboard(event.relatedTarget)) close()
    }
    const onClick = (event: MouseEvent) => {
      if (inKeyboard(event.target)) return
      const field = textField(event.target)
      if (field && (pressed === field || getPosKeyboardMode() === 'always')) open(field)
      else if (active.current && active.current.field !== field) close()
      clearPress()
    }
    const onKey = (event: KeyboardEvent) => {
      const field = active.current?.field
      if (!event.isTrusted || !field || event.target !== field) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        close()
      } else if (event.key.length === 1 || ['Backspace', 'Delete', 'Enter'].includes(event.key)) {
        close()
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('pointercancel', clearPress, true)
    document.addEventListener('focusin', onFocus, true)
    document.addEventListener('focusout', onBlur, true)
    document.addEventListener('click', onClick, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('pointercancel', clearPress, true)
      document.removeEventListener('focusin', onFocus, true)
      document.removeEventListener('focusout', onBlur, true)
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('keydown', onKey, true)
      restoreField()
    }
  }, [close, open, restoreField])

  const dialog = target?.field.closest<HTMLDialogElement>('dialog[open]') ?? null
  const usePopover = !!dialog && typeof HTMLElement.prototype.showPopover === 'function'
  useLayoutEffect(() => {
    if (!target) return
    document.documentElement.classList.add('pos-keyboard-open')
    if (usePopover && panel.current && !panel.current.matches(':popover-open')) panel.current.showPopover()
    target.field.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const observer = new MutationObserver(() => {
      if (active.current === target && !textField(target.field)) close()
    })
    observer.observe(document.body, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: ['data-keyboard', 'disabled', 'hidden', 'inert', 'open', 'readonly'],
    })
    return () => {
      observer.disconnect()
      document.documentElement.classList.remove('pos-keyboard-open')
    }
  }, [target, usePopover, close])

  if (!target) return null
  const { field, mode } = target
  const numeric = mode !== 'text'
  const rows = cyrillic ? CYRILLIC : LATIN

  function write(text: string | null) {
    if (!textField(field)) { close(); return }
    if (document.activeElement !== field) field.focus({ preventScroll: true })
    editField(field, text)
    if (text && shift) setShift(false)
  }

  function caret(direction: -1 | 1) {
    const { selectionStart, selectionEnd } = field
    if (selectionStart === null || selectionEnd === null) return
    const index = selectionStart === selectionEnd
      ? Math.max(0, Math.min(field.value.length, selectionStart + direction))
      : direction < 0 ? selectionStart : selectionEnd
    field.setSelectionRange(index, index)
  }

  function nextField() {
    const scope = field.form ?? field.closest('dialog, .modal-content, .login-overlay, .layout')
    const fields = Array.from(scope?.querySelectorAll('input, textarea') ?? []).filter(textField)
    const next = textField(fields[fields.indexOf(field) + 1])
    if (next) {
      next.focus()
      open(next)
    } else close()
  }

  function submit() {
    if (field instanceof HTMLTextAreaElement) { write('\n'); return }
    const submitForm = field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }))
    close()
    if (submitForm) field.form?.requestSubmit()
  }

  const control = (icon: keyof typeof GLYPHS, label: string, onClick: () => void, modifier = '', pressed?: boolean) =>
    <button type="button" className={`pos-keyboard-key pos-keyboard-control ${modifier}`} aria-label={label} aria-pressed={pressed} onClick={onClick}><KeyIcon name={icon} /></button>
  const letters = (chars: string, hints = '') => [...chars].map((letter, index) => {
    const value = !symbols && caps !== shift ? letter.toUpperCase() : letter
    return <button type="button" className="pos-keyboard-key" key={letter} onClick={() => write(value)}>
      {hints[index] && <small aria-hidden="true">{hints[index]}</small>}
      <span>{value}</span>
    </button>
  })
  const tab = control('tab', t('Следующее поле', 'Keyingi maydon', 'Next field'), nextField)
  const backspace = control('backspace', t('Удалить символ', 'Belgini o‘chirish', 'Backspace'), () => write(null))
  const enter = control('enter', t('Ввод', 'Kiritish', 'Enter'), submit, 'pos-keyboard-enter')
  const hide = control('hide', t('Закрыть клавиатуру', 'Klaviaturani yopish', 'Close keyboard'), close, 'pos-keyboard-hide')
  const shiftKey = () => control('shift', 'Shift', () => setShift(!shift), 'pos-keyboard-shift', shift)

  return createPortal(
    <section ref={panel} popover={usePopover ? 'manual' : undefined} className={`pos-keyboard${numeric ? ' pos-keyboard-numeric' : ''}`} aria-label={t('Экранная клавиатура', 'Ekran klaviaturasi', 'On-screen keyboard')} onPointerDown={event => event.preventDefault()}>
      {numeric ? <>
        <div className="pos-keyboard-row">{letters('123')}{backspace}</div>
        <div className="pos-keyboard-row">{letters('456')}{tab}</div>
        <div className="pos-keyboard-row">{letters('789')}{enter}</div>
        <div className="pos-keyboard-row">
          {mode === 'tel' && letters('+')}
          {letters(mode === 'decimal' ? '0.' : '0')}
          {hide}
        </div>
      </> : <>
        <div className="pos-keyboard-row">{tab}{letters(symbols ? SYMBOLS[0] : rows[0][0], symbols ? '' : rows[0][1])}{backspace}</div>
        <div className="pos-keyboard-row">
          {control('caps', 'Caps Lock', () => setCaps(!caps), 'pos-keyboard-caps', caps)}
          {letters(symbols ? SYMBOLS[1] : rows[1][0], symbols ? '' : rows[1][1])}{enter}
        </div>
        <div className="pos-keyboard-row">{shiftKey()}{letters(symbols ? SYMBOLS[2] : rows[2][0], symbols ? '' : rows[2][1])}{shiftKey()}</div>
        <div className="pos-keyboard-row pos-keyboard-bottom">
          {control('left', t('Курсор влево', 'Kursor chapga', 'Move caret left'), () => caret(-1))}
          <button type="button" className="pos-keyboard-key pos-keyboard-symbols" onClick={() => setSymbols(!symbols)} aria-pressed={symbols}>{symbols ? (cyrillic ? 'АБВ' : 'ABC') : '.?123'}</button>
          {control('right', t('Курсор вправо', 'Kursor o‘ngga', 'Move caret right'), () => caret(1))}
          <button type="button" className="pos-keyboard-key pos-space-key" aria-label={t('Пробел', 'Bo‘sh joy', 'Space')} onClick={() => write(' ')} />
          {control('language', t('Сменить раскладку', 'Klaviatura tilini almashtirish', 'Switch keyboard layout'), () => { setCyrillic(!cyrillic); setSymbols(false) })}
          {hide}
        </div>
      </>}
    </section>,
    dialog ?? document.body,
  )
}
