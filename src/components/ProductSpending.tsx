import { useEffect, useState } from 'react'
import { BarChart3, ChevronDown, PieChart, ShoppingBag } from 'lucide-react'
import { endOfMonth, format, startOfMonth, subMonths } from 'date-fns'
import { groceryCatalog, normalizeGrocerySearch } from '../lib/groceryCatalog'
import { compareGroceryPrice, paidPerGroceryPack, type GroceryPriceSnapshot } from '../lib/groceryPriceComparison'
import { supabase } from '../lib/supabase'
import { subscribeFinance } from '../lib/financeCache'
import { formatCurrency, formatDate } from '../lib/utils'
import type { Category } from '../types'
import { usePurchaseOffers } from './PurchasePriceCheck'

interface PurchaseLine {
  line_number: number
  description: string
  quantity: number
  line_total_jod: number
  product_key: string | null
}

interface PurchaseReceipt {
  expense_id: string
  merchant: string
  purchased_on: string
  expense: { category_id: string | null; created_at?: string }
  items: PurchaseLine[]
}

interface SpendRow { name: string; fils: number; lines: number }
interface ProductRow extends SpendRow {
  id?: string
  latest?: { paid: number; date: string; merchant: string; order: string }
}
const panel = 'market-panel space-y-4'
const field = 'ml-2 rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm dark:border-gray-700 dark:bg-gray-800'
const pageSize = 25
const chartColors = ['#6558dd', '#19a78c', '#ef9066', '#448fc5', '#cd66ae', '#ba9133', '#7084c4', '#64748b']
const groceryCategories: [string, RegExp][] = [
  ['Household & personal care', /\b(?:detergent|cleaner|shampoo|soap|toothpaste|tissues?|diapers?|sanitizer)\b|منظف|شامبو|صابون|حفاضات|مناديل/u],
  ['Drinks', /\b(?:water|juice|cola|soda|coffee|tea|drink|energy)\b|عصير|قهوة|شاي|مشروب|مياه/u],
  ['Snacks & sweets', /\b(?:biscuit|cookies?|chocolate|chocolates|wafer|candy|chips|crisps|nutella|crackers|popcorn)\b|بسكويت|شوكولاتة|شيبس|حلوى|نوتيلا/u],
  ['Meat, fish & eggs', /\b(?:chicken|beef|lamb|turkey|tuna|salmon|fish|eggs?|mutton|meat|sausages?)\b|دجاج|لحوم|لحم|تونة|سمك|بيض/u],
  ['Dairy', /\b(?:milk|yogurt|yoghurt|cheese|labneh|butter|cream|laban)\b|حليب|لبن|لبنة|زبادي|جبن|زبدة|قشطة/u],
  ['Bakery', /\b(?:bread|buns?|croissants?|pita|toast|cake|muffins?)\b|خبز|توست|كيك|كعك/u],
  ['Fruit & vegetables', /\b(?:apples?|bananas?|oranges?|tomatoes?|potatoes?|carrots?|cucumbers?|onions?|lettuce|grapes?|lemons?|vegetables?|fruit)\b|تفاح|موز|برتقال|بندورة|طماطم|بطاطا|خيار|بصل|عنب/u],
  ['Pantry', /\b(?:rice|pasta|flour|sugar|salt|lentils?|beans?|oil|spices?|sauces?|tahini|cereal|oats)\b|رز|أرز|سكر|طحين|ملح|عدس|معكرونة|زيت|طحينة/u],
]

async function loadPurchaseReceipts(from: string, to: string, memberId: string, scope: string, signal: AbortSignal) {
  const rows: PurchaseReceipt[] = []
  while (!signal.aborted) {
    const request = supabase.from('expense_receipts')
      .select('expense_id,merchant,purchased_on,expense:expenses!inner(category_id,member_id,visibility,created_at),items:expense_receipt_items(line_number,description,quantity,line_total_jod,product_key)')
      .gte('purchased_on', from).lte('purchased_on', to).order('purchased_on', { ascending: false }).order('expense_id')
      .range(rows.length, rows.length + pageSize - 1).abortSignal(signal)
    const { data, error } = await (scope === 'personal' ? request.eq('expense.member_id', memberId) : request.eq('expense.visibility', 'household'))
    if (error) throw error
    const page = (data ?? []) as unknown as PurchaseReceipt[]
    rows.push(...page)
    if (page.length < pageSize) break
  }
  return rows
}

