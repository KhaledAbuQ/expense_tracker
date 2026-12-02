import { useEffect, useState } from 'react'
import { ArrowLeft, ChevronDown, ChevronRight, ExternalLink, RefreshCw, Search, ShoppingBasket, Store } from 'lucide-react'
import { fattutaJordanStores, normalizeGrocerySearch, searchGroceryCatalog, type GroceryProduct } from '../lib/groceryCatalog'
import { canRefreshPricesFromPhone, refreshPricesFromPhone } from '../lib/groceryPhoneImport'
import { searchGroceriesWithAlternatives, type ReceiptProductMatch } from '../lib/receiptProductMatches'
import { loadGroceryOffers, type GroceryPriceSnapshot } from '../lib/groceryPriceComparison'
import { PriceCheckResult } from './PurchasePriceCheck'

export type { GroceryProduct } from '../lib/groceryCatalog'

export { loadGroceryOffers } from '../lib/groceryPriceComparison'

const money = new Intl.NumberFormat('en-JO', { minimumFractionDigits: 3, maximumFractionDigits: 3 })
const dates = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'Asia/Amman' })
const checkTimes = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Amman' })
const buttonStyle = 'inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200'

function ProductImage({ product, large = false }: { product: GroceryProduct; large?: boolean }) {
  return (
    <div className={`relative grid shrink-0 place-items-center overflow-hidden rounded-xl bg-slate-100 text-slate-400 dark:bg-gray-800 ${large ? 'h-24 w-24' : 'h-12 w-12'}`}>
      <ShoppingBasket size={large ? 30 : 18} aria-hidden="true" />
      {product.image_url && (
        <img
          src={product.image_url}
          alt=""
          loading={large ? 'eager' : 'lazy'}
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full bg-white object-contain p-1"
          onError={event => { event.currentTarget.hidden = true }}
        />
      )}
    </div>
  )
}

