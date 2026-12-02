import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { groceryCatalog, groceryCatalogUrl } from './groceryCatalog'
import { getActiveSupabaseConfig, supabase } from './supabase'

const productPath = /^\/jo\/en\/product\/[^/]+-(fs[a-z0-9]{6,24})$/
const storePath = /^\/jo\/en\/stores\/([a-z0-9_-]{1,80})$/
const columns = ['Store', 'Price', 'Availability', 'Last updated']

function productUrl(value: string, productKey: string) {
  const source = new URL(value)
  if (source.origin !== 'https://fattuta.com' || source.username || source.password || source.search || source.hash
    || productPath.exec(source.pathname)?.[1] !== productKey) {
    throw new Error('The catalog returned an unexpected product address.')
  }
  return source.href
}

export function parsePhoneProductPage(html: string, sourceUrl: string) {
  const template = document.createElement('template')
  template.innerHTML = html
  const page = template.content
  let metadata: Record<string, unknown> | undefined
  for (const script of page.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const data = JSON.parse(script.textContent ?? '')
      if (data?.['@type'] === 'Product' && data.url === sourceUrl) { metadata = data; break }
    } catch {
      // The page can contain other structured data alongside its product record.
    }
  }
  const name = typeof metadata?.name === 'string' ? metadata.name.trim() : ''
  if (!metadata || !name || name.length > 250) throw new Error('The phone could not identify this Fattuta product page.')
  const barcode = ['gtin8', 'gtin12', 'gtin13', 'gtin14', 'gtin']
    .map(field => String(metadata[field] ?? '')).find(value => /^(?:\d{8}|\d{12,14})$/.test(value)) ?? null
  const pack = name.match(/(?:^|[ ,])(\d+(?:\.\d+)?\s*(?:kg|g|ml|cl|l))\s*$/i)?.[1] ?? null
  const tables = Array.from(page.querySelectorAll('table'))
  const table = tables.find(candidate => {
    const headings = Array.from(candidate.querySelectorAll('thead th'), cell => cell.textContent?.trim())
    return columns.every(column => headings.includes(column))
  })
  if (!table) throw new Error('Fattuta did not include a store price table for this product.')
  const headers = Array.from(table.querySelectorAll('thead th'), cell => cell.textContent?.trim())
  const indexes = columns.map(column => headers.indexOf(column))
  const stores = new Set<string>()
  const offers = Array.from(table.querySelectorAll('tbody tr')).flatMap(row => {
    const cells = Array.from(row.children)
    if (cells.length !== headers.length) throw new Error('Fattuta returned an unexpected store price table.')
    const [store, price, availability, updated] = indexes.map(index => cells[index])
    const stock = availability.textContent?.trim().toLowerCase()
    const amount = price.textContent?.trim().match(/^(\d{1,7}(?:\.\d{1,3})?)\s+JOD$/)?.[1]
    if (!amount) {
      if (stock === 'in stock') throw new Error('An in-stock offer was missing a valid JOD price.')
      return []
    }
    const link = new URL(store.querySelector('a')?.getAttribute('href') ?? '', sourceUrl)
    const storeKey = link.origin === 'https://fattuta.com' && !link.search && !link.hash && storePath.exec(link.pathname)?.[1]
    const storeName = store.textContent?.trim() ?? ''
    if (!storeKey || !storeName || storeName.length > 120 || stores.has(storeKey)) throw new Error('A store listing could not be identified.')
    stores.add(storeKey)
    const date = updated.querySelector('time')?.getAttribute('datetime')
    return [{
      store_key: storeKey, store_name: storeName, price_jod: amount, pack_size: pack,
      in_stock: stock === 'in stock' ? true : stock === 'out of stock' ? false : null,
      source_updated_on: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
    }]
  })
  if (offers.length === 0 || offers.length > 100) throw new Error('Fattuta returned no usable store offers.')
  return { name, barcode, offers }
}

async function getPhoneRefreshAccess() {
  const ledger = getActiveSupabaseConfig()
  if (Capacitor.getPlatform() !== 'android' || !ledger) return null
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) return null
  if (ledger.url.replace(/\/+$/, '') === groceryCatalogUrl) return { client: supabase, proof: null }

  // The private project's session stays on that project. Only a grocery refresh proof
  // is sent to the catalog through its separate public client.
  const { data: proof, error } = await supabase.rpc('grocery_phone_refresh_proof')
  if (error || typeof proof !== 'string' || !proof) return null
  return { client: groceryCatalog, proof }
}

export async function canRefreshPricesFromPhone() {
  const access = await getPhoneRefreshAccess()
  if (!access) return false
  const { data, error } = access.proof
    ? await access.client.rpc('can_linked_grocery_phone_import', { p_proof: access.proof })
    : await access.client.rpc('can_import_grocery_prices_from_phone')
  return !error && data === true
}

export async function refreshPricesFromPhone(productKey: string) {
  const access = await getPhoneRefreshAccess()
  if (!access) throw new Error('Phone refresh is available to approved Pocket Expenses accounts on Android.')
  const { client, proof } = access
  const { data: reservation, error: startError } = proof
    ? await client.rpc('begin_linked_grocery_phone_import', { p_proof: proof, p_product_key: productKey })
    : await client.rpc('begin_grocery_phone_import', { p_product_key: productKey })
  if (startError || !reservation) throw new Error('This account could not start a phone price refresh.')
  if (reservation.status !== 'ready') throw new Error('Wait a minute before refreshing another product.')
  const url = productUrl(reservation.source_url, productKey)
  let response
  try {
    response = await CapacitorHttp.get({ url, responseType: 'text', disableRedirects: true, connectTimeout: 12_000, readTimeout: 20_000,
      headers: { Accept: 'text/html', 'User-Agent': 'PocketExpensesPriceImport/1.0' },
    })
  } catch {
    throw new Error('The phone could not reach Fattuta. The saved prices are still available.')
  }
  if (response.status === 403) throw new Error('Fattuta refused this phone’s request (403). The saved prices are still available.')
  if (response.status === 429) throw new Error('Fattuta is limiting requests (429). Try again later.')
  if (response.status !== 200 || response.url !== url || typeof response.data !== 'string' || response.data.length > 1_000_000) {
    throw new Error(`Fattuta did not return the requested product page (HTTP ${response.status}).`)
  }
  const parsed = parsePhoneProductPage(response.data, url)
  const offers = {
    p_ticket: reservation.ticket, p_product_key: productKey, p_name: parsed.name,
    p_barcode: parsed.barcode, p_offers: parsed.offers,
  }
  const { data: checked, error } = proof
    ? await client.rpc('finish_linked_grocery_phone_import', { p_proof: proof, ...offers })
    : await client.rpc('finish_grocery_phone_import', offers)
  if (error || !checked) throw new Error('Could not confirm the update. Reload the saved prices and try again.')
  return checked as string
}
