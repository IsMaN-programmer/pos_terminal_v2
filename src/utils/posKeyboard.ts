import { isNativeMobile } from '../services/capacitor'

const KEYBOARD_MODE_KEY = 'pos_v2_keyboard_mode'
export type PosKeyboardMode = 'touch' | 'always' | 'off'

export function getPosKeyboardMode(): PosKeyboardMode {
  const mode = localStorage.getItem(KEYBOARD_MODE_KEY)
  return mode === 'always' || mode === 'off' ? mode : 'touch'
}

export function setPosKeyboardMode(mode: PosKeyboardMode) {
  localStorage.setItem(KEYBOARD_MODE_KEY, mode)
}

export function hasPosKeyboard() {
  return !isNativeMobile()
}