async function loadProductNames(keys: string[], signal: AbortSignal) {
  const names: Record<string, string> = {}
  for (let offset = 0; offset < keys.length && !signal.aborted; offset += 60) {
    const { data } = await groceryCatalog.from('grocery_products').select('product_key,product_name')
      .eq('source', 'fattuta-jo').in('product_key', keys.slice(offset, offset + 60)).abortSignal(signal)
    for (const row of data ?? []) names[row.product_key] = row.product_name
  }
  return names
}

function addSpend(rollup: Map<string, SpendRow>, key: string, name: string, amount: number) {
  const row = rollup.get(key) ?? { name, fils: 0, lines: 0 }
  rollup.set(key, { ...row, fils: row.fils + amount, lines: row.lines + 1 })
}

function bySpending<T extends SpendRow>(rows: Map<string, T>) {
  return [...rows].sort(([, a], [, b]) => b.fils - a.fils || a.name.localeCompare(b.name))
}

function CategoryChart({ rows, total }: { rows: Map<string, SpendRow>; total: number }) {
  const title = 'Product categories by spending'
  const ordered = bySpending(rows)
  let position = 0
  const stops = ordered.map(([, row], index) => {
    const start = position
    if (total > 0) position += row.fils / total * 100
    return `${chartColors[index % chartColors.length]} ${start}% ${position}%`
  }).join(', ')
  return (
    <section className={panel} aria-label={title}>
      <h3 className="flex items-center gap-2 font-semibold"><PieChart size={17} aria-hidden="true" /> {title}</h3>
      {total > 0 && <div aria-hidden="true" className="market-donut" style={{ background: `conic-gradient(${stops})` }}>
        <div><strong>{Math.round(ordered[0][1].fils / total * 100)}%</strong><span>Top category</span></div>
      </div>}
      <ul className="space-y-2 text-sm">
        {ordered.map(([key, row], index) => (
          <li key={key} className="flex items-center gap-2">
            <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: chartColors[index % chartColors.length] }} />
            <span className="min-w-0 flex-1 break-words">{row.name}</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">{total > 0 ? Math.round(row.fils / total * 100) : 0}%</span>
            <strong className="whitespace-nowrap tabular-nums">{formatCurrency(row.fils / 1000)}</strong>
          </li>
        ))}
      </ul>
    </section>
  )
}

