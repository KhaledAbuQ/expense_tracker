import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { registerPlugin } from '@capacitor/core'
import { ArrowLeft, Camera, ImagePlus, Plus, Trash2 } from 'lucide-react'
import { format, addDays } from 'date-fns'
import type { Category, Expense } from '../types'
import { supabase } from '../lib/supabase'
import { groceryCatalog } from '../lib/groceryCatalog'
import { formatCurrency, formatDate, parseDateOnly } from '../lib/utils'
import { blankReceiptItem, callReceiptService, itemPayload, receiptDecimal, receiptImage, usesAndroidDeepSeek, type ReceiptItem, type SavedReceipt, type ScannedReceipt } from '../lib/receipts'
import { findReceiptProductMatches, receiptMatchSearch, type ReceiptProductMatch } from '../lib/receiptProductMatches'
import GroceryPrices, { ProductOffers, type GroceryProduct } from './GroceryPrices'
import ReceiptSettings from './ReceiptSettings'
import ReceiptBasket from './ReceiptBasket'
import PurchasePriceCheck, { usePurchaseOffers } from './PurchasePriceCheck'
import { paidPerGroceryPack } from '../lib/groceryPriceComparison'

interface ReceiptLine extends ReceiptItem { id: string }
type LinkExpense = Pick<Expense, 'id' | 'amount' | 'description' | 'date' | 'member_id'>
type EditorScreen = { kind: 'settings' } | { kind: 'match'; id: string } | { kind: 'compare'; product: GroceryProduct; paid?: number }
  | { kind: 'basket'; quantities: Record<string, number> }

const field = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 dark:border-gray-700 dark:bg-gray-800 dark:text-white disabled:opacity-75'
const action = 'inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 disabled:opacity-50'
const primary = 'rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50'
const receiptCamera = registerPlugin<{ capture(): Promise<{ base64?: string; cancelled?: boolean }> }>('ReceiptCamera')

function newLine(item: Partial<ReceiptItem> = {}): ReceiptLine {
  return { ...blankReceiptItem(), ...item, id: crypto.randomUUID() }
}

