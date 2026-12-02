import { useEffect, useState } from 'react'
import { compareGroceryPrice, loadGroceryOffers, type GroceryPriceSnapshot } from '../lib/groceryPriceComparison'
import { formatCurrency } from '../lib/utils'

export function PriceCheckResult({ snapshot, paid, purchasedOn }: {
  snapshot: GroceryPriceSnapshot
  paid: number
  purchasedOn: string
}) {
  const comparison = compareGroceryPrice(snapshot, paid, purchasedOn)
  if (!comparison) return <p className="text-xs text-slate-500 dark:text-gray-400">No recent, in-stock prices available to compare.</p>
  const { best, onPurchaseDay, savings } = comparison
  return (
    <div className="space-y-1 rounded-lg bg-slate-50 p-2 text-xs dark:bg-gray-900/70">
      <p className="font-semibold">
        {onPurchaseDay
          ? savings > 0 ? `Cheaper by ${formatCurrency(savings)} per pack`
            : savings === 0 ? 'You matched the best observed price' : 'You beat the best observed price'
          : savings > 0 ? `Cheaper now by ${formatCurrency(savings)} per pack`
            : 'Your purchase price is as good as or better than current offers'}
      </p>
      <p className="text-slate-600 dark:text-gray-300">
        {best.store_name} · {formatCurrency(best.price_jod)} per pack · {onPurchaseDay ? 'Observed on purchase date' : 'Checked within the last 24 hours'}
      </p>
    </div>
  )
}

export function usePurchaseOffers(productKeys: string[]) {
  const key = JSON.stringify([...new Set(productKeys)].sort())
  const [offers, setOffers] = useState<Record<string, GroceryPriceSnapshot | null>>({})
  useEffect(() => {
    const controller = new AbortController()
    const keys = JSON.parse(key) as string[]
    async function load() {
      for (let offset = 0; offset < keys.length && !controller.signal.aborted; offset += 6) {
        const rows = await Promise.all(keys.slice(offset, offset + 6).map(async productKey =>
          [productKey, await loadGroceryOffers(productKey, controller.signal).catch(() => null)] as const))
        if (!controller.signal.aborted) setOffers(previous => ({ ...previous, ...Object.fromEntries(rows) }))
      }
    }
    void load()
    return () => controller.abort()
  }, [key])
  return offers
}

export default function PurchasePriceCheck({ snapshot, paid, purchasedOn }: {
  snapshot: GroceryPriceSnapshot | null | undefined
  paid: number | undefined
  purchasedOn: string
}) {
  if (paid === undefined) return <p className="text-xs text-slate-500 dark:text-gray-400">Price comparisons require a per-pack purchase price.</p>
  if (snapshot === undefined) return <p role="status" className="text-xs text-slate-500 dark:text-gray-400">Checking store prices…</p>
  if (snapshot === null) return <p className="text-xs text-slate-500 dark:text-gray-400">Store prices are unavailable.</p>
  return <PriceCheckResult snapshot={snapshot} paid={paid} purchasedOn={purchasedOn} />
}
