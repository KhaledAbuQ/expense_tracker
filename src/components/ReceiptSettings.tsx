import { useEffect, useState } from 'react'
import { ArrowLeft, KeyRound } from 'lucide-react'
import { callReceiptService, usesAndroidDeepSeek } from '../lib/receipts'

export default function ReceiptSettings({ onBack }: { onBack: () => void }) {
  const [apiKey, setApiKey] = useState('')
  const [configured, setConfigured] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    let active = true
    void callReceiptService<{ configured: boolean }>({ action: 'settings' }).then(data => {
      if (active) setConfigured(data.configured)
    }).catch(() => {
      if (active) setMessage('Could not load receipt settings.')
    })
    return () => { active = false }
  }, [])

  async function updateKey(action: 'save-key' | 'remove-key') {
    setBusy(true)
    setMessage('')
    try {
      const data = await callReceiptService<{ configured: boolean }>(action === 'save-key' ? { action, key: apiKey.trim() } : { action })
      setConfigured(data.configured)
      setApiKey('')
      setMessage(data.configured ? 'DeepSeek API key saved.' : 'DeepSeek API key removed.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not update the API key.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-4" aria-label="Receipt settings">
      <button type="button" disabled={busy} onClick={onBack} className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-gray-300"><ArrowLeft size={16} /> Back</button>
      <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900 dark:text-white"><KeyRound size={20} /> DeepSeek API key</h2>
      <p className="text-sm text-slate-600 dark:text-gray-300">{usesAndroidDeepSeek()
        ? 'Enter your DeepSeek API key once on this phone. Android encrypts it for your Pocket Expenses account.'
        : 'Add a key from your DeepSeek Platform account. Pocket Expenses stores it encrypted for your account.'}</p>
      {configured && <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">{usesAndroidDeepSeek() ? 'A key is saved on this phone.' : 'A key is saved.'}</p>}
      <form className="space-y-3" onSubmit={event => { event.preventDefault(); if (!busy && apiKey.trim()) void updateKey('save-key') }}>
        <label className="block text-sm font-medium text-slate-900 dark:text-white" htmlFor="receipt-api-key">API key</label>
        <input id="receipt-api-key" type="password" value={apiKey} onChange={event => setApiKey(event.target.value)} autoComplete="off" autoCapitalize="none" disabled={busy} maxLength={253}
          spellCheck={false} placeholder="sk-…" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-slate-900 dark:border-gray-700 dark:bg-gray-800 dark:text-white" />
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={busy || !apiKey.trim()} className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            {configured ? 'Replace key' : 'Save key'}
          </button>
          {configured && <button type="button" disabled={busy} onClick={() => void updateKey('remove-key')} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-red-600 dark:border-gray-700 dark:text-red-400 disabled:opacity-50">Remove key</button>}
        </div>
      </form>
      {message && <p role="status" className="text-sm text-slate-700 dark:text-gray-200">{message}</p>}
    </section>
  )
}
