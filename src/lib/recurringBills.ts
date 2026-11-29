import { format } from 'date-fns'
import type { ExpenseFormData } from '../types'
import { cachedFinance, invalidateFinance } from './financeCache'
import { supabase } from './supabase'

export const billFrequencies = {
  weekly: 'Weekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
} as const

export type BillFrequency = keyof typeof billFrequencies
export type RecurringBillRequest = { id: string; frequency: BillFrequency }
export type RecurringBill = {
  id: string
  amount: number
  description: string | null
  starts_on: string
  frequency: BillFrequency
}

const today = () => format(new Date(), 'yyyy-MM-dd')
export const recurringBillsUpgradeMessage = 'Run the latest supabase/schema.sql in your Supabase SQL Editor to enable recurring bills.'

function checkError(error: { code: string; message: string } | null) {
  if (!error) return
  if (['PGRST202', 'PGRST205', '42P01', '42883'].includes(error.code)) throw new Error(recurringBillsUpgradeMessage)
  throw new Error(error.message)
}

export function syncRecurringBills(memberId: string) {
  const date = today()
  return cachedFinance(`recurring-bills-sync:${memberId}:${date}`, async () => {
    const { data, error } = await supabase.rpc('sync_recurring_bills', { p_today: date })
    // Expenses must still load on older household servers and during a sync failure.
    if (error) {
      if (['PGRST202', '42883'].includes(error.code)) return
      throw error
    }
    if (Number(data) > 0) invalidateFinance('expenses')
  }).catch(() => {})
}

export async function createRecurringBill(form: ExpenseFormData, recurrence: RecurringBillRequest) {
  const { error } = await supabase.rpc('create_recurring_bill', {
    p_id: recurrence.id,
    p_amount: form.amount,
    p_description: form.description,
    p_category_id: form.category_id || null,
    p_starts_on: form.date,
    p_frequency: recurrence.frequency,
    p_visibility: form.visibility,
    p_account_type: form.account_type,
    p_today: today(),
  })
  checkError(error)
  invalidateFinance('expenses')
}

export async function listRecurringBills(): Promise<RecurringBill[]> {
  const { data, error } = await supabase
    .from('recurring_bills')
    .select('id, amount, description, starts_on, frequency')
    .is('stopped_at', null)
    .order('starts_on', { ascending: true })
    .order('id', { ascending: true })
  checkError(error)
  return data ?? []
}

export async function stopRecurringBill(id: string) {
  const { error } = await supabase.rpc('stop_recurring_bill', { p_id: id, p_today: today() })
  checkError(error)
  invalidateFinance('expenses')
}
