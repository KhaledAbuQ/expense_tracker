import { createClient } from '@supabase/supabase-js'

const defaultCatalog = {
  url: 'https://ntjjnbifgpaqgmbudsih.supabase.co',
  key: 'sb_publishable_FRAM2OXoRTVrZY9h3lrRIA_gphPFw6V',
}
const customUrl = import.meta.env.VITE_GROCERY_CATALOG_URL?.trim()
const customKey = import.meta.env.VITE_GROCERY_CATALOG_KEY?.trim()
const catalog = customUrl && customKey ? { url: customUrl, key: customKey } : defaultCatalog
export const groceryCatalogUrl = catalog.url.replace(/\/+$/, '')

export const fattutaJordanStores = [
  { id: 'almukhtar_jo', name: 'Al Mukhtar Mall' },
  { id: 'alrama_jo', name: 'AlRama Mall' },
  { id: 'centro_jo', name: 'Centro' },
  { id: 'citystar_jo', name: 'City Star Mall' },
  { id: 'cozmo_jo', name: 'Cozmo' },
  { id: 'ctown_jo', name: 'C-Town' },
  { id: 'fadel_jo', name: 'Fadel Mall' },
  { id: 'falahin_jo', name: 'Souk Al Falahin' },
  { id: 'freshmarket_jo', name: 'Fresh Market' },
  { id: 'hypermax_jo', name: 'HyperMax' },
  { id: 'irbidmall_jo', name: 'Irbid Mall Grand' },
  { id: 'jet_jo', name: 'Jet' },
  { id: 'kareem_jo', name: 'Kareem Hypermarket' },
  { id: 'mce_jo', name: 'Military Consumer Establishment' },
  { id: 'mymarket_jo', name: 'My Market' },
  { id: 'safeway_jo', name: 'Safeway' },
  { id: 'sameh_jo', name: 'Sameh Mall' },
  { id: 'talabat_mart_jo', name: 'Talabat Mart' },
  { id: 'zadmart_jo', name: 'Zad Mart' },
] as const

// Only the catalog's public key is bundled. This client never loads the user's
// finance session, even if their ledger uses the same Supabase project.
export const groceryCatalog = createClient(catalog.url, catalog.key, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false, storageKey: 'pocket-groceries-public' },
})

export interface GroceryProduct {
  product_key: string
  product_name: string
  image_url: string | null
  source_url: string
}

export function normalizeGrocerySearch(search: string) {
  return search.normalize('NFKC')
    .replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 0xf))
    .replace(/(\d)(?=(?:kg|g|ml|cl|l)\b)/gi, '$1 ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 100)
}

const fields = 'product_key,product_name,image_url,source_url'
const normalized = (name: string) => normalizeGrocerySearch(name).toLowerCase()

export function groceryPackSizes(name: string) {
  return [...name.normalize('NFKC').toLowerCase().replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 0xf))
    .matchAll(/(\d+(?:[.٫]\d+)?)\s*(kg|ml|cl|g|l|كغ|كجم|غرام|جرام|جم|غ|مل|لتر)(?!\p{L})/gu)]
    .map(([, amount, unit]) => {
      const volume = /^(ml|cl|l|مل|لتر)$/.test(unit)
      const scale = /^(kg|كغ|كجم|l|لتر)$/.test(unit) ? 1000 : unit === 'cl' ? 10 : 1
      return `${Number(amount.replace('٫', '.')) * scale}${volume ? 'ml' : 'g'}`
    })
}

function trigrams(value: string) {
  const text = `  ${value} `
  return new Set(Array.from({ length: text.length - 2 }, (_, index) => text.slice(index, index + 3)))
}

function similarity(left: string, right: string) {
  const a = trigrams(left)
  const b = trigrams(right)
  let common = 0
  for (const part of a) if (b.has(part)) common++
  return 2 * common / (a.size + b.size)
}

export function grocerySimilarity(search: string, name: string) {
  const term = normalized(search)
  const title = normalized(name)
  if (!term || !title) return 0
  if (term === title) return 1
  const words = title.split(' ')
  const coverage = term.split(' ').map(word => Math.max(...words.map(candidate =>
    word === candidate ? 1 : word.length >= 4 ? similarity(word, candidate) : 0)))
  return 0.57 * coverage.reduce((sum, score) => sum + score, 0) / coverage.length + 0.4 * similarity(term, title)
}

export async function searchGroceryCatalog(search: string, signal: AbortSignal, limit = 40): Promise<GroceryProduct[]> {
  const term = normalizeGrocerySearch(search)
  if (term.length < 2) return []
  const query = () => groceryCatalog.from('grocery_products').select(fields).eq('source', 'fattuta-jo')
    .order('product_name').order('product_key').abortSignal(signal)
  const barcode = /^(?:\d{8}|\d{12,14})$/.test(term)
  const words = term.split(' ')
  let exact = query()
  if (barcode) exact = exact.eq('barcode', term)
  else for (const word of words) exact = exact.ilike('product_name', `%${word}%`)
  const { data, error } = await exact.limit(barcode ? limit : Math.max(limit, 80))
  if (error) throw new Error('Couldn’t search the shared grocery catalog.')
  if (barcode) return data ?? []

  // Retrieve candidates by fragments and rank the real catalog names locally.
  const matches = new Map((data ?? []).map(product => [product.product_key, product]))
  if (matches.size < limit && !data?.some(product => normalized(product.product_name) === normalized(term))) {
    const anchors = words.filter(word => /\p{L}/u.test(word) && word.length >= 3).sort((a, b) => b.length - a.length).slice(0, 2)
    const parts = await Promise.all(anchors.map(word => {
      const start = word.slice(0, 3)
      const end = word.slice(-3)
      return query().or([`${start}%`, `% ${start}%`, `%${end} %`, `%${end}`]
        .map(pattern => `product_name.ilike.${pattern}`).join(',')).limit(100)
    }))
    if (!matches.size && parts.length && parts.every(({ error }) => error)) throw new Error('Couldn’t search the shared grocery catalog.')
    for (const { data: candidates } of parts) {
      for (const product of candidates ?? []) matches.set(product.product_key, product)
    }
  }
  return [...matches.values()].map(product => ({ product, score: grocerySimilarity(term, product.product_name) }))
    .filter(row => row.score >= 0.31).sort((a, b) => b.score - a.score).slice(0, limit).map(row => row.product)
}
