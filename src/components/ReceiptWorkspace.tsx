import { useEffect, useLayoutEffect, useState } from 'react'
import { ChevronRight, Plus, ReceiptText, Settings2, Store, TrendingUp } from 'lucide-react'
import { endOfMonth, format, startOfMonth, subMonths } from 'date-fns'
import type { Category, Expense } from '../types'
import type { SavedReceipt } from '../lib/receipts'
import { supabase } from '../lib/supabase'
import { formatCurrency, formatDate } from '../lib/utils'
import ReceiptEditor from './ReceiptEditor'
import ReceiptSettings from './ReceiptSettings'

type ReceiptExpense = Pick<Expense, 'id' | 'member_id' | 'amount' | 'date' | 'description' | 'visibility'>
type ReceiptWithExpense = SavedReceipt & { expense: ReceiptExpense }

interface Insights {
  receipt_count: number
  receipt_total: number
  top_items: { item_key: string; name: string; amount: number; purchases: number }[]
  price_increases: { product_key: string; name: string; previous_price: number; current_price: number; increase: number }[]
}

const action = 'inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200'
const panel = 'market-panel space-y-3'
const PAGE_SIZE = 25

export default function ReceiptWorkspace({ memberId, categories, onSaved }: {
  memberId: string
  categories: Category[]
  onSaved: () => void
}) {
  const [scope, setScope] = useState<'personal' | 'household'>('personal')
  const [month, setMonth] = useState<'current' | 'previous'>('current')
  const [page, setPage] = useState(0)
  const [view, setView] = useState<{ kind: 'editor'; expense: ReceiptExpense | null } | { kind: 'settings' } | null>(null)
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ key: string; receipts: ReceiptWithExpense[]; insights: Insights; hasMore: boolean } | null>(null)
  const [error, setError] = useState('')
  const selectedMonth = month === 'current' ? new Date() : subMonths(new Date(), 1)
  const from = format(startOfMonth(selectedMonth), 'yyyy-MM-dd')
  const to = format(endOfMonth(selectedMonth), 'yyyy-MM-dd')
  const key = `${scope}:${from}:${page}:${revision}`
  const current = result?.key === key ? result : null

  useLayoutEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' }) }, [view])

  useEffect(() => {
    const controller = new AbortController()
    setError('')
    async function load() {
      const recent = supabase.from('expense_receipts').select('expense_id,merchant,purchased_on,total_jod,revision,expense:expenses!inner(id,member_id,amount,date,description,visibility)')
        .gte('purchased_on', from).lte('purchased_on', to).order('purchased_on', { ascending: false }).order('expense_id')
        .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).abortSignal(controller.signal)
      const [receipts, insights] = await Promise.all([
        scope === 'personal' ? recent.eq('expense.member_id', memberId) : recent.eq('expense.visibility', 'household'),
        supabase.rpc('receipt_spending_insights', { p_from: from, p_to: to, p_scope: scope }).abortSignal(controller.signal),
      ])
      if (controller.signal.aborted) return
      if (receipts.error || insights.error || !insights.data) throw new Error('Couldn’t load receipts.')
      const rows = (receipts.data ?? []) as unknown as ReceiptWithExpense[]
      setResult({ key, receipts: rows.slice(0, PAGE_SIZE), insights: insights.data, hasMore: rows.length > PAGE_SIZE })
    }
    void load().catch(error => { if (!controller.signal.aborted) setError(error.message || 'Couldn’t load receipts.') })
    return () => controller.abort()
  }, [from, key, memberId, page, scope, to])

  if (view?.kind === 'settings') return <ReceiptSettings onBack={() => setView(null)} />
  if (view?.kind === 'editor') return <ReceiptEditor expense={view.expense} categories={categories} memberId={memberId} onBack={() => setView(null)} onSaved={() => {
    setView(null)
    setRevision(value => value + 1)
    onSaved()
  }} />

  return (
    <section aria-label="Receipts" className="space-y-4">
      <div className="market-hero market-receipts space-y-4">
        <div className="flex items-center gap-3"><span className="market-icon"><ReceiptText size={22} aria-hidden="true" /></span>
          <h2 className="text-2xl font-bold tracking-tight">Receipts</h2></div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setView({ kind: 'editor', expense: null })} className="inline-flex items-center gap-2 rounded-xl bg-indigo-700 px-3 py-2 text-sm font-semibold text-white"><Plus size={16} aria-hidden="true" /> Add receipt</button>
          <button type="button" aria-label="Receipt settings" onClick={() => setView({ kind: 'settings' })} className={action}><Settings2 size={15} aria-hidden="true" /> Settings</button>
        </div>
      </div>
      <div className="market-filter flex flex-wrap gap-3">
        <label className="text-sm font-medium">Scope<select className={`${action} ml-2`} value={scope} onChange={event => { setScope(event.target.value as typeof scope); setPage(0) }}>
          <option value="personal">Personal</option><option value="household">Household</option>
        </select></label>
        <label className="text-sm font-medium">Period<select className={`${action} ml-2`} value={month} onChange={event => { setMonth(event.target.value as typeof month); setPage(0) }}>
          <option value="current">This month</option><option value="previous">Last month</option>
        </select></label>
      </div>
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error} <button type="button" className="underline" onClick={() => setRevision(value => value + 1)}>Try again</button></p>}
      {!error && !current && <p role="status" className="text-sm text-slate-600 dark:text-gray-300">Loading receipts…</p>}
      {current && (
        <>
          <section className={panel} aria-label="Receipt spending">
            <h3 className="font-semibold">Receipt spending</h3>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <strong className="text-2xl tracking-tight tabular-nums">{formatCurrency(current.insights.receipt_total)}</strong>
              <span className="market-count">{current.insights.receipt_count} {current.insights.receipt_count === 1 ? 'receipt' : 'receipts'}</span>
            </div>
            {current.insights.top_items.length > 0 && <>
              <h4 className="text-sm font-semibold">Top items by spend</h4>
              <ul className="space-y-2 text-sm">{current.insights.top_items.map(item => (
                <li key={item.item_key} className="flex justify-between gap-3"><span>{item.name}<span className="block text-xs text-slate-500 dark:text-gray-400">{item.purchases} {item.purchases === 1 ? 'purchase' : 'purchases'}</span></span><strong className="whitespace-nowrap">{formatCurrency(item.amount)}</strong></li>
              ))}</ul>
            </>}
          </section>
          {current.insights.price_increases.length > 0 && <section className={panel} aria-label="Price increases">
            <h3 className="flex items-center gap-2 font-semibold"><TrendingUp size={17} aria-hidden="true" /> Price increases since your last purchase</h3>
            <ul className="space-y-2 text-sm">{current.insights.price_increases.map(item => (
              <li key={item.product_key} className="flex justify-between gap-3"><span>{item.name}<span className="block text-xs text-slate-500 dark:text-gray-400">{formatCurrency(item.previous_price)} → {formatCurrency(item.current_price)} per pack</span></span><strong className="whitespace-nowrap text-amber-700 dark:text-amber-300">+{formatCurrency(item.increase)}</strong></li>
            ))}</ul>
          </section>}
          <section className={panel} aria-label="Purchase history">
            <h3 className="flex items-center gap-2 font-semibold"><Store size={17} aria-hidden="true" /> Purchase history</h3>
            {current.receipts.length === 0 && <p className="text-sm text-slate-600 dark:text-gray-300">No receipts in this period.</p>}
            <ul className="divide-y divide-slate-100 dark:divide-gray-700">{current.receipts.map(receipt => (
              <li key={receipt.expense_id}><button type="button" onClick={() => setView({ kind: 'editor', expense: receipt.expense })} className="flex w-full items-center justify-between gap-3 py-2 text-left text-sm">
                <span className="market-row-icon"><ReceiptText size={17} aria-hidden="true" /></span>
                <span className="min-w-0 break-words font-medium">{receipt.merchant}<span className="block text-xs text-slate-500 dark:text-gray-400">{formatDate(receipt.purchased_on)}</span></span>
                <span className="ml-auto whitespace-nowrap font-semibold">{formatCurrency(receipt.total_jod)}</span><ChevronRight size={16} aria-hidden="true" />
              </button></li>
            ))}</ul>
            {(page > 0 || current.hasMore) && <div className="flex justify-between gap-2">
              <button type="button" className={`${action} disabled:opacity-50`} disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
              <button type="button" className={`${action} disabled:opacity-50`} disabled={!current.hasMore} onClick={() => setPage(page + 1)}>Next</button>
            </div>}
          </section>
        </>
      )}
    </section>
  )
}