export function ProductOffers({ product, onBack, paidPerPack, purchasedOn }: {
  product: GroceryProduct
  onBack: () => void
  paidPerPack?: number
  purchasedOn?: string
}) {
  const [snapshot, setSnapshot] = useState<GroceryPriceSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [phoneAllowed, setPhoneAllowed] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshMessage, setRefreshMessage] = useState('')

  useEffect(() => {
    let active = true
    void canRefreshPricesFromPhone().then(allowed => { if (active) setPhoneAllowed(allowed) }).catch(() => {})
    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(false)
    async function loadOffers() {
      try {
        const result = await loadGroceryOffers(product.product_key)
        if (!active) return
        setSnapshot(result)
      } catch {
        if (active) setError(true)
      } finally {
        if (active) setLoading(false)
      }
    }
    void loadOffers()
    return () => { active = false }
  }, [product.product_key, attempt])

  async function refreshFromPhone() {
    setRefreshing(true)
    setRefreshMessage('')
    try {
      await refreshPricesFromPhone(product.product_key)
      const latest = await loadGroceryOffers(product.product_key)
      setSnapshot(latest)
      setError(false)
      setRefreshMessage('Shared prices updated.')
    } catch (error) {
      setRefreshMessage(error instanceof Error ? error.message : 'Could not refresh from this phone.')
    } finally {
      setRefreshing(false)
    }
  }

  const lowest = snapshot?.offers.reduce<number | null>((price, offer) =>
    offer.in_stock === true && (price === null || offer.price_jod < price) ? offer.price_jod : price, null)

  return (
    <section aria-label="Store prices" className="space-y-4">
      <button type="button" onClick={onBack} className={buttonStyle}><ArrowLeft size={16} /> {paidPerPack === undefined ? 'Back to search' : 'Back to receipt'}</button>
      <div className="market-hero market-groceries flex items-center gap-4">
        <ProductImage product={product} large />
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">{snapshot?.product_name ?? product.product_name}</h2>
          <a href={product.source_url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm font-medium text-indigo-600 dark:text-indigo-300">View on Fattuta</a>
        </div>
      </div>
      {paidPerPack !== undefined && (
        <p className="text-sm font-medium text-slate-900 dark:text-white">You paid {money.format(paidPerPack)} JOD per pack</p>
      )}
      {snapshot && paidPerPack !== undefined && purchasedOn && <PriceCheckResult snapshot={snapshot} paid={paidPerPack} purchasedOn={purchasedOn} />}
      {phoneAllowed && (
        <button type="button" onClick={() => void refreshFromPhone()} disabled={refreshing || loading} className={`${buttonStyle} disabled:opacity-50`}>
          <RefreshCw size={16} aria-hidden="true" /> {refreshing ? 'Refreshing from this phone…' : 'Refresh prices from this phone'}
        </button>
      )}
      {refreshMessage && <p role="status" className="text-sm text-slate-600 dark:text-gray-300">{refreshMessage}</p>}
      {loading && <p role="status" className="text-sm text-slate-600 dark:text-gray-300">Loading saved store prices…</p>}
      {error && <p role="status" className="text-sm text-slate-600 dark:text-gray-300">Couldn’t load store prices.</p>}
      {!loading && snapshot?.refreshed_at && (
        <p className="text-sm text-slate-600 dark:text-gray-300">Last checked {checkTimes.format(new Date(snapshot.refreshed_at))} (Amman){snapshot.status === 'stale' && ' · Saved prices may be out of date'}</p>
      )}
      {!loading && snapshot?.offers.length === 0 && !error && <p className="text-sm text-slate-600 dark:text-gray-300">No store prices have been saved for this product.</p>}
      {!loading && (error || snapshot?.status === 'stale') && (
        <button type="button" disabled={refreshing} onClick={() => setAttempt(value => value + 1)} className={buttonStyle}>Reload saved prices</button>
      )}
      {!!snapshot?.offers.length && (
        <ul className="market-panel market-offer-list divide-y divide-slate-100 dark:divide-gray-700">
          {snapshot.offers.map(offer => (
            <li key={offer.store_key} className="flex justify-between gap-3 px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">{offer.store_name}</p>
                <p className="text-xs text-slate-500 dark:text-gray-400">
                  {offer.in_stock === false && 'Out of stock · '}
                  {offer.source_updated_on ? dates.format(new Date(offer.source_updated_on)) : 'Update date unavailable'}
                </p>
              </div>
              <div className="text-right">
                <span className="whitespace-nowrap text-sm font-semibold tabular-nums text-slate-900 dark:text-white">{money.format(offer.price_jod)} JOD</span>
                {offer.in_stock === true && offer.price_jod === lowest && <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">Lowest saved price</p>}
                {paidPerPack !== undefined && snapshot.status === 'current' && offer.in_stock && offer.source_updated_on
                  && Math.round((paidPerPack - offer.price_jod) * 1000) > 0 && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400">{money.format(paidPerPack - offer.price_jod)} less per pack</p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default function GroceryPrices({ onBack, initialSearch = '', onChoose, backLabel, receiptMatch, onRetryMatch, allowDeepSeek = true }: {
  onBack?: () => void
  initialSearch?: string
  onChoose?: (product: GroceryProduct) => void
  backLabel?: string
  receiptMatch?: ReceiptProductMatch
  onRetryMatch?: () => void
  allowDeepSeek?: boolean
}) {
  const [search, setSearch] = useState(initialSearch)
  const [selected, setSelected] = useState<GroceryProduct | null>(null)
  const [result, setResult] = useState<{ term: string; rows: GroceryProduct[]; error?: string } | null>(null)
  const [assistedTerm, setAssistedTerm] = useState('')
  const [assistState, setAssistState] = useState<{ term: string; message: string } | null>(null)
  const term = normalizeGrocerySearch(search)
  const showingReceiptMatch = Boolean(receiptMatch) && term.toLowerCase() === normalizeGrocerySearch(initialSearch).toLowerCase()

  useEffect(() => {
    if (term.length < 2 || showingReceiptMatch) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const rows = await searchGroceryCatalog(term, controller.signal)
        if (controller.signal.aborted) return
        setResult({ term, rows })
        if (assistedTerm === term) {
          setAssistState({ term, message: 'Checking alternate names and ranking matches…' })
          try {
            const ranked = await searchGroceriesWithAlternatives(term, rows, controller.signal)
            if (controller.signal.aborted) return
            setResult({ term, rows: ranked })
            setAssistState({ term, message: '' })
          } catch (error) {
            if (!controller.signal.aborted) setAssistState({ term, message: error instanceof Error ? error.message : 'DeepSeek search is unavailable.' })
          }
        }
      } catch {
        if (!controller.signal.aborted) setResult({ term, rows: [], error: 'Couldn’t search the shared grocery catalog.' })
      }
    }, 200)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [assistedTerm, term, showingReceiptMatch])

  if (selected) return <ProductOffers key={selected.product_key} product={selected} onBack={() => setSelected(null)} />

  const matches = result?.term === term ? result : null
  const receiptProducts = receiptMatch && 'products' in receiptMatch ? receiptMatch.products : []
  const rows = showingReceiptMatch ? receiptProducts : term.length >= 2 ? matches?.rows ?? [] : []
  return (
    <section aria-label="Grocery prices" className="space-y-4">
      {onBack && <button type="button" onClick={onBack} className={buttonStyle}><ArrowLeft size={16} /> {backLabel ?? (onChoose ? 'Back to receipt' : 'Back to More')}</button>}
      <div className="market-hero market-groceries space-y-3">
        <div className="flex items-center gap-3"><span className="market-icon"><ShoppingBasket size={22} aria-hidden="true" /></span>
          <h2 className="text-2xl font-bold tracking-tight">{onChoose ? 'Match a grocery product' : 'Grocery prices'}</h2></div>
        {onChoose && <p className="text-sm text-slate-700 dark:text-slate-200">Choose the same brand, variant, and pack size as the receipt.</p>}
        <div className="relative">
        <Search size={18} className="pointer-events-none absolute left-3 top-3.5 text-slate-400" aria-hidden="true" />
        <input
          type="search"
          aria-label="Search groceries"
          placeholder="Search by product or brand"
          value={search}
          onChange={event => { setSearch(event.target.value); setAssistedTerm(''); setAssistState(null) }}
          onKeyDown={event => { if (allowDeepSeek && event.key === 'Enter') setAssistedTerm(term) }}
          className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-10 pr-3 text-sm text-slate-900 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
        />
        </div>
        {allowDeepSeek && !showingReceiptMatch && term.length >= 2 && <button type="button" className={buttonStyle} onClick={() => setAssistedTerm(term)}>Search with DeepSeek</button>}
      </div>
      {!onChoose && (
        <details className="market-panel">
          <summary className="market-store-summary">
            <Store size={17} aria-hidden="true" />
            <span className="ml-1 flex-1 text-sm">All {fattutaJordanStores.length} Fattuta stores</span>
            <ChevronDown size={16} aria-hidden="true" />
          </summary>
          <p className="mb-2 mt-1 text-sm text-slate-600 dark:text-slate-300">Open a store’s price page on Fattuta.</p>
          <ul aria-label="Fattuta stores in Jordan" className="divide-y divide-slate-100 dark:divide-slate-700">
            {fattutaJordanStores.map(store => (
              <li key={store.id}>
                <a className="flex min-h-11 items-center justify-between gap-2 py-2 text-sm font-medium hover:underline"
                  href={`https://fattuta.com/jo/en/stores/${store.id}`} target="_blank" rel="noreferrer">
                  {store.name}<ExternalLink className="shrink-0" size={14} aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}
      {!showingReceiptMatch && assistState?.term === term && assistState.message && (
        <p className="text-sm text-slate-600 dark:text-gray-300" role="status">{assistState.message}</p>
      )}
      {showingReceiptMatch ? (
        <div role="status" className="space-y-2 text-sm text-slate-600 dark:text-gray-300">
          {receiptMatch?.kind === 'loading' && <p>Looking for catalog matches…</p>}
          {receiptMatch?.kind === 'suggested' && <p>DeepSeek’s best match is listed first.</p>}
          {receiptMatch?.kind === 'none' && <p>No catalog products found. Try searching by brand or product type.</p>}
          {receiptMatch?.kind === 'error' && <>
            <p>{receiptMatch.message}</p>
            {onRetryMatch && <button type="button" className={buttonStyle} onClick={onRetryMatch}>Retry suggestions</button>}
          </>}
        </div>
      ) : term.length >= 2 && (!matches || matches.rows.length === 0) && (
        <p role="status" className="text-sm text-slate-600 dark:text-gray-300">
          {matches ? matches.error ?? 'No matching products. Try a brand or a shorter name.' : 'Searching…'}
        </p>
      )}
      {!!rows.length && (
        <ul className="space-y-2">
          {rows.map(product => (
            <li key={product.product_key}>
              <button type="button" onClick={() => onChoose ? onChoose(product) : setSelected(product)} className="market-panel market-result flex w-full items-center gap-3 text-left text-sm font-semibold text-slate-900 dark:text-white">
                <ProductImage product={product} />
                <span className="min-w-0 flex-1 break-words">{product.product_name}</span>
                <ChevronRight size={16} className="shrink-0 text-slate-400" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
