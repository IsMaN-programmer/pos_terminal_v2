import { useState, useEffect, useSyncExternalStore } from 'react'
import { dataStore } from '../services/dataStore'
import { useT, tr } from '../i18n'
import { errorMessage } from '../services/cabinetSync'
import { INGREDIENT_RECIPES_KEY, loadRecipes } from '../services/ingredients'
import { deleteMenuGoods, findMenuDishIndex, loadCategories, loadGoods, loadMenuItems, saveCategories, saveGoods, saveMenuItems, type StockGood } from '../services/menuInventory'
import { getMenuSyncState, renameCategoryContents, subscribeMenuSync, syncCabinetMenu } from '../services/menuCabinetSync'
import MenuItemEditor from './AdminStock'
import MenuRecipeDialog from './MenuRecipeDialog'
import { AdminDialog, AdminGlyph, AdminHeading, AdminIcon } from './AdminUi'
import PosToast from './PosToast'

export default function AdminMenu() {
  const t = useT()
  const [goods, setGoods] = useState(loadGoods)
  const [menu, setMenu] = useState(loadMenuItems)
  const [extraCategories, setExtraCategories] = useState(loadCategories)
  const [recipes, setRecipes] = useState(loadRecipes)
  const [itemType, setItemType] = useState<StockGood['type']>('dish')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState('')
  const [categoryDialog, setCategoryDialog] = useState<{ action: 'add' | 'edit' | 'delete'; name?: string } | null>(null)
  const [categoryName, setCategoryName] = useState('')
  const [categoryError, setCategoryError] = useState('')
  const [itemEditor, setItemEditor] = useState<{ goodId?: number; category?: string; itemType?: StockGood['type'] } | null>(null)
  const [removeItem, setRemoveItem] = useState<StockGood | null>(null)
  const [recipeItem, setRecipeItem] = useState<StockGood | null>(null)
  const { syncing, automaticError } = useSyncExternalStore(subscribeMenuSync, getMenuSyncState)
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null)
  function showToast(message: string, tone: 'success' | 'error' = 'success') { setToast({ message, tone }) }

  useEffect(() => {
    const close = [
      dataStore.subscribe('pos_v2_stock_goods', () => setGoods(loadGoods())),
      dataStore.subscribe('pos_v2_menu', () => setMenu(loadMenuItems())),
      dataStore.subscribe('pos_v2_menu_categories', () => setExtraCategories(loadCategories())),
      dataStore.subscribe(INGREDIENT_RECIPES_KEY, () => setRecipes(loadRecipes())),
    ]
    setGoods(loadGoods())
    setMenu(loadMenuItems())
    setExtraCategories(loadCategories())
    return () => close.forEach(unsubscribe => unsubscribe())
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 3500)
    return () => clearTimeout(timer)
  }, [toast])

  const dishesShown = itemType === 'dish'
  const categories = [...new Set([...extraCategories, ...goods.map(item => item.category)])].filter(name => !!name && name !== 'Все')
  const categoryHasOtherType = goods.some(item => item.category === category && item.type !== itemType)
  const canDeleteCategory = !categoryHasOtherType || goods.some(item => item.category === category && item.type === itemType)
  const items = goods.filter(item => item.type === itemType).map(item => {
    const dish = dishesShown ? menu[findMenuDishIndex(menu, item)] : undefined
    return { item, photo: item.photo || dish?.photo, available: !dishesShown || (item.available ?? dish?.available) !== false }
  })
  const query = search.trim().toLocaleLowerCase()
  const filtered = items.filter(({ item, available }) => (!category || item.category === category)
    && (!dishesShown || !status || (status === 'available') === available)
    && (!query || [item.name, item.mxik, item.barcode || ''].some(value => value.toLocaleLowerCase().includes(query))))

  function toggleAvailability(id: number) {
    const goods = loadGoods()
    const menu = loadMenuItems()
    const item = goods.find(good => good.id === id && good.type === 'dish')
    if (!item) return
    const index = findMenuDishIndex(menu, item)
    const available = (item.available ?? menu[index]?.available) === false
    const next = { ...item, available }
    saveGoods(goods.map(good => good.id === id ? next : good))
    if (index !== -1) saveMenuItems(menu.map((dish, position) => position === index ? { ...dish, available } : dish))
  }

  function openCategory(action: 'add' | 'edit' | 'delete', name?: string) {
    setCategoryName(name || '')
    setCategoryError('')
    setCategoryDialog({ action, name })
  }

  function saveCategory() {
    const dialog = categoryDialog
    if (!dialog) return
    const name = categoryName.trim()
    const previousName = dialog.name
    const current = loadCategories()
    if (dialog.action === 'delete' && previousName) {
      const members = loadGoods().filter(good => good.category === previousName)
      deleteMenuGoods(members.filter(good => good.type === itemType))
      if (members.every(good => good.type === itemType)) saveCategories(current.filter(value => value !== previousName))
      if (category === previousName) setCategory('')
    } else {
      if (!name) return
      if (categories.some(value => value !== previousName && value.toLocaleLowerCase() === name.toLocaleLowerCase()) || name === 'Все') {
        setCategoryError(t('Категория с таким названием уже есть', 'Bu nomdagi kategoriya mavjud', 'A category with this name already exists'))
        return
      }
      if (dialog.action === 'edit' && previousName) {
        if (name !== previousName) renameCategoryContents(previousName, name)
        saveCategories([...new Set([...current.filter(value => value !== previousName), name])])
      } else saveCategories([...current, name])
      setCategory(name)
    }
    setCategoryDialog(null)
  }

  const syncError = t('Не удалось загрузить меню из кабинета. Проверьте подключение и вход в систему.',
    'Kabinetdan menyuni yuklab bo‘lmadi. Ulanish va tizimga kirishni tekshiring.',
    'Could not load the menu from Cabinet. Check the connection and sign-in.')

  async function syncWithCabinet() {
    try {
      const { categories, dishes } = await syncCabinetMenu(true)
      const { added, updated, removed } = categories
      const catWord = (n: number) => n % 10 === 1 && n % 100 !== 11 ? 'категория' : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)) ? 'категории' : 'категорий'
      const parts: string[] = []
      if (added > 0) parts.push(tr(`Добавлено ${added} ${catWord(added)}`, `Qo'shildi ${added} kategoriya`))
      if (updated > 0) parts.push(tr(`Обновлено ${updated} ${catWord(updated)}`, `Yangilandi ${updated} kategoriya`))
      if (removed > 0) parts.push(tr(`Удалено ${removed} ${catWord(removed)}`, `O'chirildi ${removed} kategoriya`))
      if (dishes.added || dishes.updated || dishes.removed) {
        parts.push(t(`Позиции меню +${dishes.added} · обновлено ${dishes.updated} · удалено ${dishes.removed}`,
          `Menyu +${dishes.added} · yangilandi ${dishes.updated} · o‘chirildi ${dishes.removed}`,
          `Menu items +${dishes.added} · ${dishes.updated} updated · ${dishes.removed} removed`))
      }
      showToast(parts.length > 0 ? parts.join(', ') : tr('Обновлений нет', 'Yangilanish yo‘q', 'No updates'))
    } catch (error) {
      showToast(errorMessage(error, syncError), 'error')
    }
  }

  const addItem = dishesShown ? t('Добавить блюдо', 'Taom qo‘shish', 'Add dish') : t('Добавить добавку', 'Qo‘shimcha qo‘shish', 'Add extra')
  const addCategory = t('Добавить категорию', 'Kategoriya qo‘shish', 'Add category')
  const edit = t('Редактировать', 'Tahrirlash', 'Edit')
  const remove = t('Удалить', 'O‘chirish', 'Delete')
  const availableLabel = t('В наличии', 'Mavjud', 'Available')
  const unavailableLabel = t('Недоступно', 'Tugagan', 'Unavailable')
  const cancel = t('Отмена', 'Bekor qilish', 'Cancel')
  const ingredientLabel = t('Добавить ингредиенты', 'Ingredientlar qo‘shish', 'Add ingredients')
  const deleteCategoryMessage = !categoryHasOtherType
    ? t('Категория и позиции в ней будут удалены из меню.', 'Kategoriya va undagi mahsulotlar menyudan o‘chiriladi.', 'This removes the category and its items from the menu.')
    : dishesShown
      ? t('Будут удалены все блюда в этой категории.', 'Bu kategoriyadagi barcha taomlar o‘chiriladi.', 'This removes all dishes in this category.')
      : t('Будут удалены все добавки в этой категории.', 'Bu kategoriyadagi barcha qo‘shimchalar o‘chiriladi.', 'This removes all extras in this category.')

  return <div className="admin-page admin-menu-page">
    <AdminHeading title={t('Управление меню', 'Menyuni boshqarish', 'Menu management')} description={t('Блюда, добавки и остатки', 'Taomlar, qo‘shimchalar va qoldiqlar', 'Dishes, extras and stock')}>
      <button className="admin-button" disabled={syncing} onClick={() => void syncWithCabinet()}><AdminGlyph name="sync" />{syncing ? t('Синхронизация…', 'Sinxronlanmoqda…', 'Syncing…') : t('Синхронизация', 'Sinxronlash', 'Sync')}</button>
      <button className="admin-button admin-primary" disabled={syncing} onClick={() => setItemEditor({ itemType, category: category || categories[0] })}>{addItem}<AdminGlyph name="add" /></button>
    </AdminHeading>
    {automaticError != null && <p className="admin-error" role="alert">{errorMessage(automaticError, syncError)}</p>}
    <div className="admin-chips admin-menu-types" role="group" aria-label={t('Тип позиции', 'Mahsulot turi', 'Item type')}>
      {(['dish', 'additive'] as const).map(type => <button key={type} className={`admin-button${itemType === type ? ' admin-primary' : ''}`}
        aria-pressed={itemType === type} onClick={() => { setItemType(type); setCategory('') }}>
        {type === 'dish' ? t('Блюда', 'Taomlar', 'Dishes') : t('Добавки', 'Qo‘shimchalar', 'Extras')}
      </button>)}
    </div>
    <div className={`admin-menu-filters${dishesShown ? '' : ' admin-menu-filters-search-only'}`}>
      <label className="admin-search"><AdminGlyph name="search" /><input type="search" aria-label={t('Поиск по меню', 'Menyudan qidirish', 'Search menu')} placeholder={t('Название, МХИК или штрихкод', 'Nom, MXIK yoki shtrix-kod', 'Name, MXIK or barcode')} value={search} onChange={e => setSearch(e.target.value)} /></label>
      {dishesShown && <select className="admin-select" value={status} aria-label={t('Наличие', 'Mavjudlik', 'Availability')} onChange={e => setStatus(e.target.value)}>
        <option value="">{t('Все статусы', 'Barcha holatlar', 'All statuses')}</option>
        <option value="available">{availableLabel}</option><option value="unavailable">{unavailableLabel}</option>
      </select>}
    </div>
    <div className="admin-chips">
      <button className={`admin-button${!category ? ' admin-primary' : ''}`} aria-pressed={!category} onClick={() => setCategory('')}>{t('Все', 'Barchasi', 'All')}</button>
      {categories.map(name => <button key={name} className={`admin-button${category === name ? ' admin-primary' : ''}`} aria-pressed={category === name} onClick={() => setCategory(name)}>{name}</button>)}
      <button className="admin-button admin-primary" disabled={syncing} onClick={() => openCategory('add')}>{addCategory}<AdminGlyph name="add" /></button>
      {category && <>
        <button className="admin-button admin-square" disabled={syncing} aria-label={t('Редактировать категорию', 'Kategoriyani tahrirlash', 'Edit category')} onClick={() => openCategory('edit', category)}><AdminGlyph name="edit" /></button>
        {canDeleteCategory && <button className="admin-button admin-square admin-danger" disabled={syncing} aria-label={t('Удалить категорию', 'Kategoriyani o‘chirish', 'Delete category')} onClick={() => openCategory('delete', category)}><AdminGlyph name="delete" /></button>}
      </>}
    </div>
    <div className="admin-menu-caption"><h3>{category || (dishesShown ? t('Все блюда', 'Barcha taomlar', 'All dishes') : t('Все добавки', 'Barcha qo‘shimchalar', 'All extras'))}</h3><span>{filtered.length} {t('позиций', 'ta mahsulot', 'items')}</span></div>
    {filtered.length ? <div className="admin-menu-grid">
      {filtered.map(({ item, photo, available }) => <article className="admin-panel admin-menu-card" key={item.id}>
        <div className="admin-menu-photo" data-available={available}>
          {photo ? <img src={photo} alt="" loading="lazy" /> : <span aria-hidden="true">{[...item.name.trim()][0]?.toLocaleUpperCase()}</span>}
          {dishesShown && !available && <b>{unavailableLabel}</b>}
        </div>
        <h4 title={item.name}>{item.name}</h4><small title={item.category}>{item.category || '—'}</small>
        <strong>{item.sum.toLocaleString(t('ru-RU', 'uz-UZ', 'en-GB'))} {t('сум', 'so‘m', 'sum')}</strong>
        <div className="admin-menu-card-stock">
          <span>{t('Остаток', 'Qoldiq', 'Stock')} · {item.unlimited ? t('Без ограничения', 'Cheklanmagan', 'Unlimited') : `${item.quantity} ${item.unit}`}</span>
          <button type="button" className={`ing-row-add-btn${recipes[item.mxik]?.length ? ' has-recipe' : ''}`}
            disabled={syncing} title={ingredientLabel} aria-label={`${ingredientLabel} · ${item.name}`} onClick={() => setRecipeItem(item)}>+</button>
        </div>
        <div className="admin-menu-card-actions">
          {dishesShown && <>
            <span className={`admin-badge ${available ? 'paid' : 'refunded'}`}>{available ? availableLabel : unavailableLabel}</span>
            <button role="switch" aria-checked={available} aria-label={`${t('Наличие', 'Mavjudlik', 'Availability')} · ${item.name}`} className="admin-switch" disabled={syncing} onClick={() => toggleAvailability(item.id)} />
          </>}
          <button className="admin-button admin-square" aria-label={`${edit} ${item.name}`} disabled={syncing} onClick={() => setItemEditor({ goodId: item.id })}><AdminGlyph name="edit" /></button>
          <button className="admin-button admin-square admin-danger-solid" aria-label={`${remove} ${item.name}`} disabled={syncing} onClick={() => setRemoveItem(item)}><AdminGlyph name="delete" /></button>
        </div>
      </article>)}
    </div> : <div className="admin-panel admin-empty"><AdminIcon name="menu-upload.svg" /><strong>
      {dishesShown && syncing ? t('Загружаем блюда из кабинета…', 'Taomlar kabinetdan yuklanmoqda…', 'Loading dishes from Cabinet…')
        : dishesShown ? t('Блюда не найдены', 'Taomlar topilmadi', 'No dishes found') : t('Добавки не найдены', 'Qo‘shimchalar topilmadi', 'No extras found')}
    </strong></div>}
    {itemEditor && <MenuItemEditor editor={{ ...itemEditor, onClose: () => setItemEditor(null), onSaved: item => {
      if (item.type !== itemType) { setItemType(item.type); setCategory(''); setSearch('') }
    } }} />}
    {recipeItem && <MenuRecipeDialog item={recipeItem} onClose={() => setRecipeItem(null)} onSaved={() => {
      setRecipes(loadRecipes())
      setRecipeItem(null)
      showToast(t('Ингредиенты сохранены', 'Ingredientlar saqlandi', 'Ingredients saved'))
    }} />}
    {categoryDialog && <AdminDialog title={categoryDialog.action === 'add' ? addCategory : categoryDialog.action === 'edit' ? t('Редактировать категорию', 'Kategoriyani tahrirlash', 'Edit category') : `${remove} · ${categoryDialog.name}`} onClose={() => setCategoryDialog(null)}>
      <form onSubmit={e => { e.preventDefault(); saveCategory() }}>
        {categoryDialog.action === 'delete' ? <p>{deleteCategoryMessage}</p> : <div className="admin-form single"><label>{t('Название категории', 'Kategoriya nomi', 'Category name')}<input required value={categoryName} onChange={e => { setCategoryName(e.target.value); setCategoryError('') }} /></label></div>}
        {categoryError && <div className="admin-error" role="alert">{categoryError}</div>}
        <div className="admin-dialog-actions">
          <button type="button" className="admin-button admin-danger" onClick={() => setCategoryDialog(null)}>{cancel}</button>
          <button className={`admin-button ${categoryDialog.action === 'delete' ? 'admin-danger-solid' : 'admin-primary'}`} disabled={syncing || (categoryDialog.action !== 'delete' && !categoryName.trim())}>{categoryDialog.action === 'delete' ? remove : categoryDialog.action === 'add' ? addCategory : t('Сохранить', 'Saqlash', 'Save')}</button>
        </div>
      </form>
    </AdminDialog>}
    {removeItem && <AdminDialog title={`${remove} · ${removeItem.name}`} onClose={() => setRemoveItem(null)}>
      <p>{t('Позиция будет удалена из меню.', 'Mahsulot menyudan o‘chiriladi.', 'This removes the item from the menu.')}</p>
      <div className="admin-dialog-actions">
        <button type="button" className="admin-button" onClick={() => setRemoveItem(null)}>{cancel}</button>
        <button className="admin-button admin-danger-solid" onClick={() => {
          const item = loadGoods().find(good => good.id === removeItem.id)
          if (item) deleteMenuGoods([item])
          setRemoveItem(null)
        }}>{remove}</button>
      </div>
    </AdminDialog>}
    {toast && <PosToast message={toast.message} tone={toast.tone} />}
  </div>
}
