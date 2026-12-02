import { load } from 'npm:cheerio@1.1.2'
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const productPath = /^\/jo\/en\/product\/[^/]+-(fs[a-z0-9]+)$/
const storePath = /^\/jo\/en\/stores\/([a-z0-9_-]+)$/
const columns = ['Store', 'Price', 'Availability', 'Last updated']

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: cors })
}

export function parseProduct(html: string, sourceUrl: string) {
  const $ = load(html)
  const product = $('script[type="application/ld+json"]').toArray()
    .map(script => JSON.parse($(script).text()))
    .find(data => data?.['@type'] === 'Product')
  const name = typeof product?.name === 'string' ? product.name.trim() : ''
  if (!name || product.url !== sourceUrl) throw new Error('Product metadata did not match the requested page')

  const barcode = ['gtin8', 'gtin12', 'gtin13', 'gtin14', 'gtin']
    .map(field => String(product[field] ?? ''))
    .find(value => /^(?:[0-9]{8}|[0-9]{12,14})$/.test(value)) ?? null
  const pack = name.match(/(?:^|[ ,])(\d+(?:\.\d+)?\s*(?:kg|g|ml|cl|l))\s*$/i)?.[1] ?? null
  const table = $('table').filter((_, node) => {
    const headers = $(node).find('thead th').map((_, cell) => $(cell).text().trim()).get()
    return columns.every(column => headers.includes(column))
  }).first()
  if (!table.length) {
    if (!product.offers) return { name, barcode, offers: [] }
    throw new Error('Store price table was missing')
  }

  const headers = table.find('thead th').map((_, cell) => $(cell).text().trim()).get()
  const seen = new Set<string>()
  const offers = table.find('tbody tr').toArray().flatMap(row => {
    const cells = $(row).children('th,td')
    if (cells.length !== headers.length) throw new Error('Unexpected price table row')
    const [store, price, availability, updated] = columns.map(column => cells.eq(headers.indexOf(column)))
    const stock = availability.text().trim().toLowerCase()
    const amount = price.text().trim().match(/^(\d{1,7}(?:\.\d{1,3})?)\s+JOD$/)?.[1]
    if (!amount) {
      if (stock === 'in stock') throw new Error('An in-stock offer had no JOD price')
      return []
    }

    const link = store.find('a').attr('href') ?? ''
    const storeId = storePath.exec(new URL(link, sourceUrl).pathname)?.[1]
    if (!storeId || seen.has(storeId)) throw new Error('Missing or duplicate store identifier')
    seen.add(storeId)
    const published = updated.find('time').attr('datetime')

    return [{
      store_key: storeId,
      store_name: store.text().trim(),
      pack_size: pack,
      price_jod: amount,
      in_stock: stock === 'in stock' ? true : stock === 'out of stock' ? false : null,
      source_updated_on: published && /^\d{4}-\d{2}-\d{2}$/.test(published) ? published : null,
    }]
  })
  return { name, barcode, offers }
}

export async function handleRequest(request: Request) {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (request.method !== 'POST') return json({ error: 'Use POST' }, 405)

  const body = await request.json().catch(() => null)
  const productKey = body?.productKey
  if (typeof productKey !== 'string' || !/^fs[a-z0-9]{6,24}$/.test(productKey)) {
    return json({ error: 'Choose a product from the grocery catalog' }, 400)
  }

  const projectUrl = Deno.env.get('SUPABASE_URL')!
  const catalog = createClient(projectUrl, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false } })
  const { data: product, error: readError } = await catalog.from('grocery_products')
    .select('source_url,refreshed_at')
    .eq('source', 'fattuta-jo').eq('product_key', productKey).maybeSingle()
  if (readError) return json({ error: 'Could not read the grocery catalog' }, 503)
  if (!product) return json({ error: 'This product is unavailable in the Jordan catalog' }, 404)

  const admin = createClient(projectUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })
  let status = 'current'
  if (!product.refreshed_at || Date.now() - Date.parse(product.refreshed_at) >= 86_400_000) {
    const { data: claim, error: claimError } = await admin.rpc('claim_grocery_price_refresh', { p_product_key: productKey })
    status = claimError ? 'stale' : 'refreshing'
    if (claim) {
      try {
        const source = new URL(product.source_url)
        if (source.origin !== 'https://fattuta.com' || productPath.exec(source.pathname)?.[1] !== productKey || source.search || source.hash) {
          throw new Error('Unexpected source URL')
        }
        const response = await fetch(source, {
          redirect: 'error',
          headers: { Accept: 'text/html', 'User-Agent': 'PocketExpensesPriceImport/1.0' },
          signal: AbortSignal.timeout(12_000),
        })
        if (!response.ok) throw new Error(`Fattuta returned HTTP ${response.status}`)
        const fresh = parseProduct(await response.text(), source.href)
        const { data, error } = await admin.rpc('save_grocery_price_refresh', {
          p_product_key: productKey, p_claim: claim,
          p_name: fresh.name, p_barcode: fresh.barcode, p_offers: fresh.offers,
        })
        if (error || !data) throw new Error('Saving the price refresh failed')
        status = 'current'
      } catch (error) {
        console.warn('Grocery price refresh failed', productKey, error instanceof Error ? error.message : 'Unknown error')
        status = 'stale'
      }
    }
  }

  const { data: latest, error: latestError } = await catalog.rpc('grocery_price_snapshot', { p_product_key: productKey })
  if (latestError || !latest) return json({ error: 'Could not read saved store prices' }, 503)
  if (latest.refreshed_at && Date.now() - Date.parse(latest.refreshed_at) < 86_400_000) status = 'current'
  return json({ ...latest, status })
}

if (import.meta.main) Deno.serve(handleRequest)
