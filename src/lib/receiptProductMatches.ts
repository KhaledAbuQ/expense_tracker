import { groceryPackSizes, grocerySimilarity, normalizeGrocerySearch, searchGroceryCatalog, type GroceryProduct } from './groceryCatalog'
import { callReceiptService, type ReceiptItem } from './receipts'

type MatchLine = Pick<ReceiptItem, 'description' | 'search_name' | 'pack_size' | 'barcode'> & { id: string }

export type ReceiptProductMatch =
  | { kind: 'loading' | 'none' }
  | { kind: 'catalog' | 'suggested'; products: GroceryProduct[]; selected?: GroceryProduct }
  | { kind: 'error'; message: string }

const batchSize = 8
const maxProducts = 8
const barcodePattern = /^(?:\d{8}|\d{12,14})$/
const normalized = (value: string) => normalizeGrocerySearch(value).toLowerCase()

function withPack(name: string, pack: string) {
  const compact = (text: string) => normalized(text).replace(/\s+/g, '')
  const normalizedPack = compact(pack)
  return name && normalizedPack && !compact(name).includes(normalizedPack) ? `${name} ${pack}` : name
}

export function receiptMatchSearch(line: MatchLine) {
  const barcode = normalized(line.barcode)
  return barcodePattern.test(barcode) ? barcode : withPack(line.search_name || line.description, line.pack_size)
}

function uniqueProducts(products: GroceryProduct[]) {
  return [...new Map(products.map(product => [product.product_key, product])).values()]
}

function alternateQueries(terms: unknown, pack: string) {
  if (!Array.isArray(terms)) return []
  return [...new Set(terms.slice(0, 3).filter((term): term is string => typeof term === 'string')
    .map(term => normalized(withPack(term, pack))).filter(term => term.length >= 3 && /\p{L}/u.test(term)))]
}

async function findQueries(terms: string[], signal: AbortSignal) {
  const rows = await Promise.all(terms.map(term => searchGroceryCatalog(term, signal, maxProducts)))
  return uniqueProducts(rows.flat())
}

function productCandidates(products: GroceryProduct[], line: MatchLine, terms: string[]) {
  const sizes = groceryPackSizes(line.pack_size || line.description)
  return products.filter(product => {
    const candidateSizes = groceryPackSizes(product.product_name)
    return !sizes.length || !candidateSizes.length || sizes.every(size => candidateSizes.includes(size))
  }).sort((a, b) =>
    Math.max(...terms.map(term => grocerySimilarity(term, b.product_name))) -
    Math.max(...terms.map(term => grocerySimilarity(term, a.product_name)))).slice(0, maxProducts)
}

async function suggestNames(lines: MatchLine[], signal: AbortSignal) {
  return callReceiptService<{ suggestions: string[][] }>({
    action: 'suggest-products',
    items: lines.map(({ description, search_name, pack_size }) => ({ description, search_name, pack_size })),
  }, signal)
}

async function rankProducts(rows: { line: MatchLine; products: GroceryProduct[] }[], signal: AbortSignal) {
  const { choices } = await callReceiptService<{ choices: (number | null)[] }>({
    action: 'rank-products',
    items: rows.map(({ line, products }) => ({ description: line.description, search_name: line.search_name,
      pack_size: line.pack_size, candidates: products.map(product => product.product_name) })),
  }, signal)
  return rows.map(({ products }, index) => {
    const choice = choices?.[index]
    const best = typeof choice === 'number' && Number.isInteger(choice) ? products[choice] : undefined
    return best ? { best, products: [best, ...products.filter(product => product !== best)] } : { products }
  })
}

export async function searchGroceriesWithAlternatives(search: string, products: GroceryProduct[], signal: AbortSignal) {
  if (!/\p{L}/u.test(search)) return products
  const line = { id: '', description: search, pack_size: '', barcode: '' }
  let terms: string[] = []
  if (!products.some(product => grocerySimilarity(search, product.product_name) >= 0.68)) {
    const { suggestions } = await suggestNames([line], signal)
    terms = alternateQueries(suggestions?.[0], '')
  }
  const found = productCandidates(uniqueProducts([...(await findQueries(terms, signal)), ...products]), line, [search, ...terms])
  if (!found.length) return found
  const [ranked] = await rankProducts([{ line, products: found }], signal).catch(() => [{ products: found }])
  return ranked.products
}

