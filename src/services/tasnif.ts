const TASNIF_API = 'https://tasnif.soliq.uz/api'
const MXIK_CODE = /^\d{17}$/
const SEARCH_LIMIT = 20

interface TasnifPackage {
  id?: string | number
  code?: string | number
  packageCode?: string | number
  okeiCode?: string | number
  name?: string
  unitName?: string
  containerName?: string
  nameLat?: string
  nameUz?: string
  nameRu?: string
}

interface CatalogRow {
  mxikCode: string
  name?: string
  subPositionName?: string
  positionName?: string
  fullName?: string
}

interface PosRow {
  mxik?: string
  mxikCode?: string
  name?: string
  positionName?: string
  internalCode?: string | null
  packages?: TasnifPackage[] | null
  label?: string | number | boolean
  hasMark?: string | number | boolean
  marked?: string | number | boolean
  marking?: string | number | boolean
  hasMarking?: string | number | boolean
  obligatoryMarking?: string | number | boolean
  cashSale?: string | number
}

interface TasnifResponse<T> {
  success: boolean
  data?: T | null
}

export interface MxikOption {
  mxikCode: string
  name: string
  details?: { markingValue: number; cashSale: number; barcode: string; packages: TasnifPackage[] }
}

async function request<T>(path: string, signal: AbortSignal): Promise<TasnifResponse<T>> {
  const response = await fetch(`${TASNIF_API}/${path}`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
  })
  if (!response.ok) throw new Error(`Tasnif HTTP ${response.status}`)
  const body: TasnifResponse<T> = await response.json()
  if (!body?.success) throw new Error('Tasnif request failed')
  return body
}

const cyrillic: Record<string, string> = {
  "o'": 'ў', "g'": 'ғ', sh: 'ш', ch: 'ч', yo: 'ё', yu: 'ю', ya: 'я', zh: 'ж', kh: 'х',
  a: 'а', b: 'б', c: 'с', d: 'д', e: 'е', f: 'ф', g: 'г', h: 'ҳ', i: 'и', j: 'ж', k: 'к', l: 'л', m: 'м',
  n: 'н', o: 'о', p: 'п', q: 'қ', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', x: 'х', y: 'й', z: 'з',
}

const words = (value: string): string[] => value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

export async function searchMxikByName(query: string, signal: AbortSignal): Promise<MxikOption[]> {
  // Search both spellings so a Latin query can find catalogue positions indexed in Cyrillic.
  const alternate = query.toLowerCase().replace(/[ʻʼ‘’`]/g, "'")
    .replace(/o'|g'|sh|ch|yo|yu|ya|zh|kh|[a-z]/g, word => cyrillic[word] || word)
  const variants = alternate === query.toLowerCase() ? [query] : [query, alternate]
  const results = await Promise.allSettled(variants.map(async search => {
    const params = new URLSearchParams({ search, lang: 'uz', page: '0', size: String(SEARCH_LIMIT) })
    const { data } = await request<CatalogRow[]>(`cls-api/elasticsearch/search?${params}`, signal)
    return Array.isArray(data) ? data : []
  }))
  signal.throwIfAborted()
  const pages = results.filter(result => result.status === 'fulfilled')
  if (!pages.length) throw new Error('Tasnif search failed')

  const searchWords = variants.map(words).filter(tokens => tokens.length)
  const matches = (value: string) => {
    const tokens = words(value)
    return searchWords.some(term => term.every(word => tokens.includes(word)))
  }
  const candidates = pages.flatMap(result => result.value)
    .filter(row => typeof row?.mxikCode === 'string' && MXIK_CODE.test(row.mxikCode))
    .map(row => ({
      mxikCode: row.mxikCode,
      name: row.name || row.subPositionName || row.positionName || '',
      // A match in the product type takes precedence over a match in a brand or a longer word.
      rank: matches(row.subPositionName || '') ? 0 : matches(row.fullName || row.name || '') ? 1 : 2,
    }))
    .sort((a, b) => a.rank - b.rank)
  const options = new Map<string, MxikOption>()
  for (const { mxikCode, name } of candidates) {
    if (!options.has(mxikCode)) options.set(mxikCode, { mxikCode, name })
    if (options.size === SEARCH_LIMIT) break
  }
  return [...options.values()]
}

export async function searchMxikByCode(code: string, tin: string, terminalId: string, signal: AbortSignal): Promise<MxikOption[]> {
  const params = new URLSearchParams({ mxikCode: code, lang: 'uz' })
  if (tin) params.set('tin', tin)
  if (terminalId) params.set('terminalId', terminalId)
  const { data } = await request<PosRow | PosRow[]>(`cl-api/integration-mxik/get/information?${params}`, signal)
  const rows = Array.isArray(data) ? data : data ? [data] : []
  return rows.flatMap(row => {
    const mxikCode = row?.mxik || row?.mxikCode || ''
    if (typeof mxikCode !== 'string' || !MXIK_CODE.test(mxikCode) || !mxikCode.startsWith(code)) return []
    const barcode = typeof row.internalCode === 'string' ? row.internalCode.trim() : ''
    return [{
      mxikCode, name: row.name || row.positionName || '',
      details: {
        markingValue: Number(row.label ?? row.hasMark ?? row.marked ?? row.marking ?? row.hasMarking ?? row.obligatoryMarking ?? 0) || 0,
        cashSale: Number(row.cashSale ?? 0) || 0,
        barcode: barcode === 'null' ? '' : barcode,
        packages: Array.isArray(row.packages) ? row.packages : [],
      },
    }]
  })
}

export async function loadMxikUnits(code: string, packages: TasnifPackage[], signal: AbortSignal) {
  // History can contain valid units absent from the POS response.
  const history = await request<{ packageNames?: TasnifPackage[] }>(
    `cls-api/integration-mxik/get/history/${encodeURIComponent(code)}`, signal,
  ).catch(() => null)
  signal.throwIfAborted()
  const historyPackages = history?.data?.packageNames
  const units = new Map<string, string>()
  for (const pkg of [...(Array.isArray(historyPackages) ? historyPackages : []), ...packages]) {
    if (!pkg) continue
    const name = [pkg.name, pkg.unitName, pkg.containerName, pkg.nameLat, pkg.nameUz, pkg.nameRu]
      .find(value => typeof value === 'string' && value.trim())
    if (!name || /миллилитр|millilitr/i.test(name)) continue
    const packageCode = String(pkg.id || pkg.code || pkg.packageCode || pkg.okeiCode || '')
    if (!units.get(name)) units.set(name, packageCode)
  }
  return Array.from(units, ([name, code]) => ({ name, code }))
}
