import { build } from 'esbuild'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const result = await build({ entryPoints: ['src/lib/goldHistory.ts'], bundle: true, platform: 'node', format: 'esm', write: false })
const { mergeGoldHistory, readGoldHistory } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`)
const now = Date.parse('2026-10-24T12:30:00Z')
const point = (hours, price) => ({ timestamp: now - hours * 3600000, price })

test('history sorts quotes, deduplicates hours and retains the newest observation', () => {
  const history = [point(3, 90), point(1, 92), point(2, 91)]
  const quote = { fetched_at: new Date(now - 3600000 + 1000).toISOString(), price_21k: 93 }
  const merged = mergeGoldHistory(history, quote, now)
  assert.deepEqual(merged.map(p => p.price), [90, 91, 93])
  assert.equal(history.length, 3)
  assert.deepEqual(mergeGoldHistory(merged, quote, now), merged)
})

test('history rejects malformed, future, nonpositive and expired data', () => {
  assert.deepEqual(mergeGoldHistory([null, {}, point(721, 80), point(-1, 90), point(1, 0), point(2, NaN), point(1, 91)], null, now), [point(1, 91)])
  assert.deepEqual(mergeGoldHistory({ invalid: true }, null, now), [])
})

test('offline cache failures preserve a usable current quote', () => {
  globalThis.localStorage = { getItem: () => { throw new Error('Unavailable') } }
  const quote = { fetched_at: new Date(Date.now() - 1000).toISOString(), price_21k: 90 }
  assert.deepEqual(readGoldHistory(quote), [{ timestamp: Date.parse(quote.fetched_at), price: 90 }])
  assert.deepEqual(readGoldHistory(), [])
})
