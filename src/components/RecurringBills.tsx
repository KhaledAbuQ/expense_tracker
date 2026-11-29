import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import { Repeat } from 'lucide-react'
import Modal from './Modal'
import { useAuth } from '../context/AuthContext'
import { billFrequencies, listRecurringBills, stopRecurringBill, syncRecurringBills, type RecurringBill } from '../lib/recurringBills'
import { formatCurrency, parseDateOnly } from '../lib/utils'

interface Props {
  open: boolean
  onClose: () => void
}

export default function RecurringBills({ open, onClose }: Props) {
  const { member } = useAuth()
  const [bills, setBills] = useState<RecurringBill[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [stopping, setStopping] = useState<string | null>(null)
  const memberId = member?.id

  useEffect(() => {
    if (!open || !memberId) return
    let active = true
    setLoading(true)
    setError('')
    void syncRecurringBills(memberId).then(listRecurringBills).then(
      rows => { if (active) setBills(rows) },
      err => { if (active) setError(err instanceof Error ? err.message : 'Could not load recurring bills.') },
    ).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [open, memberId, retry])

  const stop = async (bill: RecurringBill) => {
    if (!window.confirm('Stop this recurring bill? Future scheduled entries will be removed. Entries dated today or earlier will stay.')) return
    setStopping(bill.id)
    setError('')
    try {
      await stopRecurringBill(bill.id)
      setBills(current => current.filter(row => row.id !== bill.id))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not stop this recurring bill.')
    } finally {
      setStopping(null)
    }
  }

  return <Modal isOpen={open} onClose={onClose} title="Recurring bills">
    <div className="space-y-4 text-sm text-slate-700 dark:text-slate-200">
      {error && <p role="alert" className="text-red-700 dark:text-red-300">{error} <button type="button" className="underline" onClick={() => setRetry(value => value + 1)}>Retry</button></p>}
      {loading ? <p role="status">Loading recurring bills…</p> : bills.length === 0 ? (
        !error && <p>Choose a repeat frequency when adding an expense to schedule a bill.</p>
      ) : (
        <ul className="divide-y divide-slate-200 dark:divide-slate-700">
          {bills.map(bill => (
            <li key={bill.id} className="flex flex-wrap items-center gap-3 py-3">
              <Repeat size={18} className="shrink-0 text-indigo-500" aria-hidden="true" />
              <div className="min-w-0 flex-1 break-words">
                <p className="font-semibold">{bill.description || 'Recurring bill'} · {formatCurrency(Number(bill.amount))}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{billFrequencies[bill.frequency]} · Starts {format(parseDateOnly(bill.starts_on), 'MMM d, yyyy')}</p>
              </div>
              <button type="button" disabled={stopping !== null} onClick={() => void stop(bill)} className="min-h-11 rounded-lg px-2 font-medium text-red-700 disabled:opacity-50 dark:text-red-300">
                {stopping === bill.id ? 'Stopping…' : 'Stop repeating'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  </Modal>
}