export async function findReceiptProductMatches(
  lines: MatchLine[],
  publish: (id: string, result: ReceiptProductMatch) => void,
  signal: AbortSignal,
) {
  const report = (line: MatchLine, result: ReceiptProductMatch) => {
    if (!signal.aborted) publish(line.id, result)
  }
  const reportError = (line: MatchLine, error: unknown) => report(line, {
    kind: 'error', message: error instanceof Error ? error.message : 'Couldn’t find catalog suggestions.',
  })

  for (let offset = 0; offset < lines.length && !signal.aborted; offset += batchSize) {
    const batch = lines.slice(offset, offset + batchSize)
    const direct = await Promise.allSettled(batch.map(async line => {
      const barcode = normalized(line.barcode)
      let barcodeMatches: GroceryProduct[] = []
      if (barcodePattern.test(barcode)) {
        barcodeMatches = await searchGroceryCatalog(barcode, signal, maxProducts)
        if (barcodeMatches.length === 1) {
          report(line, { kind: 'catalog', products: barcodeMatches, selected: barcodeMatches[0] })
          return null
        }
        // A printed barcode identifies the SKU. A name hit after a barcode miss still needs review.
      }

      const terms = [...new Set([line.description, line.search_name ?? ''].filter(Boolean).map(name => normalized(withPack(name, line.pack_size))))]
      const products = barcodeMatches.length ? barcodeMatches : productCandidates(await findQueries(terms, signal), line, terms)
      const exact = products.filter(product => terms.includes(normalized(product.product_name)))
      if (!barcodePattern.test(barcode) && exact.length === 1 && groceryPackSizes(exact[0].product_name).length) {
        report(line, { kind: 'catalog', products, selected: exact[0] })
        return null
      }
      return { line, terms, products, hasBarcodeMatches: barcodeMatches.length > 0 }
    }))
    const pending = direct.flatMap((result, index) => {
      if (result.status === 'rejected') reportError(batch[index], result.reason)
      return result.status === 'fulfilled' && result.value ? [result.value] : []
    })
    if (!pending.length || signal.aborted) continue

    const unclear = pending.filter(({ terms, products, hasBarcodeMatches }) =>
      !hasBarcodeMatches && !products.some(product => terms.some(term => grocerySimilarity(term, product.product_name) >= 0.68)))
    let translationError: unknown
    if (unclear.length) {
      try {
        const { suggestions } = await suggestNames(unclear.map(row => row.line), signal)
        await Promise.all(unclear.map(async (row, index) => {
          const alternatives = alternateQueries(suggestions?.[index], row.line.pack_size)
          const products = await findQueries(alternatives, signal)
          row.terms.push(...alternatives)
          row.products = productCandidates(uniqueProducts([...row.products, ...products]), row.line, row.terms)
        }))
      } catch (error) { translationError = error }
    }

    const candidates = pending.filter(row => row.products.length)
    for (const row of pending.filter(row => !row.products.length)) {
      if (translationError) reportError(row.line, translationError)
      else report(row.line, { kind: 'none' })
    }
    if (!candidates.length || signal.aborted) continue
    try {
      const ranked = await rankProducts(candidates, signal)
      candidates.forEach(({ line, terms }, index) => {
        const { best, products } = ranked[index]
        const sizes = groceryPackSizes(line.pack_size || line.description)
        const bestSizes = best ? groceryPackSizes(best.product_name) : []
        const exact = products.filter(product => terms.includes(normalized(product.product_name)))
        const selected = best && !barcodePattern.test(normalized(line.barcode)) && sizes.length > 0 &&
          sizes.every(size => bestSizes.includes(size)) && exact.length === 1 && exact[0] === best ? best : undefined
        report(line, { kind: best ? 'suggested' : 'catalog', products, selected })
      })
    } catch {
      for (const row of candidates) report(row.line, { kind: 'catalog', products: row.products })
    }
  }
}
