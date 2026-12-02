import { supabase } from './supabase'
import { Capacitor } from '@capacitor/core'
import type { ReceiptAction } from './receiptAI'

export const usesAndroidDeepSeek = () => Capacitor.getPlatform() === 'android'

export interface ReceiptItem {
  description: string
  search_name?: string | null
  quantity: string
  line_total_jod: string
  discount_jod: string
  pack_size: string
  barcode: string
  product_key: string | null
}

export interface SavedReceipt {
  expense_id: string
  merchant: string
  purchased_on: string
  total_jod: number
  revision: number
}

export interface ScannedReceipt {
  merchant: string | null
  purchased_on: string | null
  currency: string | null
  total_jod: string | null
  items: Array<Partial<ReceiptItem> & Pick<ReceiptItem, 'description'>>
}

export const blankReceiptItem = (): ReceiptItem => ({
  description: '', quantity: '1', line_total_jod: '', discount_jod: '', pack_size: '', barcode: '', product_key: null,
})

export function receiptDecimal(value: string | number) {
  const text = String(value).trim().replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 0xf)).replace(/٫/g, '.')
  return /^\d{1,7}(?:\.\d{1,3})?$/.test(text) ? Number(text) : null
}

export function itemPayload(item: ReceiptItem) {
  const quantity = receiptDecimal(item.quantity)
  const total = receiptDecimal(item.line_total_jod)
  const discount = receiptDecimal(item.discount_jod)
  if (!item.description.trim() || quantity === null || quantity <= 0 || total === null
    || (item.discount_jod.trim() && discount === null)
    || (item.barcode.trim() && !/^(?:\d{8}|\d{12,14})$/.test(item.barcode.trim()))) return null
  return { description: item.description.trim(), quantity, line_total_jod: total, discount_jod: discount,
    pack_size: item.pack_size.trim(), barcode: item.barcode.trim(), product_key: item.product_key }
}

export async function callReceiptService<T>(body: ReceiptAction, signal?: AbortSignal): Promise<T> {
  if (usesAndroidDeepSeek()) {
    const { runAndroidReceiptAction } = await import('./receiptAI')
    return await runAndroidReceiptAction(body, signal) as T
  }
  const { data, error } = await supabase.functions.invoke<T>('receipt-scan', { body, signal })
  if (error) {
    const response = (error as { context?: unknown }).context
    const payload = response instanceof Response ? await response.json().catch(() => null) : null
    throw new Error(payload?.error ?? 'Could not reach the receipt service. Try again or enter the receipt manually.')
  }
  if (!data) throw new Error('The receipt service returned no result.')
  return data
}

export async function receiptImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/') || !file.size || file.size > 25_000_000) {
    throw new Error('Choose a receipt photo under 25 MB.')
  }
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const scale = Math.min(1, 1700 / image.naturalWidth, 4400 / image.naturalHeight)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Could not prepare this receipt photo.')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.9, 0.78, 0.65]) {
      const data = canvas.toDataURL('image/jpeg', quality)
      if (data.startsWith('data:image/jpeg;base64,') && data.length <= 5_000_000) return data
    }
    throw new Error('This photo is too large. Crop it to the receipt and try again.')
  } finally {
    URL.revokeObjectURL(url)
  }
}
