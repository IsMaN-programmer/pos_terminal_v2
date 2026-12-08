import type { TerminalStaff } from '../data/types'

export function staffHeaders(staff: TerminalStaff): Record<string, string> {
  return { 'X-POS-Staff-Id': String(staff.id), 'X-POS-Staff-Pin': staff.pin }
}
