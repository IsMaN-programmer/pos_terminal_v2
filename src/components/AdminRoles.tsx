import { useState } from 'react'
import { dataStore } from '../services/dataStore'
import type { StaffRecord } from '../data/types'
import { useT } from '../i18n'
import { AdminDialog, AdminGlyph, AdminHeading, AdminIcon, adminInitials } from './AdminUi'

import { readRoleStaff, ROLE_STAFF_KEY, useRoleStaff } from '../utils/adminData'

function saveStaff(list: StaffRecord[]) {
  dataStore.setItem(ROLE_STAFF_KEY, JSON.stringify(list))
}

export default function AdminRoles() {
  const t = useT()
  const roles: Record<string, string> = {
    waiter: t('Официант', 'Ofitsiant', 'Waiter'), cashier: t('Кассир', 'Kassir', 'Cashier'), admin: t('Администратор', 'Admin', 'Administrator'),
    kitchen: t('Кухня', 'Oshxona', 'Kitchen'),
  }
  const [staff, setStaff] = useRoleStaff()
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [editor, setEditor] = useState<{ person?: StaffRecord } | null>(null)
  const [form, setForm] = useState({ name: '', pin: '', role: 'waiter', phone: '' })
  const [pinError, setPinError] = useState('')
  const [reveal, setReveal] = useState<number | null>(null)
  const [remove, setRemove] = useState<StaffRecord | null>(null)

  const filtered = staff.filter(person => (!roleFilter || person.role === roleFilter) &&
    `${person.name} ${person.phone}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))

  function openEditor(person?: StaffRecord) {
    setForm(person ? { name: person.name, pin: person.pin, role: person.role, phone: person.phone } : { name: '', pin: '', role: 'waiter', phone: '' })
    setReveal(null)
    setPinError('')
    setEditor({ person })
  }

  function handleSave() {
    if (!editor || !form.name.trim() || !/^\d{4}$/.test(form.pin)) return
    const current = readRoleStaff()
    const editId = editor.person?.id
    const conflict = current.find(person => person.id !== editId && person.pin === form.pin)
    if (conflict) {
      setPinError(`${t('PIN уже используется', 'PIN-kod band', 'PIN already in use')} · ${conflict.name}`)
      return
    }
    const changes = { ...form, name: form.name.trim(), phone: form.phone.trim() }
    const updated = editor.person
      ? current.map(person => person.id === editId ? { ...person, ...changes, role: person.role === 'admin' ? 'admin' : form.role } : person)
      : [...current, { ...changes, id: Math.max(0, ...current.map(person => person.id)) + 1 }]
    saveStaff(updated)
    setStaff(updated)
    setEditor(null)
  }

  const labels = {
    name: t('Имя и фамилия', 'Ism va familiya', 'Full name'),
    pin: t('PIN-код', 'PIN kod', 'PIN code'),
    phone: t('Телефон', 'Telefon raqami', 'Phone number'),
    role: t('Роль', 'Rol', 'Role'),
    add: t('Добавить сотрудника', 'Xodim qo‘shish', 'Add employee'),
    edit: t('Редактировать', 'Tahrirlash', 'Edit'),
    remove: t('Удалить', 'O‘chirish', 'Delete'),
    cancel: t('Отмена', 'Bekor qilish', 'Cancel'),
  }

  return <div className="admin-page admin-roles-page">
    <AdminHeading title={t('Управление сотрудниками', 'Xodimlarni boshqarish', 'Staff management')} description={t('Сотрудники, роли и данные для входа', 'Xodimlar, rollar va kirish ma’lumotlari', 'Employees, roles and sign-in details')}>
      <label className="admin-search"><AdminIcon name="search.svg" /><input type="search" placeholder={t('Поиск по имени…', 'Ism bo‘yicha…', 'Search by name…')} aria-label={t('Поиск сотрудников', 'Xodimlarni qidirish', 'Search staff')} value={search} onChange={e => setSearch(e.target.value)} /></label>
      <select className="admin-select" aria-label={labels.role} value={roleFilter} onChange={e => { setRoleFilter(e.target.value); setReveal(null) }}>
        <option value="">{t('Все роли', 'Barcha rollar', 'All roles')}</option>
        {[...new Set([...Object.keys(roles), ...staff.map(person => person.role)])].map(role => <option value={role} key={role}>{roles[role] || role}</option>)}
      </select>
      <button className="admin-button admin-primary" onClick={() => openEditor()}>{labels.add}<AdminGlyph name="add" /></button>
    </AdminHeading>
    <div className="admin-panel">
      <div className="admin-table-scroll"><table className="admin-table admin-role-table">
        <colgroup>{[30, 17, 23, 18, 12].map(width => <col key={width} style={{ width: `${width}%` }} />)}</colgroup>
        <thead><tr>{[labels.name, labels.pin, labels.phone, labels.role, t('Действия', 'Amallar', 'Actions')].map(label => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>{filtered.map(person => <tr key={person.id}>
          <td><span className="admin-person"><i>{adminInitials(person.name)}</i><strong>{person.name}</strong></span></td>
          <td><div className="admin-pin">
            <span>{reveal === person.id ? person.pin : '••••'}</span>
            <button className="admin-row-open" aria-pressed={reveal === person.id} aria-label={reveal === person.id ? t('Скрыть PIN', 'PIN kodni yashirish', 'Hide PIN') : t('Показать PIN', 'PIN kodni ko‘rsatish', 'Show PIN')} onClick={() => setReveal(reveal === person.id ? null : person.id)}>
              <AdminGlyph name={reveal === person.id ? 'eyeOff' : 'eye'} />
            </button>
          </div></td>
          <td>{person.phone || '—'}</td>
          <td><span className={`admin-badge ${person.role === 'cashier' ? 'blue' : 'purple'}`}>{roles[person.role] || person.role}</span></td>
          <td><div className="admin-tools">
            <button className="admin-button admin-square admin-subtle" aria-label={`${labels.edit} ${person.name}`} onClick={() => openEditor(person)}><AdminGlyph name="edit" /></button>
            {person.role !== 'admin' && <button className="admin-button admin-square admin-danger" aria-label={`${labels.remove} ${person.name}`} onClick={() => setRemove(person)}><AdminGlyph name="delete" /></button>}
          </div></td>
        </tr>)}</tbody>
      </table></div>
      {filtered.length ? <div className="admin-pagination">{t(`Всего ${filtered.length}`, `Jami ${filtered.length} ta`, `${filtered.length} total`)}</div>
        : <div className="admin-empty"><AdminIcon name="waiters-empty.png" /><strong>{t('Сотрудники не найдены', 'Xodimlar topilmadi', 'No employees found')}</strong></div>}
    </div>
    {editor && <AdminDialog title={editor.person ? t('Редактировать сотрудника', 'Xodimni tahrirlash', 'Edit employee') : labels.add} onClose={() => setEditor(null)}>
      <form onSubmit={e => { e.preventDefault(); handleSave() }}>
        <div className="admin-form">
          <label>{labels.name}<input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
          <label>{labels.pin}<input required type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={form.pin} onChange={e => { setPinError(''); setForm({ ...form, pin: e.target.value.replace(/\D/g, '').slice(0, 4) }) }} /></label>
          <label>{labels.phone}<input type="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></label>
          <label>{labels.role}<select value={form.role} disabled={editor.person?.role === 'admin'} onChange={e => setForm({ ...form, role: e.target.value })}>
            {[...new Set(['waiter', 'cashier', 'kitchen', ...(editor.person ? [editor.person.role] : [])])].map(role => <option key={role} value={role}>{roles[role] || role}</option>)}
          </select></label>
        </div>
        {pinError && <div className="admin-error" role="alert">{pinError}</div>}
        <div className="admin-dialog-actions">
          <button type="button" className="admin-button admin-subtle" onClick={() => setEditor(null)}>{labels.cancel}</button>
          <button className="admin-button admin-primary" disabled={!form.name.trim() || form.pin.length !== 4}>{t('Сохранить', 'Saqlash', 'Save')}</button>
        </div>
      </form>
    </AdminDialog>}
    {remove && <AdminDialog title={`${labels.remove} · ${remove.name}`} onClose={() => setRemove(null)}>
      <p>{t('Подтвердите удаление сотрудника.', 'Xodimni o‘chirishni tasdiqlang.', 'Confirm employee deletion.')}</p>
      <div className="admin-dialog-actions">
        <button className="admin-button" onClick={() => setRemove(null)}>{labels.cancel}</button>
        <button className="admin-button admin-danger-solid" onClick={() => {
          const next = readRoleStaff().filter(person => person.id !== remove.id || person.role === 'admin')
          saveStaff(next); setStaff(next); setRemove(null)
        }}>{labels.remove}</button>
      </div>
    </AdminDialog>}
  </div>
}