function ProductPrice({ row, snapshot }: { row: ProductRow; snapshot: GroceryPriceSnapshot | null | undefined }) {
  const purchase = row.latest
  if (!row.id || !purchase) return <p className="text-xs text-slate-500 dark:text-slate-400">
    {row.id ? 'No per-pack purchase price available' : 'Match this item to check store prices'}
  </p>
  const comparison = snapshot && compareGroceryPrice(snapshot, purchase.paid, purchase.date)
  return (
    <div className="market-price-box space-y-2">
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div><span className="market-price-label">Last paid / pack</span><strong>{formatCurrency(purchase.paid)}</strong></div>
        <div><span className="market-price-label">{comparison?.onPurchaseDay ? 'Best that day' : 'Best available now'}</span>
          <strong>{comparison ? formatCurrency(comparison.best.price_jod) : '—'}</strong></div>
      </div>
      {comparison ? <>
        <p className={`text-xs font-semibold ${comparison.savings > 0 ? 'text-orange-800 dark:text-orange-300' : 'text-emerald-800 dark:text-emerald-300'}`}>
          {comparison.savings > 0 ? `${comparison.onPurchaseDay ? 'Cheaper by' : 'Cheaper now by'} ${formatCurrency(comparison.savings)} per pack`
            : comparison.onPurchaseDay ? comparison.savings === 0 ? 'You matched the best observed price' : 'You beat the best observed price'
              : comparison.savings === 0 ? 'You paid the same as the best current offer' : 'You paid less than the best current offer'}
        </p>
        <p className="text-xs text-slate-600 dark:text-slate-300">{comparison.best.store_name} · {comparison.onPurchaseDay
          ? `Observed ${formatDate(purchase.date)}` : 'Checked in the last 24 hours'}</p>
        <details>
          <summary className="market-store-summary"><ChevronDown size={14} aria-hidden="true" /> Compare {comparison.offers.length} {comparison.offers.length === 1 ? 'store' : 'stores'}</summary>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">You paid {formatCurrency(purchase.paid)} at {purchase.merchant} on {formatDate(purchase.date)}.</p>
          <ul aria-label="Comparable store offers" className="mt-2 space-y-1 text-xs">
            {comparison.offers.map((offer, index) => <li key={offer.store_key} className="flex justify-between gap-2">
              <span>{offer.store_name}{index === 0 && <span className="ml-1 text-slate-500 dark:text-slate-400">· lowest</span>}</span>
              <strong className="whitespace-nowrap tabular-nums">{formatCurrency(offer.price_jod)}</strong>
            </li>)}
          </ul>
        </details>
      </> : <p className="text-xs text-slate-500 dark:text-slate-400">{snapshot === undefined ? 'Checking store prices…'
        : snapshot === null ? 'Store prices are unavailable' : 'No recent, in-stock store prices'}</p>}
    </div>
  )
}

function ProductList({ rows }: { rows: Map<string, ProductRow> }) {
  const [expanded, setExpanded] = useState(false)
  const ordered = bySpending(rows)
  const visible = ordered.slice(0, expanded ? undefined : 8)
  const offers = usePurchaseOffers(visible.flatMap(([, row]) => row.id && row.latest ? [row.id] : []))
  const highest = ordered[0]?.[1].fils ?? 0
  const title = 'Products by spending'
  return (
    <section className={panel} aria-label={title}>
      <h3 className="flex items-center gap-2 font-semibold"><BarChart3 size={18} aria-hidden="true" /> {title}</h3>
      <ul className="space-y-3 text-sm">
        {visible.map(([key, row]) => <li key={key} className="market-product-card space-y-2">
          <div className="flex justify-between gap-2">
            <span className="min-w-0 break-words font-semibold">{row.name}</span>
            <strong className="shrink-0 whitespace-nowrap tabular-nums">{formatCurrency(row.fils / 1000)}</strong>
          </div>
          <div aria-hidden="true" className="market-product-bar"><span style={{ width: `${highest > 0 ? row.fils / highest * 100 : 0}%` }} /></div>
          <ProductPrice row={row} snapshot={row.id ? offers[row.id] : undefined} />
        </li>)}
      </ul>
      {ordered.length > 8 && <button type="button" className="text-sm font-semibold text-indigo-700 dark:text-indigo-300"
        onClick={() => setExpanded(value => !value)}>{expanded ? 'Show fewer products' : 'Show all products'}</button>}
    </section>
  )
}

