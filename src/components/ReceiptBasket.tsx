import { useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { loadGroceryOffers } from './GroceryPrices'
import { formatCurrency } from '../lib/utils'
import { receiptDecimal } from '../lib/receipts'

interface BasketStore {
  id: string
  name: string
  total: number
}

export default function ReceiptBasket({ quantities, onBack }: { quantities: Record<string, number>; onBack: () => void }) {
  const [stores, setStores] = useState<BasketStore[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [fees, setFees] = useState<Record<string, string>>({})

  useEffect(() => {
    let active = true
    async function compare() {
      const products = Object.entries(quantities)
      const totals = new Map<string, BasketStore & { products: number }>()
      for (let offset = 0; offset < products.length && active; offset += 3) {
        const group = await Promise.all(products.slice(offset, offset + 3).map(async ([key, count]) => ({
          count, snapshot: await loadGroceryOffers(key),
        })))
        for (const { count, snapshot } of group) {
          if (snapshot.status !== 'current') throw new Error('An item could not be checked')
          for (const offer of snapshot.offers) {
            if (!offer.in_stock || !offer.source_updated_on) continue
            const store = totals.get(offer.store_key) ?? { id: offer.store_key, name: offer.store_name, total: 0, products: 0 }
            store.total += Math.round(offer.price_jod * 1000) * count
            store.products++
            totals.set(store.id, store)
          }
        }
      }
      if (active) setStores([...totals.values()].filter(store => store.products === products.length).sort((a, b) => a.total - b.total))
    }
    void compare().catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [quantities])

  return (
    <section className="space-y-4" aria-label="Basket comparison">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-gray-300"><ArrowLeft size={16} /> Back to receipt</button>
      <h2 className="text-xl font-bold text-slate-900 dark:text-white">Compare basket</h2>
      <p className="text-sm text-slate-600 dark:text-gray-300">Stores are included when every matched item has an in-stock listing. Add delivery fees to compare delivered totals.</p>
      {!stores && <p role="status" className="text-sm text-slate-600 dark:text-gray-300">{failed ? 'Some prices couldn’t be checked. Return to the receipt and try again.' : 'Checking whole-basket prices…'}</p>}
      {stores?.length === 0 && <p className="text-sm text-slate-600 dark:text-gray-300">No store has a listed price for every item in this basket.</p>}
      {stores?.map((store, index) => {
        const fee = fees[store.id]
        const delivery = fee ? receiptDecimal(fee) : null
        return (
          <section key={store.id} className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-800">
            <div className="flex justify-between gap-3 text-sm font-semibold text-slate-900 dark:text-white"><h3>{store.name}</h3><span>{formatCurrency(store.total / 1000)}</span></div>
            {index === 0 && <p className="text-xs text-emerald-700 dark:text-emerald-400">Lowest listed total before delivery</p>}
            <label className="flex items-center justify-between gap-3 text-sm text-slate-600 dark:text-gray-300">
              Delivery fee for {store.name}
              <input value={fee ?? ''} inputMode="decimal" onChange={event => setFees({ ...fees, [store.id]: event.target.value })} placeholder="JOD"
                className="w-24 rounded-lg border border-slate-200 bg-transparent px-2 py-1.5 dark:border-gray-600" />
            </label>
            {delivery !== null && <p className="text-right text-sm font-semibold">With delivery {formatCurrency(store.total / 1000 + delivery)}</p>}
          </section>
        )
      })}
    </section>
  )
}
