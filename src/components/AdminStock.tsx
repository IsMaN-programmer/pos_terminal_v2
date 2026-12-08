import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { dataStore } from '../services/dataStore'
import { useT, tr } from '../i18n'
import { getCompanyTin } from '../utils/companyInfo'
import { AdminGlyph, AdminIcon } from './AdminUi'
import { activeDraftMarkCode, findMenuDishIndex, loadCategories, loadGoods, loadMenuItems, queuePendingDeletion, removeMenuDish, saveGoods, saveMenuItems, syncMenuForGoods, syncModifiersAdditive, type StockGood } from '../services/menuInventory'
import { loadMxikUnits, searchMxikByCode, searchMxikByName, type MxikOption } from '../services/tasnif'

interface Props {
  editor: { goodId?: number; category?: string; itemType?: StockGood['type']; onClose: () => void; onSaved: (item: StockGood) => void }
}

function findMxikByCode(code: string, signal: AbortSignal) {
  const tin = getCompanyTin().trim()
  const terminalId = (dataStore.getItem('pos_v2_fm_terminal_id') || '').trim()
  return searchMxikByCode(code, tin, terminalId, signal)
}

export default function MenuItemEditor({ editor }: Props) {
  const [modal, setModal] = useState<{ item?: StockGood } | null>(null)
  const editorDetails = useRef<HTMLDetailsElement>(null)
  const photoInput = useRef<HTMLInputElement>(null)
  const [available, setAvailable] = useState(true)
  const [form, setForm] = useState({
    mxik: '',
    mxikName: '',
    unit: '',
    unitCode: '',
    sum: '',
    qqs: 12,
    category: '',
    type: 'dish' as 'dish' | 'additive',
    name: '',
    barcode: '',
    quantity: '',
    unlimited: true,
    photo: '',
    marking: false,
    markingValue: 0,
    cashSale: 0,
    draft: false,
    draftLiters: '',
  })

  const [saveError, setSaveError] = useState('')
  useEffect(() => { if (saveError && editorDetails.current) editorDetails.current.open = true }, [saveError])
  const [noBarcodeError, setNoBarcodeError] = useState('')
  const [mxikResults, setMxikResults] = useState<MxikOption[]>([])
  const [mxikOperation, setMxikOperation] = useState<'search' | 'select' | null>(null)
  const mxikLoading = mxikOperation !== null
  const barcodeLoading = mxikOperation === 'select'
  const [mxikError, setMxikError] = useState('')
  const mxikTimer = useRef<number | null>(null)
  const mxikRequest = useRef<AbortController | null>(null)
  const [vatLoading, setVatLoading] = useState(false)
  const [vatError, setVatError] = useState<string | null>(null)
  const [vatPercent, setVatPercent] = useState<number | null>(null)
  const [mxikConfirmed, setMxikConfirmed] = useState(false)
  const [tasnifUnits, setTasnifUnits] = useState<{ name: string; code: string }[]>([])
  const [showInfo, setShowInfo] = useState(false)
  const [replaceContainer, setReplaceContainer] = useState(false)
  const t = useT()

  const allCategories = useMemo(() => [...new Set([...loadCategories(), ...loadGoods().map(good => good.category)])].filter(Boolean), [])
  const mxikNotFound = t('МХИК не найден', 'MXIK topilmadi', 'MXIK not found')
  const mxikUnavailable = t('Не удалось получить данные из Tasnif', 'Tasnifdan ma’lumot olib bo‘lmadi', 'Could not retrieve data from Tasnif')

  const fetchVatInformation = useCallback(async () => {
    const tin = getCompanyTin().trim()
    if (!tin) {
      setVatError(tr('Укажите ИНН в настройках', 'Sozlamalarda INN kiriting', 'Please specify TIN in Settings'))
      setVatLoading(false)
      setVatPercent(null)
      return
    }
    const terminalId = (dataStore.getItem('pos_v2_fm_terminal_id') || '').trim()
    setVatLoading(true)
    setVatError(null)
    try {
      const url = `https://txkm.soliq.uz/api/txkm-api/ccm-api/info/check/is-vat/${encodeURIComponent(tin)}${terminalId ? `?terminalId=${encodeURIComponent(terminalId)}` : ''}`
      const res = await fetch(url, { headers: { 'Accept': 'application/json' } })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const body = await res.json()
      const success = body?.success === true
      if (!success) throw new Error(body?.reason || body?.message || tr('Не удалось проверить QQS', 'QQS ni tekshirib bo\'lmadi', 'Failed to check VAT'))
      const isVatPayer = body?.data === true
      const percent = body?.percent != null ? Number(body.percent) : null
      if (isVatPayer && percent == null) throw new Error(tr('Ставка НДС не вернулась', 'QQS stavkasi qaytmadi', 'VAT rate not returned'))
      const effective = isVatPayer ? (percent ?? 0) : null
      setVatPercent(effective)
      setForm(f => ({ ...f, qqs: effective ?? 0 }))
      setVatLoading(false)
    } catch (e: any) {
      setVatError(e?.message || tr('Не удалось проверить QQS', 'QQS ni tekshirib bo\'lmadi', 'Failed to check VAT'))
      setVatLoading(false)
      setVatPercent(null)
    }
  }, [])

  useEffect(() => {
    if (modal) {
      fetchVatInformation()
    } else {
      setVatLoading(false)
      setVatError(null)
      setVatPercent(null)
    }
  }, [modal, fetchVatInformation])

  function cancelMxikRequest() {
    if (mxikTimer.current !== null) window.clearTimeout(mxikTimer.current)
    mxikTimer.current = null
    mxikRequest.current?.abort()
    mxikRequest.current = null
  }

  async function fetchMxik(query: string, signal: AbortSignal) {
    try {
      const results = /^\d+$/.test(query) ? await findMxikByCode(query, signal) : await searchMxikByName(query, signal)
      if (signal.aborted) return
      setMxikResults(results)
      if (!results.length) setMxikError(mxikNotFound)
    } catch {
      if (!signal.aborted) setMxikError(mxikUnavailable)
    } finally {
      if (!signal.aborted) setMxikOperation(null)
    }
  }

  function changeMxik(value: string) {
    cancelMxikRequest()
    setForm(f => ({ ...f, mxik: value, mxikName: '', unit: '', unitCode: '', name: value ? f.name : '', barcode: '', marking: false, markingValue: 0, cashSale: 0 }))
    setMxikResults([])
    setMxikError('')
    setMxikConfirmed(false)
    setTasnifUnits([])
    setNoBarcodeError('')
    const query = value.trim()
    setMxikOperation(query ? 'search' : null)
    if (!query) return
    const controller = new AbortController()
    mxikRequest.current = controller
    mxikTimer.current = window.setTimeout(() => { void fetchMxik(query, controller.signal) }, 500)
  }

  async function selectMxik(option: MxikOption) {
    cancelMxikRequest()
    const controller = new AbortController()
    mxikRequest.current = controller
    const { signal } = controller
    setMxikOperation('select')
    setMxikError('')
    setForm(f => ({ ...f, mxik: option.mxikCode, mxikName: option.name, name: option.name || f.name }))
    try {
      const verified = option.details ? option : (await findMxikByCode(option.mxikCode, signal)).find(row => row.mxikCode === option.mxikCode)
      if (signal.aborted) return
      if (!verified?.details) { setMxikError(mxikNotFound); return }
      const { barcode, markingValue, cashSale, packages } = verified.details
      const units = await loadMxikUnits(option.mxikCode, packages, signal)
      if (signal.aborted) return
      setForm(f => ({ ...f, mxikName: verified.name || option.name, barcode, marking: markingValue > 0, markingValue, cashSale }))
      setNoBarcodeError(barcode ? '' : t('Штрих код не найден', 'Shtrix-kod topilmadi', 'Barcode not found'))
      setTasnifUnits(units)
      setMxikResults([])
      setMxikConfirmed(true)
    } catch {
      if (!signal.aborted) setMxikError(mxikUnavailable)
    } finally {
      if (!signal.aborted) setMxikOperation(null)
    }
  }

  function openAdd() {
    setAvailable(true)
    setForm({ mxik: '', mxikName: '', unit: '', unitCode: '', sum: '', qqs: 12, category: editor.category || '', type: editor.itemType || 'dish', name: '', barcode: '', quantity: '', unlimited: true, photo: '', marking: false, markingValue: 0, cashSale: 0, draft: false, draftLiters: '' })
    setSaveError('')
    setNoBarcodeError('')
    setMxikOperation(null)
    setMxikResults([])
    setMxikError('')
    setMxikConfirmed(false)
    setTasnifUnits([])
    setShowInfo(false)
    setModal({})
  }

  function openEdit(item: StockGood) {
    const menu = loadMenuItems()
    const dish = menu[findMenuDishIndex(menu, item)]
    const menuPhoto = dish?.photo
    setAvailable((item.available ?? dish?.available) !== false)
    setForm({
      mxik: item.mxik || '',
      mxikName: item.mxikName || '',
      unit: item.unit || '',
      unitCode: item.unitCode || '',
      sum: String(item.sum || ''),
      qqs: item.qqs ?? 12,
      category: item.category || '',
      type: item.type || 'dish',
      name: item.name || '',
      barcode: item.barcode || '',
      quantity: String(item.quantity ?? ''),
      unlimited: item.unlimited ?? false,
      photo: item.photo || menuPhoto || '',
      marking: !!(item as any).marking,
      markingValue: Number((item as any).markingValue ?? ((item as any).marking ? 1 : 0)) || 0,
      cashSale: Number((item as any).cashSale ?? 0) || 0,
      draft: item.type === 'dish' && !!item.draft,
      draftLiters: String(item.draftLiters ?? (item.draft ? 1 : '')),
    })
    setSaveError('')
    setNoBarcodeError(item.barcode ? '' : t('Штрих код не найден', 'Shtrix-kod topilmadi', 'Barcode not found'))
    setMxikOperation(null)
    setMxikResults([])
    setMxikError('')
    setMxikConfirmed(true)
    setTasnifUnits(item.unit ? [{ name: item.unit, code: item.unitCode || '' }] : [])
    setShowInfo(false)
    setModal({ item })
  }

  function choosePhoto(file?: File) {
    if (!file) return
    if (file.size > 10 * 1024 * 1024) {
      setSaveError(t('Фото не более 10 МБ', 'Rasm 10 MB dan oshmasligi kerak', 'Photo must not exceed 10 MB'))
      return
    }
    const reader = new FileReader()
    reader.onload = () => setForm(current => ({ ...current, photo: String(reader.result || '') }))
    reader.readAsDataURL(file)
  }

  function closeEditor() {
    cancelMxikRequest()
    setModal(null)
    editor.onClose()
  }

  useEffect(() => {
    if (editor.goodId == null) openAdd()
    else {
      const item = loadGoods().find(good => good.id === editor.goodId)
      if (item) openEdit(item)
      else editor.onClose()
    }
    return cancelMxikRequest
  }, [])

  useEffect(() => {
    if (!modal || showInfo) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeEditor()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [editor, modal, showInfo])

  function saveGoodsItem() {
    setSaveError('')
    if (!form.mxik.trim()) { setSaveError(t('Мхик код обязателен', 'MXIK kodi majburiy', 'MXIK code is required')); return }
    if (mxikLoading) { setSaveError(t('Подождите проверки МХИК кода', 'MXIK kodi tekshirilishini kuting', 'Please wait for MXIK code verification')); return }
    if (mxikError && !modal?.item) { setSaveError(mxikError); return }
    if (!mxikConfirmed && !modal?.item) { setSaveError(t('Выберите МХИК из списка', 'MXIK ni ro\'yxatdan tanlang', 'Select MXIK from the list')); return }
    if (form.type === 'dish') {
      if (vatLoading) { setSaveError(t('Подождите проверки QQS', 'QQS tekshirilishini kuting', 'Please wait for VAT check')); return }
      if (vatError) { setSaveError(vatError); return }
    }
    if (!form.name.trim()) { setSaveError(t('Введите имя', 'Nomini kiriting', 'Enter name')); return }
    if (!form.unit.trim()) { setSaveError(t('Выберите единицу измерения', 'O\'lchov birligini tanlang', 'Select unit of measure')); return }
    if (form.type === 'dish' && !form.unitCode) {
      setSaveError(t('Для единицы измерения обязателен код из МХИК', 'O\'lchov birligi uchun MXIK kodi majburiy', 'MXIK code is required for unit of measure'))
      return
    }
    if (!form.sum) { setSaveError(t('Введите сумму', 'Summani kiriting', 'Enter amount')); return }
    if (!form.category) { setSaveError(t('Выберите категорию', 'Kategoriyani tanlang', 'Select category')); return }

    const enteredQuantity = Number(form.quantity.replace(',', '.')) || 0
    const sum = Number(form.sum) || 0
    const latest = loadGoods()
    const isEditing = modal?.item
    const current = isEditing ? latest.find(good => good.id === isEditing.id) : undefined
    if (isEditing && !current) {
      setSaveError(t('Товар уже удалён', 'Tovar o‘chirilgan', 'Product was removed'))
      return
    }
    const draftLiters = form.draft ? Number(form.draftLiters.replace(',', '.')) || 0 : 0
    if (form.draft && (!Number.isFinite(draftLiters) || draftLiters <= 0)) { setSaveError(t('Введите объём ёмкости (литры)', 'Idish hajmini kiriting (litr)', 'Enter container volume (liters)')); return }
    const quantity = current?.draft && form.draft && enteredQuantity === isEditing?.quantity && form.unlimited === isEditing?.unlimited
      ? current.quantity : enteredQuantity
    const resetMarking = replaceContainer || !form.draft || !form.marking || (!form.unlimited && quantity <= 0)
    const nextVersion = current?.draft && resetMarking ? (current.draftContainerVersion ?? 0) + 1 : current?.draftContainerVersion

    const newItem: StockGood = {
      id: isEditing ? modal.item!.id : 0,
      name: form.name.trim(),
      mxik: form.mxik.trim(),
      mxikName: form.mxikName || '',
      barcode: form.barcode || undefined,
      unit: form.draft ? 'л' : form.unit,
      unitCode: form.unitCode ? String(form.unitCode) : undefined,
      sum,
      qqs: form.qqs,
      category: form.category,
      type: form.type,
      quantity,
      unlimited: form.unlimited,
      photo: form.photo || undefined,
      marking: form.marking,
      markingValue: form.markingValue,
      cashSale: form.cashSale,
      draft: form.draft || undefined,
      draftLiters: form.draft ? draftLiters : undefined,
      draftContainerVersion: nextVersion,
      activeDraftMarkCode: resetMarking ? undefined : activeDraftMarkCode(current),
      available: form.type === 'dish' ? available : undefined,
    }
    const id = current?.id ?? Math.max(0, ...latest.map(good => good.id)) + 1
    const savedItem = {
      ...newItem,
      id,
      cabinetId: form.type === 'dish' ? current?.cabinetId : undefined,
      syncPending: form.type === 'dish',
    }
    if (current?.type === 'dish' && form.type !== 'dish') {
      queuePendingDeletion(current.cabinetId)
      saveMenuItems(removeMenuDish(loadMenuItems(), current))
    }
    if (current?.type === 'additive' && (form.type !== 'additive' || current.name !== savedItem.name)
      && !latest.some(good => good.id !== current.id && good.type === 'additive' && good.name === current.name)) {
      syncModifiersAdditive(current.name, true)
    }
    if (form.type === 'dish') syncMenuForGoods(savedItem, current)
    else syncModifiersAdditive(savedItem.name)

    const next = current ? latest.map(good => good.id === id ? savedItem : good) : [savedItem, ...latest]
    saveGoods(next)
    editor.onSaved(savedItem)
    closeEditor()
  }

  const fiscalFields = <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

              <div style={{ position: 'relative' }}>
                <input className="modal-input" placeholder={t('Мхик код или название...', 'MXIK kodi yoki nomi...', 'MXIK code or name...')} maxLength={60} value={form.mxik}
                  readOnly={!!modal?.item}
                  style={modal?.item ? { background: '#f8fafc', cursor: 'not-allowed' } : {}}
                  onChange={e => changeMxik(e.target.value.slice(0, 60))}
                />
                {mxikLoading && <span role="status" style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', fontSize: 12, color: '#94a3b8' }}>{t('Проверка...', 'Tekshirilmoqda...', 'Checking...')}</span>}
                {!mxikLoading && mxikResults.length > 0 && (
                  <div className="stock-mxik-dropdown">
                    {mxikResults.map(result => (
                      <button key={result.mxikCode} type="button" className="stock-mxik-item"
                        onClick={() => { void selectMxik(result) }}
                        onMouseEnter={e => (e.currentTarget.style.background = '#f1f5f9')}
                        onMouseLeave={e => (e.currentTarget.style.background = '')}
                      >
                        <div style={{ fontWeight: 600 }}>{result.mxikCode}</div>
                        {result.name && <div style={{ fontSize: 11, color: '#64748b' }}>{result.name}</div>}
                      </button>
                    ))}
                  </div>
                )}
                {mxikError && <div role="status" style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', fontSize: 12, color: '#ef4444' }}>{mxikError}</div>}
              </div>

              <div className="stock-modal-row">
                <div className="stock-modal-field">
                  <label className="stock-field-label">{t('Название из API', 'API dan nomi', 'Name from API')}</label>
                  <input className="modal-input" value={form.mxikName} readOnly
                    style={{ background: '#f1f5f9', color: '#64748b', cursor: 'default' }}
                    placeholder={t('Введите МХИК код', 'MXIK kodini kiriting', 'Enter MXIK code')} />
                </div>
                <div className="stock-modal-field">
                  <label className="stock-field-label">{t('Единица измерения', 'O\'lchov birligi', 'Unit of measure')}</label>
                  {tasnifUnits.length > 0 ? (
                    <select className="modal-input" value={form.unit || ''} onChange={e => {
                      const sel = tasnifUnits.find(u => u.name === e.target.value)
                      setForm(f => ({ ...f, unit: e.target.value, unitCode: sel?.code || '' }))
                    }}>
                      <option value="" disabled hidden>{t('Выберите...', 'Tanlang...', 'Select...')}</option>
                      {tasnifUnits.map(u => <option key={u.name} value={u.name}>{u.name}</option>)}
                    </select>
                  ) : (
                    <input className="modal-input" placeholder={t('Из МХИК кода...', 'MXIK kodidan...', 'From MXIK code...')} value={form.unit} readOnly
                      style={{ background: '#f8fafc', cursor: 'default' }} />
                  )}
                </div>
              </div>

              <div className="stock-modal-row">
                <div className="stock-modal-field">
                  <label className="stock-field-label">QQS</label>
                  {vatLoading ? (
                    <div className="modal-input" style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#f8fafc' }}>
                      <span style={{ width: 18, height: 18, border: '2px solid #3b82f6', borderTopColor: 'transparent', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.8s linear infinite' }} />
                      <span style={{ color: '#64748b', fontSize: 14 }}>{t('Определение...', 'Aniqlanmoqda...', 'Checking...')}</span>
                    </div>
                  ) : vatError ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', background: '#fff4f2', border: '1px solid #fda29b', borderRadius: 8 }}>
                      <span style={{ color: '#d92d20', fontSize: 13, fontWeight: 600, flex: 1 }}>{vatError}</span>
                      <button onClick={fetchVatInformation} style={{ background: 'none', border: 'none', color: '#d92d20', cursor: 'pointer', display: 'flex' }}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
                      </button>
                    </div>
                  ) : vatPercent == null ? (
                    <div className="modal-input" style={{ background: '#f8fafc', color: '#64748b' }}>{t('Не применяется', 'Qo\'llanilmaydi', 'Not applicable')}</div>
                  ) : (
                    <div className="modal-input" style={{ background: '#f8fafc', display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: '#1e293b', fontWeight: 600 }}>
                      <span>{vatPercent}%</span>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                    </div>
                  )}
                </div>
              </div>

              <div className="stock-modal-row">
                <div className="stock-modal-field">
                  <label className="stock-field-label">{t('Штрих код', 'Shtrix-kod', 'Barcode')}</label>
                  <div>
                    <input className="modal-input"
                      placeholder={barcodeLoading ? t('Поиск...', 'Qidirilmoqda...', 'Search...') : t('Из API', 'API dan', 'From API')}
                      value={form.barcode || ''}
                      readOnly
                      style={{ background: '#f8fafc', cursor: 'default', color: form.barcode ? '#1e293b' : '#94a3b8' }}
                    />
                    {noBarcodeError && !form.barcode && (
                      <div style={{ fontSize: 12, color: '#f59e0b', marginTop: 4 }}>{noBarcodeError}</div>
                    )}
                  </div>
                </div>
              </div>

              <div className="stock-quantity-row">
                <div className="stock-modal-field">
                  <label className="stock-field-label" htmlFor="stock-quantity">{form.draft ? t('Остаток, л', 'Qoldiq, l', 'Stock, L') : t('Количество', 'Miqdori', 'Quantity')}</label>
                  <input id="stock-quantity" className="modal-input" type="text" inputMode="decimal" placeholder={form.draft ? '0.5' : '0'} value={form.quantity}
                    disabled={form.unlimited}
                    style={form.unlimited ? { background: '#f8fafc', cursor: 'not-allowed' } : {}}
                    onChange={e => setForm(f => ({ ...f, quantity: e.target.value.replace(form.draft ? /[^\d.,]/g : /\D/g, '') }))} />
                </div>
                <div className="stock-modal-field stock-quantity-limit">
                  <label className="stock-field-label">{t('Ограничение количества', 'Miqdor cheklovi', 'Quantity limit')}</label>
                  <div className="stock-quantity-controls">
                    <button className={`stock-toggle${form.unlimited ? '' : ' active'}`}
                      onClick={() => {
                        const next = !form.unlimited
                        setForm(f => ({ ...f, unlimited: next, quantity: next ? '' : f.quantity }))
                      }}
                      title={form.unlimited ? t('Бесконечный товар (нажмите чтобы включить учёт)', 'Cheksiz tovar (hisobni yoqish uchun bosing)', 'Unlimited product (tap to enable tracking)') : t('Учитывать остаток (нажмите чтобы сделать бесконечным)', 'Qoldiqni hisobga olish (cheksiz qilish uchun bosing)', 'Track stock (tap to make unlimited)')}
                    >
                      <span className="stock-toggle-knob" />
                    </button>
                    <span style={{ fontSize: 13, color: form.unlimited ? '#94a3b8' : '#1e293b', fontWeight: 600, whiteSpace: 'nowrap' }}>
                      {form.unlimited ? t('Бесконечно', 'Cheksiz', 'Unlimited') : t('Учитывать', 'Hisobga olish', 'Track')}
                    </span>
                    <button className="stock-info-btn" title={t('Справочник', 'Ma\'lumotnoma', 'Catalog')} onClick={() => setShowInfo(true)}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" />
                      </svg>
                    </button>
                    <span
                      className={`stock-mark-btn${form.marking ? ' active' : ''}`}
                      title={form.marking
                        ? t('Маркировка обязательна', 'Markirovka majburiy', 'Labeling required')
                        : t('Без маркировки', 'Markirovkasiz', 'Without labeling')}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                        <line x1="7" y1="7" x2="7.01" y2="7" />
                      </svg>
                      МАРК
                    </span>
                  </div>
                </div>
              </div>

            </div>

            {form.type === 'dish' && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 12px', marginTop: 14, background: '#f8fafc', borderRadius: 10, border: '1px solid #e2e8f0' }}>
                <div>
                  <div id="draft-product-label" style={{ fontWeight: 600, fontSize: 14, color: '#1e293b' }}>{t('Наливной товар (разлив)', 'Quyma mahsulot (jo\'mrakdan)', 'Draft product (on tap)')}</div>
                  <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>
                    {t('Остаток и продажа в литрах, цена за ёмкость', 'Qoldiq va sotuv litrlarda, narx idish uchun', 'Stock and sales in liters, price per container')}
                  </div>
                </div>
                <button type="button" role="switch" aria-checked={form.draft} aria-labelledby="draft-product-label"
                  className={`stock-toggle${form.draft ? ' active' : ''}`}
                  onClick={() => setForm(f => ({ ...f, draft: !f.draft, draftLiters: f.draftLiters || '1' }))}
                >
                  <span className="stock-toggle-knob" />
                </button>
              </div>
            )}

            {form.draft && (
              <div style={{ marginTop: 8 }}>
                <label className="stock-field-label" htmlFor="draft-container-volume">{t('Объём ёмкости, л', 'Idish hajmi, l', 'Container volume, L')}</label>
                <input id="draft-container-volume" className="modal-input" type="text" inputMode="decimal" placeholder="1" value={form.draftLiters}
                  onChange={e => setForm(f => ({ ...f, draftLiters: e.target.value.replace(/[^\d.,]/g, '') }))} />
                {modal?.item && form.marking && <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                  <input type="checkbox" checked={replaceContainer} onChange={e => setReplaceContainer(e.target.checked)} />
                  {t('Сменить ёмкость', 'Idishni almashtirish', 'Replace container')}
                </label>}
              </div>
            )}

  </>

  return (
    <div className="admin-stock-embedded">
      {modal !== null && (
        <div className="modal-overlay" onClick={closeEditor}>
          <div className="modal-content admin-menu-editor" role="dialog" aria-modal="true" aria-labelledby="stock-editor-title" onClick={e => e.stopPropagation()}>
            <div className="admin-dialog-heading">
              <h3 className="modal-title" id="stock-editor-title">{modal.item
                ? t('Редактировать позицию', 'Mahsulotni tahrirlash', 'Edit item')
                : form.type === 'dish' ? t('Добавить блюдо', 'Taom qo‘shish', 'Add dish') : t('Добавить добавку', 'Qo‘shimcha qo‘shish', 'Add extra')}</h3>
              <button type="button" className="admin-button admin-square admin-dialog-close" onClick={closeEditor} aria-label={t('Закрыть', 'Yopish', 'Close')}><AdminGlyph name="close" /></button>
            </div>
              <div className="admin-menu-editor-grid">
                <div className="admin-menu-editor-photo">
                  <input ref={photoInput} type="file" accept="image/*" hidden onChange={e => choosePhoto(e.target.files?.[0])} />
                  <button className="admin-upload" onClick={() => photoInput.current?.click()} aria-label={t('Загрузить фото', 'Rasm yuklash', 'Upload photo')}>
                    {form.photo ? <img src={form.photo} alt="" /> : <><AdminIcon name="menu-upload.svg" /><strong>{t('Загрузить фото', 'Rasm yuklash', 'Upload photo')}</strong><small>{t('До 10 МБ', '10 MB gacha', 'Up to 10 MB')}</small></>}
                  </button>
                  {form.photo && <button className="admin-button admin-square admin-danger admin-photo-remove" onClick={() => setForm(f => ({ ...f, photo: '' }))} aria-label={t('Удалить фото', 'Rasmni o‘chirish', 'Remove photo')}><AdminGlyph name="delete" /></button>}
                  {form.type === 'dish' && <div className="admin-availability-field"><strong>{t('Доступно для заказа', 'Sotuvda mavjud', 'Available to order')}</strong><button role="switch" aria-checked={available} aria-label={t('Доступно для заказа', 'Sotuvda mavjud', 'Available to order')} className="admin-switch" onClick={() => setAvailable(value => !value)} /></div>}
                </div>
                <div className="admin-form admin-menu-editor-fields">
                  <fieldset className="admin-menu-item-type">
                    <legend>{t('Тип позиции', 'Mahsulot turi', 'Item type')}</legend>
                    <div className="stock-type-selector">
                      {(['dish', 'additive'] as const).map(type => <button key={type} type="button"
                        className={form.type === type ? 'stock-type-btn active' : 'stock-type-btn'} aria-pressed={form.type === type}
                        onClick={() => setForm(current => ({ ...current, type, draft: type === 'dish' && current.draft }))}>
                        {type === 'dish' ? t('Блюдо', 'Taom', 'Dish') : t('Добавка', 'Qo‘shimcha', 'Extra')}
                      </button>)}
                    </div>
                  </fieldset>
                  <label>{form.type === 'dish' ? t('Название блюда', 'Taom nomi', 'Dish name') : t('Название добавки', 'Qo‘shimcha nomi', 'Extra name')}<input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></label>
                  <label>{t('Категория', 'Kategoriya', 'Category')}<select value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))}>
                    <option value="">{t('Выберите категорию', 'Kategoriyani tanlang', 'Choose category')}</option>
                    {allCategories.map(category => <option key={category}>{category}</option>)}
                  </select></label>
                  <label>{form.draft ? t('Цена за ёмкость', 'Idish narxi', 'Price per container') : t('Цена', 'Narxi', 'Price')}<input inputMode="numeric" placeholder="0" value={form.sum} onChange={e => setForm(f => ({ ...f, sum: e.target.value.replace(/\D/g, '') }))} /></label>
                </div>
              </div>
              <details ref={editorDetails} className="admin-editor-tax">
                <summary>{t('МХИК, НДС и остаток', 'MXIK, QQS va qoldiq', 'MXIK, VAT and stock')}</summary>
                {fiscalFields}
              </details>
              {saveError && <div className="admin-error" role="alert">{saveError}</div>}
            <div className="modal-actions admin-dialog-actions">
              <button className="modal-btn cancel" onClick={closeEditor}>{t('Отмена', 'Bekor qilish', 'Cancel')}</button>
              <button className="modal-btn save" onClick={saveGoodsItem} disabled={mxikLoading || (form.type === 'dish' && vatLoading)}>{t('Сохранить', 'Saqlash', 'Save')}</button>
            </div>
          </div>
        </div>
      )}

      {showInfo && (
        <div className="modal-overlay" onClick={() => setShowInfo(false)}>
          <div className="stock-info-popup" onClick={e => e.stopPropagation()}>
            <p className="stock-info-text">
              {t('Минимальная единица — это наименьшая единица измерения, используемая для учёта, хранения или продажи товара.', 'Minimal birlik — bu tovarni hisobga olish, saqlash yoki sotish uchun ishlatiladigan eng kichik o\'lchov birligidir.', 'Minimum unit is the smallest unit of measure used for accounting, storage or sale of the product.')}
            </p>
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: 20 }}>
              <button className="modal-btn save" style={{ maxWidth: 200 }} onClick={() => setShowInfo(false)}>{t('Понятно', 'Tushunarli', 'Got it')}</button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
