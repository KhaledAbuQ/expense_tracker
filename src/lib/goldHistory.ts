import type { GoldPrice } from '../types'

export interface GoldHistoryPoint { timestamp: number; price: number }
export const GOLD_HISTORY_KEY = 'pocket_expense_gold_history_21k_v1'
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000

/** Real 21k JOD/g observations, retaining the latest quote in each hour. */
export function mergeGoldHistory(history: unknown, quote?: GoldPrice | null, now = Date.now()): GoldHistoryPoint[] {
  const points = Array.isArray(history) ? [...history] : []
  if (quote) points.push({ timestamp: Date.parse(quote.fetched_at), price: Number(quote.price_21k) })
  const hours = new Map<number, GoldHistoryPoint>()
  points.filter((p): p is GoldHistoryPoint => p != null && Number.isFinite(p.timestamp) && Number.isFinite(p.price) && p.price > 0 && p.timestamp >= now - RETENTION_MS && p.timestamp <= now)
    .sort((a, b) => a.timestamp - b.timestamp)
    .forEach(p => hours.set(Math.floor(p.timestamp / 3_600_000), { timestamp: p.timestamp, price: p.price }))
  return [...hours.values()]
}

export function readGoldHistory(quote?: GoldPrice | null): GoldHistoryPoint[] {
  try { return mergeGoldHistory(JSON.parse(localStorage.getItem(GOLD_HISTORY_KEY) || '[]'), quote) }
  catch { return mergeGoldHistory([], quote) }
}