export default function ProductSpending({ memberId, categories }: { memberId: string; categories: Category[] }) {
  const [month, setMonth] = useState('current')
  const [scope, setScope] = useState('personal')
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ key: string; receipts: PurchaseReceipt[]; names: Record<string, string> } | null>(null)
  const [failed, setFailed] = useState('')
  const selected = month === 'current' ? new Date() : subMonths(new Date(), 1)
  const from = format(startOfMonth(selected), 'yyyy-MM-dd')
  const to = format(endOfMonth(selected), 'yyyy-MM-dd')
  const key = JSON.stringify([from, to, scope, memberId, revision])
  const current = result?.key === key ? result : null

  useEffect(() => subscribeFinance(resource => {
    if (resource === 'expenses') setRevision(value => value + 1)
  }), [])

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      const receipts = await loadPurchaseReceipts(from, to, memberId, scope, controller.signal)
      if (controller.signal.aborted) return
      setResult({ key, receipts, names: {} })
      const ids = [...new Set(receipts.flatMap(row => row.items.flatMap(item => item.product_key ? [item.product_key] : [])))]
      const names = await loadProductNames(ids, controller.signal)
      if (!controller.signal.aborted) setResult({ key, receipts, names })
    }
    void load().catch(() => { if (!controller.signal.aborted) setFailed(key) })
    return () => controller.abort()
  }, [from, key, memberId, scope, to])

  const products = new Map<string, ProductRow>()
  const categorySpend = new Map<string, SpendRow>()
  const categoryNames = new Map(categories.map(category => [category.id, category.name]))
  let total = 0
  for (const receipt of current?.receipts ?? []) {
    const categoryId = receipt.expense.category_id ?? ''
    for (const item of receipt.items) {
      const id = item.product_key
      const name = (id && current?.names[id]) || item.description
      const fils = Math.round(Number(item.line_total_jod) * 1000)
      total += fils
      const productKey = id ?? (normalizeGrocerySearch(name).toLowerCase() || name.toLowerCase())
      const product = products.get(productKey) ?? { name, id: id ?? undefined, fils: 0, lines: 0 }
      const paid = paidPerGroceryPack(Number(item.quantity), Number(item.line_total_jod))
      const order = [receipt.purchased_on, receipt.expense.created_at ?? '', receipt.expense_id, String(item.line_number).padStart(3, '0')].join(':')
      const latest = paid !== undefined && (!product.latest || order > product.latest.order)
        ? { paid, date: receipt.purchased_on, merchant: receipt.merchant, order }
        : product.latest
      products.set(productKey, { ...product, fils: product.fils + fils, lines: product.lines + 1, latest })
      const itemCategory = groceryCategories.find(([, pattern]) => pattern.test(normalizeGrocerySearch(name).toLowerCase()))?.[0]
        ?? categoryNames.get(categoryId) ?? 'Other items'
      addSpend(categorySpend, itemCategory, itemCategory, fils)
    }
  }

  return (
    <section aria-label="Product spending" className="space-y-4">
      <div className="market-filter flex flex-wrap gap-3">
        <label className="text-sm font-medium">Scope<select className={field} value={scope} onChange={event => setScope(event.target.value)}>
          <option value="personal">Personal</option><option value="household">Household</option>
        </select></label>
        <label className="text-sm font-medium">Period<select className={field} value={month} onChange={event => setMonth(event.target.value)}>
          <option value="current">This month</option><option value="previous">Last month</option>
        </select></label>
      </div>
      {!current && (failed === key
        ? <p role="alert" className="text-sm">Couldn’t load product spending. <button type="button" className="underline" onClick={() => setRevision(value => value + 1)}>Try again</button></p>
        : <p role="status" className="text-sm">Loading product spending…</p>)}
      {current && !products.size && <p className="text-sm">Save a receipt with items to see your product spending here.</p>}
      {!!products.size && <>
        <section className="market-hero market-spending space-y-2">
          <div className="flex items-center gap-3"><span className="market-icon"><ShoppingBag size={20} aria-hidden="true" /></span>
            <h2 className="text-sm font-semibold">Total on receipt items</h2></div>
          <p className="text-3xl font-bold tracking-tight tabular-nums">{formatCurrency(total / 1000)}</p>
          <p className="text-sm">{products.size} {products.size === 1 ? 'product' : 'products'} · {current?.receipts.length} {current?.receipts.length === 1 ? 'receipt' : 'receipts'}</p>
        </section>
        <CategoryChart rows={categorySpend} total={total} />
        <ProductList key={key} rows={products} />
      </>}
    </section>
  )
}
