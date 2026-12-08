import { useEffect, useId, useState } from 'react'
import { useT } from '../i18n'
import { loadIngredients, loadIngredientCategories, loadRecipes, saveRecipes, type Ingredient } from '../services/ingredients'
import type { StockGood } from '../services/menuInventory'

export default function MenuRecipeDialog({ item, onClose, onSaved }: { item: StockGood; onClose: () => void; onSaved: () => void }) {
  const t = useT()
  const titleId = useId()
  const [ingredients] = useState(loadIngredients)
  const [recipeAdded, setRecipeAdded] = useState(() => loadRecipes()[item.mxik] ?? [])
  const [recipeSearch, setRecipeSearch] = useState('')
  const [recipeCat, setRecipeCat] = useState('Все')
  const [recipeQty, setRecipeQty] = useState<Record<number, string>>({})
  const ingredientCategories = [...new Set([...loadIngredientCategories(), ...ingredients.map(ingredient => ingredient.category)])].filter(Boolean)
  const ingById = new Map(ingredients.map(ingredient => [ingredient.id, ingredient]))
  const filteredIngredients = ingredients.filter(ingredient =>
    (recipeCat === 'Все' || ingredient.category === recipeCat) && ingredient.name.toLocaleLowerCase().includes(recipeSearch.trim().toLocaleLowerCase()))
  const ingredientSum = recipeAdded.reduce((sum, row) => sum + row.qty * (ingById.get(row.ingredientId)?.price ?? 0), 0)
  const suggestedSum = Math.max(0, Math.ceil(ingredientSum * 3 / 100) * 100)
  const fmt = (value: number) => value.toLocaleString(t('ru-RU', 'uz-UZ', 'en-GB'))

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  function addIngredient(ingredient: Ingredient) {
    const qty = Number(recipeQty[ingredient.id]?.trim() || 1)
    if (!Number.isFinite(qty) || qty <= 0) return
    setRecipeAdded(previous => previous.some(row => row.ingredientId === ingredient.id)
      ? previous : [...previous, { ingredientId: ingredient.id, qty }])
  }

  function removeAdded(id: number) {
    setRecipeAdded(previous => previous.filter(row => row.ingredientId !== id))
  }

  function saveRecipe() {
    const recipes = loadRecipes()
    if (recipeAdded.length) recipes[item.mxik] = recipeAdded
    else delete recipes[item.mxik]
    saveRecipes(recipes)
    onSaved()
  }

  return (
    <div className="ing-recipe-overlay" onClick={onClose}>
      <div className="ing-recipe-panel" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={e => e.stopPropagation()}>
        <div className="ing-recipe-header">
          <div>
            <div className="ing-recipe-title" id={titleId}>{t('Добавление ингредиента', 'Ingredient qo\'shish', 'Adding ingredient')}</div>
            <div className="ing-recipe-dish">{item.name}</div>
          </div>
          <button className="ing-recipe-close" onClick={onClose} aria-label={t('Закрыть', 'Yopish', 'Close')}>✕</button>
        </div>
  
        <div className="ing-recipe-toolbar">
          <div className="admin-search-wrap">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input className="admin-search-input" placeholder={t('Поиск ингредиента...', 'Ingredient qidirish...', 'Search ingredient...')} value={recipeSearch} onChange={e => setRecipeSearch(e.target.value)} />
          </div>
          <select className="admin-select" value={recipeCat} onChange={e => setRecipeCat(e.target.value)} style={{ minWidth: 130 }}>
            <option value="Все">{t('Все категории', 'Barcha kategoriyalar', 'All categories')}</option>
            {ingredientCategories.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
  
        <div className="ing-recipe-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th style={{ width: '24%' }}>{t('Ингредиент', 'Ingredient', 'Ingredient')}</th>
                <th style={{ width: '18%' }}>{t('Остаток', 'Qoldiq', 'Stock')}</th>
                <th style={{ width: '15%' }}>{t('Ед', 'Birlik', 'Unit')}</th>
                <th style={{ width: '27%' }}>{t('Отнимать', 'Kamaytirish', 'Deduct')}</th>
                <th style={{ width: '16%' }} />
              </tr>
            </thead>
            <tbody>
              {filteredIngredients.map(ing => (
                <tr key={ing.id}>
                  <td style={{ fontWeight: 600 }}>{ing.name}</td>
                  <td>{ing.stock}</td>
                  <td>{ing.unit}</td>
                  <td>
                    <input className="ing-qty-input" type="number" min="0" step="0.001" value={recipeQty[ing.id] ?? ''}
                      placeholder="0.1"
                      onChange={e => setRecipeQty(prev => ({ ...prev, [ing.id]: e.target.value }))} />
                  </td>
                  <td>
                    <button className={`ing-add-btn${recipeAdded.some(a => a.ingredientId === ing.id) ? ' added' : ''}`}
                      disabled={recipeAdded.some(a => a.ingredientId === ing.id)}
                      onClick={() => addIngredient(ing)}>+</button>
                  </td>
                </tr>
              ))}
              {filteredIngredients.length === 0 && (
                <tr><td colSpan={5} style={{ textAlign: 'center', color: '#94a3b8', padding: 30 }}>{t('Нет ингредиентов', 'Ingredientlar yo\'q', 'No ingredients')}</td></tr>
              )}
            </tbody>
          </table>
        </div>
  
        <div className="ing-recipe-section-title">{t('Добавленные ингредиенты', 'Qo\'shilgan ingredientlar', 'Added ingredients')}</div>
        <div className="ing-recipe-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th style={{ width: '32%' }}>{t('Ингредиенты', 'Ingredientlar', 'Ingredients')}</th>
                <th style={{ width: '26%' }}>{t('Отнимать', 'Kamaytirish', 'Deduct')}</th>
                <th style={{ width: '12%' }}>{t('Ед', 'Birlik', 'Unit')}</th>
                <th style={{ width: '20%' }}>{t('Сумма', 'Summa', 'Amount')}</th>
                <th style={{ width: '10%' }} />
              </tr>
            </thead>
            <tbody>
              {recipeAdded.map(a => {
                const ing = ingById.get(a.ingredientId)
                if (!ing) return null
                return (
                  <tr key={a.ingredientId}>
                    <td style={{ fontWeight: 600 }}>{ing.name}</td>
                    <td>
                      <span className="ing-qty-text">{a.qty}</span>
                    </td>
                    <td>{ing.unit}</td>
                    <td>{fmt((a.qty || 0) * ing.price)} {t('сум', 'so\'m', 'sum')}</td>
                    <td>
                      <button className="admin-icon-btn delete" title={t('Удалить', 'O\'chirish', 'Delete')} onClick={() => removeAdded(a.ingredientId)}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>
                      </button>
                    </td>
                  </tr>
                )
              })}
              {recipeAdded.length === 0 && (
                <tr><td colSpan={5} style={{ textAlign: 'center', color: '#94a3b8', padding: 24 }}>{t('Ничего не добавлено', 'Hech narsa qo\'shilmagan', 'Nothing added')}</td></tr>
              )}
            </tbody>
          </table>
        </div>
  
        <div className="ing-recipe-sums">
          <div className="ing-recipe-sum">
            <span className="ing-recipe-sum-icon sum-ing">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2z" /><path d="M16 14h4" /><path d="M2 11h20" /></svg>
            </span>
            <span className="ing-recipe-sum-text">
              <span className="ing-recipe-sum-label">{t('Сумма ингредиентов', 'Ingredientlar summasi', 'Ingredients cost')}</span>
              <b>{fmt(Math.round(ingredientSum))} {t('сум', 'so\'m', 'sum')}</b>
            </span>
          </div>
          <div className="ing-recipe-sum">
            <span className="ing-recipe-sum-icon sum-dish">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /></svg>
            </span>
            <span className="ing-recipe-sum-text">
              <span className="ing-recipe-sum-label">{t('Цена позиции', 'Mahsulot narxi', 'Item price')}</span>
              <b>{fmt(item.sum)} {t('сум', 'so\'m', 'sum')}</b>
            </span>
          </div>
          <div className="ing-recipe-sum">
            <span className="ing-recipe-sum-icon sum-suggest">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l1.9 5.7L19.6 10l-5.7 1.9L12 17.6l-1.9-5.7L4.4 10l5.7-1.9z" /><path d="M19 16l.9 2.6 2.6.9-2.6.9L19 23l-.9-2.6-2.6-.9 2.6-.9z" /></svg>
            </span>
            <span className="ing-recipe-sum-text">
              <span className="ing-recipe-sum-label">{t('Предлагаемая сумма', 'Taklif qilingan summa', 'Suggested amount')}</span>
              <b>{fmt(suggestedSum)} {t('сум', 'so\'m', 'sum')}</b>
            </span>
          </div>
        </div>
  
        <button className="ing-recipe-save" onClick={saveRecipe}>{t('Сохранить', 'Saqlash', 'Save')}</button>
      </div>
    </div>
  )
}
