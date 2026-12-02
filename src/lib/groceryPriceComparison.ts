import { groceryCatalog } from './groceryCatalog'

export interface GroceryPriceSnapshot {
  product_name: string
  refreshed_at: string | null
  status: 'current' | 'stale'
  offers: {
    store_key: string
    store_name: string
    price_jod: number
    in_stock: boolean | null
    source_updated_on: string | null
    checked_at?: string
  }[]
}

export async function loadGroceryOffers(productKey: string, signal?: AbortSignal): Promise<GroceryPriceSnapshot> {
  const request = groceryCatalog.rpc('grocery_price_snapshot', { p_product_key: productKey })
  const { data, error } = await (signal ? request.abortSignal(signal) : request)
  if (error || !data || !Array.isArray(data.offers)) throw new Error('Could not load store prices')
  const snapshot = data as Omit<GroceryPriceSnapshot, 'status'>
  const checked = snapshot.refreshed_at ?? snapshot.offers.reduce<string | null>((latest, offer) => {
    return offer.checked_at && (!latest || Date.parse(offer.checked_at) > Date.parse(latest)) ? offer.checked_at : latest
  }, null)
  const age = checked ? Date.now() - Date.parse(checked) : Infinity
  return { ...snapshot, refreshed_at: checked, status: age >= 0 && age < 86_400_000 ? 'current' : 'stale' }
}

export function paidPerGroceryPack(quantity: number | null, total: number | null) {
  return quantity && quantity > 0 && Number.isInteger(quantity) && total !== null && total > 0 ? total / quantity : undefined
}

const amman = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Amman', year: 'numeric', month: '2-digit', day: '2-digit' })
const day = (timestamp: number) => {
  const parts = Object.fromEntries(amman.formatToParts(timestamp).map(part => [part.type, part.value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}
const recentSource = (source: string | null, observedOn: string) => {
  if (!source) return false
  const age = Date.parse(observedOn) - Date.parse(source.slice(0, 10))
  return age >= 0 && age <= 7 * 86_400_000
}

export function compareGroceryPrice(snapshot: GroceryPriceSnapshot, paid: number, purchasedOn: string, now = Date.now()) {
  const available = snapshot.offers.filter(offer => {
    const checked = Date.parse(offer.checked_at ?? '')
    return offer.in_stock === true && Number.isFinite(offer.price_jod) && offer.price_jod > 0 &&
      Number.isFinite(checked) && checked <= now && recentSource(offer.source_updated_on, day(checked))
  })
  const purchaseDay = available.filter(offer => day(Date.parse(offer.checked_at!)) === purchasedOn)
  const current = purchasedOn <= day(now) ? available.filter(offer => now - Date.parse(offer.checked_at!) < 86_400_000) : []
  const offers = (purchaseDay.length ? purchaseDay : current)
    .sort((a, b) => a.price_jod - b.price_jod || a.store_name.localeCompare(b.store_name))
  const best = offers[0]
  if (!best) return null
  return { best, offers, onPurchaseDay: purchaseDay.length > 0, savings: Math.round((paid - best.price_jod) * 1000) / 1000 }
}
