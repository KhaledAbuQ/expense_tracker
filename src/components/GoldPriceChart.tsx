import { useState } from 'react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { GoldHistoryPoint } from '../lib/goldHistory'

export default function GoldPriceChart({ history }: { history: GoldHistoryPoint[] }) {
  const [days, setDays] = useState(7)
  const points = history.filter(p => p.timestamp >= Date.now() - days * 86_400_000)
  const first = points[0]
  const last = points[points.length - 1]
  const change = first && last ? last.price - first.price : 0
  const dateLabel = (value: number) => new Date(value).toLocaleDateString('en', { month: 'short', day: 'numeric' })
  return <div className="gold-price-history">
    <div className="gold-history-heading"><span>Price history · 21k</span><div role="group" aria-label="Gold chart period">{[1, 7, 30].map(d => <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}>{d === 1 ? '24H' : `${d}D`}</button>)}</div></div>
    {points.length >= 2 ? <>
      <p className={`gold-price-change ${change < 0 ? 'is-down' : ''}`}>{change > 0 ? '+' : ''}{change.toFixed(2)} JOD ({change > 0 ? '+' : ''}{(change / first.price * 100).toFixed(2)}%) <span>over recorded period</span></p>
      <div role="img" aria-label={`Gold price from ${first.price.toFixed(2)} to ${last.price.toFixed(2)} JOD per gram, ${dateLabel(first.timestamp)} to ${dateLabel(last.timestamp)}`}>
        <ResponsiveContainer width="100%" height={140}><AreaChart data={points} margin={{ top: 10, right: 6, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#e9d6a5" strokeDasharray="3 3" />
          <XAxis dataKey="timestamp" type="number" domain={['dataMin', 'dataMax']} tickFormatter={dateLabel} tick={{ fontSize: 10 }} minTickGap={45} axisLine={false} tickLine={false} />
          <YAxis domain={['auto', 'auto']} width={45} tick={{ fontSize: 10 }} tickFormatter={v => Number(v).toFixed(2)} axisLine={false} tickLine={false} />
          <Tooltip labelFormatter={v => new Date(Number(v)).toLocaleString()} formatter={(v: number) => [`${v.toFixed(3)} JOD / g`, '21k gold']} />
          <Area type="linear" dataKey="price" stroke="#a57518" strokeWidth={2} fill="#d9b253" fillOpacity={0.18} isAnimationActive={false} />
        </AreaChart></ResponsiveContainer>
      </div>
    </> : <p className="gold-history-empty">{points.length ? 'First price recorded. The graph will appear after a later hourly quote.' : 'No prices recorded for this period yet.'}</p>}
    <small>Quotes saved on this device · refreshed when you open the app</small>
  </div>
}
