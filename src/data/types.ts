export type TableStatus = 'free' | 'occupied' | 'ordered' | 'payment_pending' | 'reserved'

export interface Table {
  id: number
  name: string
  zone: string
  seats: number
  status: TableStatus
  guests?: number
  total?: number
  items?: number
  time?: string
}

export interface MenuItem {
  id: number
  name: string
  price: number
  vatPercent?: number
  category: string
  unit?: string
  unitCode?: string
  photo?: string
  mxik?: string
  mxikName?: string
  mxikMarking?: boolean
  goodsId?: number
  draft?: boolean
  draftLiters?: number
  available?: boolean
}

export interface DishBinding {
  id: number
  name: string
  count: number
}

export interface OrderItem {
  id: number
  menuItem: MenuItem
  quantity: number
  unitPrice: number
  total: number
  comment?: string
  markCodes?: string[]
  draftContainerVersion?: number
  draftMarkPaid?: boolean
  dishBindings?: DishBinding[]
  modifierMode?: 'general' | 'dish'
  savedDishBindings?: DishBinding[]
  printerId?: string
}
export interface Order {
  id: string
  tableId: number
  tableName: string
  items: OrderItem[]
  guestCount: number
  timestamp: string
  status: 'active' | 'sent' | 'preparing' | 'ready' | 'paid' | 'cancelled'
  total: number
  comment?: string
}

export interface TableOrderData {
  items: OrderItem[]
  comment: string
  tags: string[]
  modifiers: string[]
  guestCount: number
  openTime?: string
  waiterId?: number
  waiterName?: string
  cashierId?: number
  kitchenOrderId?: string
  deliveredQuantities?: Record<number, number>
  kitchenDeliveredQuantities?: Record<number, number>
  billOrderNum?: number
  billPrintedAt?: string
  fiscalCheckout?: FiscalCheckoutReference
}

export interface FiscalCheckoutReference {
  receiptId: string
  orderNum: number
}

export interface TableBookingData {
  date: string
  time: string
  name: string
  phone: string
  guestCount: number
}

export interface KitchenItem {
  id: number
  menuItemId?: number
  name: string
  quantity: number
  unitPrice: number
  total: number
  status: 'sent' | 'preparing' | 'ready' | 'waiting'
  sub?: boolean
  rest?: boolean
  printerId?: string
}

export type KitchenTicketStatus = 'sent' | 'preparing' | 'ready'

export interface KitchenTicketItem {
  id: number
  menuItemId?: number
  printerId?: string
  name: string
  quantity: number
  comment?: string
  sub?: boolean
}

export interface KitchenTicket {
  id: string
  orderId: string
  tableName: string
  zone: string
  orderNumber?: number
  comment: string
  tags: string[]
  modifiers: string[]
  items: KitchenTicketItem[]
  status: KitchenTicketStatus
  createdAt: string
  sender?: { id: number; name: string; role: 'waiter' | 'cashier' }
}

export interface ServiceCall {
  id: number
  type: string
  icon: string
  tableId: number
  tableName: string
  time: string
  status: 'new' | 'in_progress' | 'done'
}

export interface StaffMember {
  id: number
  name: string
  pin: string
  role: string
  position?: string
  staffId?: string
  rating?: number
}

export type TerminalStaff = Pick<StaffMember, 'id' | 'name' | 'pin' | 'role'> & { phone?: string }

export interface ShiftInfo {
  startTime: string
  endTime?: string
  totalSales: number
  tablesServed: number
}

export interface Notification {
  id: number
  category: string
  message: string
  time: string
  color: 'green' | 'blue' | 'orange' | 'red'
}

export type Screen =
  | 'tables'
  | 'menu'
  | 'order'
  | 'kitchen'
  | 'kitchen_display'
  | 'orders'
  | 'history'
  | 'payment'
  | 'cashier_payment'
  | 'profile'
  | 'admin_dashboard'
  | 'admin_branches'
  | 'admin_tables'
  | 'admin_roles'
  | 'admin_history'
  | 'admin_menu'
  | 'admin_ingredients'
  | 'admin_settings'
  | 'admin_modifiers'
  | 'admin_shift'
  | 'admin_support'
  | 'admin_usage'
  | 'admin_salary'
  | 'fiscal_module'
  | 'z_reports'

export interface HistoryEntry {
  id: string
  tableId: number
  tableName: string
  zone: string
  timestamp: string
  itemCount: number
  total: number
  status: 'sent' | 'paid' | 'cancelled'
  paymentMethod?: 'cash' | 'card' | 'click' | 'uzqr' | 'split'
  cashPaymentSum?: number
  cardPaymentSum?: number
  uzqrPaymentSum?: number
  uzqrPayId?: string
  createdByRole?: string
  createdByName?: string
  createdById?: number
  waiterId?: number
  waiterName?: string
  guestCount?: number
  shiftNumber?: string
  items?: { id: number; name: string; quantity: number; unitPrice: number; total: number; mxik?: string; photo?: string; markCodes?: string[]; goodsId?: number; vatPercent?: number; vatSum?: number }[]
  vatSum?: number
  discountType?: 'percent' | 'amount'
  discountPercent?: number
  discountAmount?: number
  servicePercent?: number
  fiscalSign?: string
  qrCodeUrl?: string
  terminalId?: string
  receiptSeq?: number
  cabinetReceiptId?: string
  cabinetLocId?: string
  ofdStatus?: 'pending' | 'synced'
  factoryId?: string
  fiscalQueueId?: string
  localOnlyReceipt?: boolean
}

export interface Branch {
  id: number
  name: string
  address: string
  phone: string
  terminalId?: string
  licenseNumber?: string
}

export interface StaffRecord {
  id: number
  name: string
  pin: string
  role: string
  phone: string
}

export interface ActiveTask {
  tableName: string
  description: string
  time: string
}