export default function ReceiptEditor({ expense, memberId, categories, onBack, onSaved }: {
  expense: LinkExpense | null
  memberId: string
  categories: Category[]
  onBack: () => void
  onSaved: () => void
}) {
  const editable = expense === null || expense.member_id === memberId
  const [merchant, setMerchant] = useState(expense?.description ?? '')
  const [date, setDate] = useState(expense?.date ?? format(new Date(), 'yyyy-MM-dd'))
  const [total, setTotal] = useState(expense ? String(expense.amount) : '')
  const [items, setItems] = useState<ReceiptLine[]>(() => [newLine()])
  const [products, setProducts] = useState<Record<string, GroceryProduct>>({})
  const [matches, setMatches] = useState<Record<string, ReceiptProductMatch>>({})
  const matchRequests = useRef(new Map<string, AbortController>())
  const scanRequest = useRef<AbortController>()
  const [revision, setRevision] = useState<number | null>(null)
  const [screen, setScreen] = useState<EditorScreen | null>(null)
  const [account, setAccount] = useState('bank')
  const [visibility, setVisibility] = useState('private')
  const [category, setCategory] = useState<string | null>(null)
  const [mode, setMode] = useState<'new' | 'link'>(expense ? 'link' : 'new')
  const [candidates, setCandidates] = useState<LinkExpense[] | null>(null)
  const [candidateError, setCandidateError] = useState(false)
  const [expenseId, setExpenseId] = useState(expense?.id ?? '')
  const [photo, setPhoto] = useState<File | null>(null)
  const [loading, setLoading] = useState(!!expense)
  const [loadFailed, setLoadFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [cameraOpen, setCameraOpen] = useState(false)
  const cameraRequest = useRef<AbortController>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [currencyWarning, setCurrencyWarning] = useState('')
  const [confirmedCurrency, setConfirmedCurrency] = useState(false)
  const requestId = useRef<string>()
  const photoInput = useRef<HTMLInputElement>(null)
  const cameraInput = useRef<HTMLInputElement>(null)
  const currentExpenses = categories.filter(item => item.category_type !== 'income')
  const defaultCategory = currentExpenses.find(item => item.is_default && item.name.toLowerCase() === 'groceries')?.id ?? ''
  const amount = receiptDecimal(total)
  const lineSum = items.reduce((sum, item) => sum + Math.round((receiptDecimal(item.line_total_jod) ?? 0) * 1000), 0)
  const difference = amount === null ? 0 : Math.round(amount * 1000) - lineSum
  const analyzing = Object.values(matches).some(match => match.kind === 'loading')
  const offers = usePurchaseOffers(items.flatMap(item => item.product_key ? [item.product_key] : []))

  useLayoutEffect(() => {
    const scrollbox = document.querySelector('.receipt-editor-overlay') ?? window
    scrollbox.scrollTo({ top: 0, behavior: 'instant' })
  }, [screen])

  useEffect(() => {
    const requests = matchRequests.current
    return () => {
      scanRequest.current?.abort()
      cameraRequest.current?.abort()
      for (const controller of new Set(requests.values())) controller.abort()
      requests.clear()
    }
  }, [])

  useEffect(() => {
    if (!expense) return
    let active = true
    async function loadReceipt() {
      const { data, error } = await supabase.from('expense_receipts')
        .select('merchant,purchased_on,total_jod,revision,items:expense_receipt_items(*)').eq('expense_id', expense!.id).maybeSingle()
      if (!active) return
      if (error) {
        setLoadFailed(true)
        setError('Couldn’t load this receipt. Reopen it to try again.')
      } else if (data) {
        const saved = data as SavedReceipt & { items: (ReceiptItem & { line_number: number })[] }
        setMerchant(saved.merchant)
        setDate(saved.purchased_on)
        setTotal(String(saved.total_jod))
        setRevision(saved.revision)
        setItems(saved.items.sort((a, b) => a.line_number - b.line_number).map(item => newLine({
          ...item, quantity: String(item.quantity), line_total_jod: String(item.line_total_jod),
          discount_jod: item.discount_jod == null ? '' : String(item.discount_jod), pack_size: item.pack_size ?? '', barcode: item.barcode ?? '',
        })))
      }
      setLoading(false)
    }
    void loadReceipt().catch(() => {
      if (active) { setLoadFailed(true); setError('Couldn’t load this receipt. Reopen it to try again.'); setLoading(false) }
    })
    return () => { active = false }
  }, [expense])

  useEffect(() => {
    if (mode !== 'link' || expense) return
    let active = true
    const timer = window.setTimeout(async () => {
      setCandidateError(false)
      try {
        const request = () => supabase.from('expenses').select('id,amount,description,date,member_id,receipt:expense_receipts(expense_id)')
          .eq('member_id', memberId).order('date', { ascending: false }).limit(50)
        const receiptDate = parseDateOnly(date)
        const nearby = amount && Number.isFinite(receiptDate.valueOf())
          ? request().eq('amount', amount).gte('date', format(addDays(receiptDate, -3), 'yyyy-MM-dd')).lte('date', format(addDays(receiptDate, 3), 'yyyy-MM-dd'))
          : Promise.resolve({ data: [] })
        const [matches, recent] = await Promise.all([nearby, request()])
        if (recent.error) throw recent.error
        const entries = [...(matches.data ?? []), ...(recent.data ?? [])].filter(item => !item.receipt || Array.isArray(item.receipt) && item.receipt.length === 0)
        if (active) setCandidates([...new Map(entries.map(item => [item.id, item])).values()])
      } catch {
        if (active) setCandidateError(true)
      }
    }, 250)
    return () => { active = false; window.clearTimeout(timer) }
  }, [amount, date, expense, memberId, mode])

  function updateItem(id: string, change: Partial<ReceiptItem>) {
    if ('description' in change || 'barcode' in change || 'pack_size' in change) forgetMatch(id)
    setItems(current => current.map(item => item.id === id ? { ...item, ...change } : item))
  }

  function forgetMatch(id: string) {
    const controller = matchRequests.current.get(id)
    matchRequests.current.delete(id)
    if (controller && !Array.from(matchRequests.current.values()).includes(controller)) controller.abort()
    setMatches(current => {
      if (!current[id]) return current
      const next = { ...current }
      delete next[id]
      return next
    })
  }

  function lookUpMatches(lines: ReceiptLine[]) {
    const pending = lines.filter(line => line.description.trim() && !matchRequests.current.has(line.id))
    if (!pending.length) return
    const controller = new AbortController()
    for (const line of pending) matchRequests.current.set(line.id, controller)
    setMatches(current => ({
      ...current,
      ...Object.fromEntries(pending.map(line => [line.id, { kind: 'loading' } as const])),
    }))
    void findReceiptProductMatches(pending, (id, result) => {
      if (matchRequests.current.get(id) !== controller) return
      setMatches(current => ({ ...current, [id]: result }))
      if ('selected' in result && result.selected) {
        const product = result.selected
        setProducts(current => ({ ...current, [product.product_key]: product }))
        setItems(current => current.map(item => item.id === id && !item.product_key ? { ...item, product_key: product.product_key } : item))
      }
    }, controller.signal).finally(() => {
      for (const line of pending) {
        if (matchRequests.current.get(line.id) === controller) matchRequests.current.delete(line.id)
      }
    })
  }

  async function scan(file: File) {
    if (scanRequest.current || busy) return
    const controller = new AbortController()
    scanRequest.current = controller
    setPhoto(file)
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const image = await receiptImage(file)
      if (controller.signal.aborted) return
      const parsed = await callReceiptService<ScannedReceipt>({ action: 'scan', image }, controller.signal)
      if (controller.signal.aborted) return
      if (parsed.merchant) setMerchant(parsed.merchant)
      if (parsed.purchased_on) setDate(parsed.purchased_on)
      if (parsed.total_jod) setTotal(parsed.total_jod)
      setCurrencyWarning(parsed.currency === 'JOD' ? '' : parsed.currency
        ? 'DeepSeek detected a currency other than JOD. Enter the correct JOD amounts before saving.'
        : 'DeepSeek couldn’t identify the currency. Confirm the amounts are in JOD before saving.')
      setConfirmedCurrency(false)
      const scannedLines = parsed.items.map(item => newLine({ ...item, quantity: item.quantity ?? '', line_total_jod: item.line_total_jod ?? '',
        discount_jod: item.discount_jod ?? '', pack_size: item.pack_size ?? '', barcode: item.barcode ?? '', product_key: null }))
      for (const controller of new Set(matchRequests.current.values())) controller.abort()
      matchRequests.current.clear()
      setMatches({})
      setItems(scannedLines)
      lookUpMatches(scannedLines)
      setPhoto(null)
      setNotice('Review the extracted items and amounts before saving.')
    } catch (error) {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Couldn’t scan this photo.')
    } finally {
      if (!controller.signal.aborted) {
        scanRequest.current = undefined
        setBusy(false)
      }
    }
  }

  async function takePhoto() {
    if (busy || cameraRequest.current) return
    if (!usesAndroidDeepSeek()) {
      cameraInput.current?.click()
      return
    }
    const request = new AbortController()
    cameraRequest.current = request
    setCameraOpen(true)
    setError('')
    try {
      const result = await receiptCamera.capture()
      if (request.signal.aborted || result.cancelled) return
      if (!result.base64) throw new Error('Could not open the receipt photo.')
      const photo = Uint8Array.from(atob(result.base64), character => character.charCodeAt(0))
      await scan(new File([photo], 'receipt.jpg', { type: 'image/jpeg' }))
    } catch (error) {
      if (!request.signal.aborted) setError(error instanceof Error ? error.message : 'Could not open the receipt camera.')
    } finally {
      if (!request.signal.aborted) setCameraOpen(false)
      if (cameraRequest.current === request) cameraRequest.current = undefined
    }
  }

  async function save() {
    if (busy || analyzing || !editable) return
    setError('')
    const payload = items.map(itemPayload)
    if (!merchant.trim() || !date || amount === null || amount <= 0 || payload.length === 0 || payload.some(item => item === null)) {
      setError('Enter a merchant, date, total, and valid quantities and amounts for all items.')
      return
    }
    if (currencyWarning && !confirmedCurrency) { setError('Confirm that the amounts you entered are in JOD.'); return }
    if (mode === 'link' && !expenseId) { setError('Choose the existing expense first.'); return }

    setBusy(true)
    requestId.current ??= crypto.randomUUID()
    try {
      const { error } = await supabase.rpc('save_expense_receipt', {
        p_request_id: requestId.current, p_expense_id: mode === 'link' ? expenseId : null, p_revision: revision,
        p_merchant: merchant, p_purchased_on: date, p_total_jod: amount, p_items: payload,
        p_account_type: account, p_visibility: visibility, p_category_id: (category ?? defaultCategory) || null,
      })
      if (error) {
        setError(error.code === '40001' ? 'A receipt is already attached or was changed elsewhere. Reopen the expense to see it.'
          : 'Couldn’t save your receipt. Your entries are still here.')
        return
      }
      onSaved()
    } catch {
      setError('Couldn’t save your receipt. Your entries are still here.')
    } finally {
      setBusy(false)
    }
  }

  async function compareItem(item: ReceiptLine) {
    if (!item.product_key) return
    setError('')
    try {
      let product = products[item.product_key]
      if (!product) {
        const { data, error } = await groceryCatalog.from('grocery_products').select('product_key,product_name,image_url,source_url')
          .eq('source', 'fattuta-jo').eq('product_key', item.product_key).maybeSingle()
        if (error || !data) throw new Error('This catalog product is unavailable.')
        product = data
        setProducts(current => ({ ...current, [product.product_key]: product }))
      }
      const quantity = receiptDecimal(item.quantity)
      const paid = receiptDecimal(item.line_total_jod)
      const paidPerPack = paidPerGroceryPack(quantity, paid)
      setScreen({ kind: 'compare', product, paid: paidPerPack })
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Couldn’t open the grocery product.')
    }
  }

  if (screen?.kind === 'settings') return <ReceiptSettings onBack={() => setScreen(null)} />
  if (screen?.kind === 'compare') return <ProductOffers product={screen.product} paidPerPack={screen.paid} purchasedOn={date} onBack={() => setScreen(null)} />
  if (screen?.kind === 'basket') return <ReceiptBasket quantities={screen.quantities} onBack={() => setScreen(null)} />
  if (screen?.kind === 'match') {
    const line = items.find(item => item.id === screen.id)
    return <GroceryPrices onBack={() => setScreen(null)} initialSearch={line ? receiptMatchSearch(line) : ''}
      receiptMatch={matches[screen.id]} onRetryMatch={line ? () => lookUpMatches([line]) : undefined}
      onChoose={product => {
        forgetMatch(screen.id)
        setProducts(current => ({ ...current, [product.product_key]: product }))
        updateItem(screen.id, { product_key: product.product_key })
        setScreen(null)
      }} />
  }

  const linked = candidates?.find(candidate => candidate.id === expenseId) ?? expense
  const basketReady = items.length > 0 && items.every(item => {
    const count = receiptDecimal(item.quantity)
    return item.product_key && count && Number.isInteger(count)
  })

  return (
    <section aria-label="Receipt" className="space-y-4">
      <button type="button" onClick={onBack} disabled={busy} className={action}><ArrowLeft size={16} /> Back</button>
      <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">{revision ? 'Receipt details' : 'Add receipt'}</h2>
      {loading && <p role="status">Loading receipt…</p>}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
      {notice && <p role="status" className="text-sm text-slate-600 dark:text-gray-300">{notice}</p>}
      {!loading && !loadFailed && (!editable && !revision ? <p className="text-sm">No receipt has been attached.</p> : (
        <>
          {editable && (
            <section className="market-hero market-receipts space-y-3" aria-label="Scan receipt">
              <div className="flex items-center gap-3"><span className="market-icon"><Camera size={20} aria-hidden="true" /></span><h3 className="font-semibold">Scan receipt</h3></div>
              <p className="text-sm text-slate-700 dark:text-slate-200">{usesAndroidDeepSeek()
                ? 'Choosing a photo sends it directly from this phone to DeepSeek. Pocket Expenses saves the items you confirm.'
                : 'Choosing a photo sends it to DeepSeek using your API key. Pocket Expenses saves the items you confirm.'}</p>
              <input ref={photoInput} type="file" aria-label="Receipt photo" accept="image/*" hidden onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void scan(file) }} />
              <input ref={cameraInput} type="file" aria-label="Receipt camera" accept="image/*" capture="environment" hidden onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void scan(file) }} />
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy || cameraOpen} onClick={() => void takePhoto()} className={`${primary} inline-flex items-center gap-2`}><Camera size={16} /> Take photo</button>
                <button type="button" disabled={busy || cameraOpen} onClick={() => photoInput.current?.click()} className={action}><ImagePlus size={16} /> Choose photo</button>
                <button type="button" disabled={busy || cameraOpen} onClick={() => setScreen({ kind: 'settings' })} className={action}>Receipt settings</button>
              </div>
              {photo && <p className="break-words text-xs text-slate-600 dark:text-gray-300">{photo.name}</p>}
              {photo && (busy ? <p role="status" className="text-sm">Reading receipt…</p>
                : <button type="button" onClick={() => void scan(photo)} className={action}>Retry scan</button>)}
            </section>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="col-span-2 text-sm font-medium">Merchant<input className={field} disabled={!editable || busy} maxLength={160} value={merchant} onChange={event => setMerchant(event.target.value)} /></label>
            <label className="text-sm font-medium">Purchase date<input className={field} disabled={!editable || busy} type="date" value={date} onChange={event => setDate(event.target.value)} /></label>
            <label className="text-sm font-medium">Receipt total (JOD)<input className={field} disabled={!editable || busy} inputMode="decimal" value={total} onChange={event => setTotal(event.target.value)} /></label>
          </div>
          {currencyWarning && <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmedCurrency} onChange={event => setConfirmedCurrency(event.target.checked)} />{currencyWarning}</label>}
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-semibold">Items</h3>
            {editable && <button type="button" disabled={busy || items.length >= 100} onClick={() => setItems([...items, newLine()])} className={action}><Plus size={16} /> Add item</button>}
          </div>
          {items.map((item, index) => {
            const match = matches[item.id]
            const hasSuggestions = match && 'products' in match && match.products.length > 0
            return (
              <section key={item.id} aria-label={`Item ${index + 1}`} className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-800">
                <label className="block text-sm font-medium">Item name<input className={field} disabled={!editable || busy} maxLength={250} value={item.description} onChange={event => updateItem(item.id, { description: event.target.value, search_name: null, product_key: null })} /></label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs font-medium">Quantity<input className={field} disabled={!editable || busy} inputMode="decimal" value={item.quantity} onChange={event => updateItem(item.id, { quantity: event.target.value })} /></label>
                  <label className="text-xs font-medium">Line total (JOD)<input className={field} disabled={!editable || busy} inputMode="decimal" value={item.line_total_jod} onChange={event => updateItem(item.id, { line_total_jod: event.target.value })} /></label>
                </div>
                <details>
                  <summary className="cursor-pointer text-xs text-slate-600 dark:text-gray-300">Pack size, barcode, and discount</summary>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <label className="text-xs font-medium">Pack size<input className={field} disabled={!editable || busy} maxLength={60} value={item.pack_size} onChange={event => updateItem(item.id, { pack_size: event.target.value, product_key: null })} /></label>
                    <label className="text-xs font-medium">Barcode<input className={field} disabled={!editable || busy} inputMode="numeric" maxLength={14} value={item.barcode} onChange={event => updateItem(item.id, { barcode: event.target.value, product_key: null })} /></label>
                    <label className="text-xs font-medium">Discount (JOD)<input className={field} disabled={!editable || busy} inputMode="decimal" value={item.discount_jod} onChange={event => updateItem(item.id, { discount_jod: event.target.value })} /></label>
                  </div>
                </details>
                <div className="flex flex-wrap items-center gap-2">
                  {item.product_key && <button type="button" className={action} disabled={busy} onClick={() => void compareItem(item)}>Compare prices</button>}
                  {editable && <button type="button" className={action} disabled={busy} onClick={() => {
                    if (!match) lookUpMatches([item])
                    setScreen({ kind: 'match', id: item.id })
                  }}>{item.product_key ? 'Change match' : hasSuggestions ? 'Review suggestions' : 'Match product'}</button>}
                  {editable && item.product_key && <button type="button" className={action} disabled={busy} onClick={() => updateItem(item.id, { product_key: null })}>Clear match</button>}
                  {editable && <button type="button" className="ml-auto p-2 text-red-600 disabled:opacity-50" disabled={busy || items.length === 1} aria-label={`Remove item ${index + 1}`} onClick={() => {
                    forgetMatch(item.id)
                    setItems(current => current.filter(line => line.id !== item.id))
                  }}><Trash2 size={16} /></button>}
                </div>
                {item.product_key && <>
                  <p className="text-xs text-slate-600 dark:text-gray-300">{products[item.product_key]?.product_name ?? offers[item.product_key]?.product_name ?? 'Matched to the grocery catalog'}</p>
                  <PurchasePriceCheck snapshot={offers[item.product_key]} purchasedOn={date}
                    paid={paidPerGroceryPack(receiptDecimal(item.quantity), receiptDecimal(item.line_total_jod))} />
                </>}
                {!item.product_key && match?.kind === 'suggested' && <p className="text-xs text-slate-600 dark:text-gray-300">DeepSeek suggests {match.products[0]?.product_name}</p>}
                {!item.product_key && match?.kind === 'loading' && <p className="text-xs text-slate-600 dark:text-gray-300">Looking for catalog matches…</p>}
              </section>
            )
          })}
          <p className="text-sm">Item total {formatCurrency(lineSum / 1000)}{amount !== null && difference !== 0 && ` · Receipt difference ${formatCurrency(difference / 1000)}`}</p>
          {basketReady && <button type="button" className={action} disabled={busy} onClick={() => {
            const quantities: Record<string, number> = {}
            for (const item of items) quantities[item.product_key!] = (quantities[item.product_key!] ?? 0) + receiptDecimal(item.quantity)!
            setScreen({ kind: 'basket', quantities })
          }}>Compare whole basket</button>}
          {editable && <>
            {!expense && (
              <label className="block text-sm font-medium">Save as<select className={field} disabled={busy} value={mode} onChange={event => setMode(event.target.value as 'new' | 'link')}>
                <option value="new">New expense</option><option value="link">Attach to existing expense</option>
              </select></label>
            )}
            {mode === 'link' && !expense && (
              <label className="block text-sm font-medium">Existing expense<select className={field} disabled={busy} value={expenseId} onChange={event => setExpenseId(event.target.value)}>
                <option value="">{candidateError ? 'Couldn’t load expenses' : candidates ? 'Choose an expense' : 'Loading expenses…'}</option>
                {candidates?.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.description || 'Expense'} · {formatCurrency(candidate.amount)} · {formatDate(candidate.date)}</option>)}
              </select></label>
            )}
            {mode === 'link' && linked && <p className="text-sm text-slate-600 dark:text-gray-300">Attached expense {linked.description || 'Expense'} · {formatCurrency(linked.amount)}{amount !== null && Math.round(linked.amount * 1000) !== Math.round(amount * 1000) && ' · Receipt total differs'}</p>}
            {mode === 'new' && <div className="grid grid-cols-2 gap-2">
              <label className="text-sm font-medium">Account<select className={field} disabled={busy} value={account} onChange={event => setAccount(event.target.value)}><option value="bank">Bank</option><option value="cash">Cash</option></select></label>
              <label className="text-sm font-medium">Visibility<select className={field} disabled={busy} value={visibility} onChange={event => setVisibility(event.target.value)}><option value="private">Personal</option><option value="household">Household</option></select></label>
              <label className="col-span-2 text-sm font-medium">Category<select className={field} disabled={busy} value={category ?? defaultCategory} onChange={event => setCategory(event.target.value)}><option value="">Uncategorized</option>{currentExpenses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            </div>}
            <button type="button" disabled={busy || analyzing} onClick={() => void save()} className={`${primary} w-full`}>{analyzing ? 'Matching products…' : 'Save receipt'}</button>
          </>}
        </>
      ))}
    </section>
  )
}
