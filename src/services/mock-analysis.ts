/**
 * Demo analysis content: the market analysis summary, "AI" analysis text, trade
 * scenarios and market context. All text is assembled from templates and simple
 * rule-based reads of the loaded candles — no AI model or API is involved, and
 * none of it has been validated, whether the candles are real or simulated.
 */
import { delay, formatPrice } from '@/lib/utils'
import type { AiAnalysis, Direction, MarketAnalysis, MarketContext, Signal, Timeframe, TradeScenario } from '@/types'
import {
  getDataAsOf, getMarketBias, getMarketStructure, getMarketVolatility, getSession, getTimeframeAnalysis,
  getTimeframeSnapshot,
} from './market-data'
import { getCurrentPrediction } from './mock-predictions'

const round2 = (value: number) => Math.round(value * 100) / 100

/** Rule: act only when most timeframes agree and momentum is not stretched. */
export function getSignalAssessment(): Signal {
  const { bias, aligned } = getMarketBias()
  const hourly = getTimeframeSnapshot('1h')
  if (bias === 'bullish' && aligned >= 4 && hourly.rsi < 70) return 'BUY'
  if (bias === 'bearish' && aligned >= 4 && hourly.rsi > 30) return 'SELL'
  return 'WAIT'
}

export function getMarketAnalysis(): MarketAnalysis {
  const { bias, aligned, total } = getMarketBias()
  const hourly = getTimeframeSnapshot('1h')
  const hourlyRead = getTimeframeAnalysis('1h')
  const daily = getTimeframeAnalysis('1D')
  const volatility = getMarketVolatility()
  const signal = getSignalAssessment()
  const prediction = getCurrentPrediction('1h')
  const leading = prediction.direction === 'UP' ? prediction.probabilities.up
    : prediction.direction === 'DOWN' ? prediction.probabilities.down : prediction.probabilities.sideways

  const shortTerm = hourlyRead.trend === 'bullish' ? 'Short-term upward momentum'
    : hourlyRead.trend === 'bearish' ? 'Short-term downward pressure' : 'Short-term consolidation'
  const aboveEma = hourly.close >= hourly.ema50
  const rsiText = hourly.rsi >= 70 ? 'RSI is in overbought territory' : hourly.rsi <= 30 ? 'RSI is in oversold territory'
    : hourlyRead.momentum === 'weak' ? 'RSI indicates weak momentum' : `RSI indicates ${hourlyRead.momentum} momentum`
  const rsiTone: Direction = hourly.rsi > 55 ? 'bullish' : hourly.rsi < 45 ? 'bearish' : 'neutral'

  const explanation =
    signal === 'BUY' ? 'Most timeframes lean bullish and momentum is not stretched, so the demo rules surface a BUY scenario for review.'
    : signal === 'SELL' ? 'Most timeframes lean bearish and momentum is not stretched, so the demo rules surface a SELL scenario for review.'
    : bias === 'bullish' ? 'Although some indicators currently support a bullish scenario, the system is waiting for additional confirmation before presenting a potential trade scenario.'
    : bias === 'bearish' ? 'Although some indicators currently support a bearish scenario, the system is waiting for additional confirmation before presenting a potential trade scenario.'
    : 'Timeframes disagree and the demo rules see no directional edge, so the system is waiting for a clearer picture.'

  return {
    bias,
    trendLabel: `${shortTerm}, ${daily.trend} daily backdrop`,
    signal,
    explanation,
    predictionSummary: `Demo model leans ${prediction.direction} (${leading}%) over the ${prediction.horizon.toLowerCase()} on 1h.`,
    conditions: [
      { text: `Price ${aboveEma ? 'above' : 'below'} EMA 50 on 1h`, tone: aboveEma ? 'bullish' : 'bearish' },
      { text: `${rsiText} (${hourly.rsi.toFixed(1)})`, tone: rsiTone },
      { text: `MACD momentum is ${hourly.macdHistogram > 0 ? 'positive' : 'negative'}`, tone: hourly.macdHistogram > 0 ? 'bullish' : 'bearish' },
      { text: `Volatility is ${volatility.toLowerCase()}`, tone: 'neutral' },
    ],
    volatility,
    agreement: { aligned, total },
    asOf: getDataAsOf(),
  }
}

/** BUY / SELL / WAIT scenarios built from 1h ATR and structure levels. Simulated, not advice. */
export function getTradeScenarios(preferredRiskReward: number): TradeScenario[] {
  const { close, atr } = getTimeframeSnapshot('1h')
  const structure = getMarketStructure('1h')
  const active = getSignalAssessment()
  const rr2 = Math.max(1, preferredRiskReward)
  const rr1 = round2(rr2 / 2)

  const build = (side: 1 | -1) => {
    const near = close - side * atr * 0.05
    const far = close - side * atr * 0.45
    const entryMid = (near + far) / 2
    const stopLoss = far - side * atr * 1.1
    const risk = Math.abs(entryMid - stopLoss)
    return {
      entryLow: round2(Math.min(near, far)),
      entryHigh: round2(Math.max(near, far)),
      stopLoss: round2(stopLoss),
      takeProfit1: round2(entryMid + side * risk * rr1),
      takeProfit2: round2(entryMid + side * risk * rr2),
      riskReward1: rr1,
      riskReward2: rr2,
    }
  }
  const buy = build(1)
  const sell = build(-1)

  return [
    {
      signal: 'BUY',
      title: 'Bullish continuation',
      rationale: 'Pullback entry toward the 1h average range with targets scaled from the stop distance.',
      levels: buy,
      triggers: null,
      validity: 'Next 12 × 1h candles (illustrative)',
      invalidation: [
        `1h close below ${formatPrice(buy.stopLoss)}`,
        'EMA 20 crosses below EMA 50 on 1h',
        'Multi-timeframe agreement drops below 3 of 5',
      ],
      isActive: active === 'BUY',
    },
    {
      signal: 'SELL',
      title: 'Bearish reversal',
      rationale: 'Entry on a bounce toward the 1h average range with targets scaled from the stop distance.',
      levels: sell,
      triggers: null,
      validity: 'Next 12 × 1h candles (illustrative)',
      invalidation: [
        `1h close above ${formatPrice(sell.stopLoss)}`,
        'EMA 20 crosses above EMA 50 on 1h',
        'Multi-timeframe agreement drops below 3 of 5',
      ],
      isActive: active === 'SELL',
    },
    {
      signal: 'WAIT',
      title: 'Stand aside',
      rationale: 'No scenario is favoured until price leaves the recent 1h range with confirming momentum.',
      levels: null,
      triggers: { upper: structure.breakout.rangeHigh, lower: structure.breakout.rangeLow },
      validity: 'Until price leaves the 48-candle range',
      invalidation: [
        `1h close above ${formatPrice(structure.breakout.rangeHigh)} shifts focus to the BUY scenario`,
        `1h close below ${formatPrice(structure.breakout.rangeLow)} shifts focus to the SELL scenario`,
      ],
      isActive: active === 'WAIT',
    },
  ]
}

function buildAnalysis(timeframe: Timeframe): Omit<AiAnalysis, 'id' | 'generatedAt'> {
  const s = getTimeframeSnapshot(timeframe)
  const read = getTimeframeAnalysis(timeframe)
  const daily = getTimeframeAnalysis('1D')
  const structure = getMarketStructure('1h')
  const volatility = getMarketVolatility()
  const prediction = getCurrentPrediction(timeframe)

  // Each check contributes one sentence to either the bullish or bearish list.
  const checks: { bullish: boolean; text: string }[] = [
    { bullish: s.close >= s.ema50, text: `Price (${formatPrice(s.close)}) is ${s.close >= s.ema50 ? 'above' : 'below'} EMA 50 (${formatPrice(s.ema50)}).` },
    { bullish: s.ema20 >= s.ema50, text: `EMA 20 is ${s.ema20 >= s.ema50 ? 'above' : 'below'} EMA 50, a ${s.ema20 >= s.ema50 ? 'positive' : 'negative'} short-term slope.` },
    { bullish: s.macdHistogram > 0, text: `MACD histogram is ${s.macdHistogram > 0 ? 'positive' : 'negative'} (${s.macdHistogram.toFixed(2)}).` },
  ]
  if (s.vwap !== null) {
    checks.push({ bullish: s.close >= s.vwap, text: `Price is ${s.close >= s.vwap ? 'above' : 'below'} session VWAP (${formatPrice(s.vwap)}).` })
  }
  if (s.ema200 !== null) {
    checks.push({ bullish: s.close >= s.ema200, text: `Price is ${s.close >= s.ema200 ? 'above' : 'below'} EMA 200 (${formatPrice(s.ema200)}).` })
  }
  if (s.rsi > 55 || s.rsi < 45) {
    checks.push({ bullish: s.rsi > 55, text: `RSI (14) at ${s.rsi.toFixed(1)} shows ${s.rsi > 55 ? 'positive' : 'negative'} momentum.` })
  }
  if (timeframe !== '1D' && daily.bias !== 'neutral') {
    checks.push({ bullish: daily.bias === 'bullish', text: `The daily timeframe bias is ${daily.bias}.` })
  }
  const bullishPoints = checks.filter((c) => c.bullish).map((c) => c.text)
  const bearishPoints = checks.filter((c) => !c.bullish).map((c) => c.text)
  const bearishBias = read.bias === 'bearish'

  const nearestSupport = structure.support[0]
  const nearestResistance = structure.resistance[0]
  const invalidation =
    read.bias === 'bullish' ? [
      nearestSupport ? `A ${timeframe} close below the ${formatPrice(nearestSupport.low)}–${formatPrice(nearestSupport.high)} support zone.` : `A ${timeframe} close below EMA 50 (${formatPrice(s.ema50)}).`,
      'EMA 20 crossing below EMA 50.',
      'RSI (14) falling below 45.',
    ] : read.bias === 'bearish' ? [
      nearestResistance ? `A ${timeframe} close above the ${formatPrice(nearestResistance.low)}–${formatPrice(nearestResistance.high)} resistance zone.` : `A ${timeframe} close above EMA 50 (${formatPrice(s.ema50)}).`,
      'EMA 20 crossing above EMA 50.',
      'RSI (14) rising above 55.',
    ] : [
      `A decisive ${timeframe} close outside the ${formatPrice(structure.breakout.rangeLow)}–${formatPrice(structure.breakout.rangeHigh)} range would end the neutral read.`,
      'RSI (14) leaving the 45–55 band with a matching MACD cross.',
    ]

  const leading = Math.max(prediction.probabilities.up, prediction.probabilities.down, prediction.probabilities.sideways)
  return {
    title: `XAUUSD ${timeframe} — ${read.bias === 'neutral' ? 'mixed picture' : `${read.bias} lean`}`,
    timeframe,
    bias: read.bias,
    summary:
      `On the loaded ${timeframe} candles the rule set reads ${read.bias} with ${read.momentum} momentum ` +
      `(${bullishPoints.length} bullish vs ${bearishPoints.length} bearish checks). ` +
      `The demo model's illustrative lean is ${prediction.direction} at ${leading}% over the ${prediction.horizon.toLowerCase()}.`,
    supporting: bearishBias ? bearishPoints : bullishPoints,
    conflicting: bearishBias ? bullishPoints : bearishPoints,
    risks: [
      `Volatility is ${volatility.toLowerCase()} — ATR (14) on ${timeframe} is ${formatPrice(s.atr)}, so stops inside that distance are exposed to noise.`,
      'A high-impact USD release (see demo market context) could override technical conditions.',
      'This output is template-based and rule-driven. It has not been backtested or validated, regardless of the data source.',
    ],
    invalidation,
    dataAsOf: getDataAsOf(),
  }
}

/**
 * Simulates an analysis request. Resolves with predefined, deterministic
 * content after a short artificial delay.
 * Phase 2 seam: swap this for a call to the real analysis backend.
 */
export async function generateMockAnalysis(timeframe: Timeframe): Promise<AiAnalysis> {
  await delay(1400)
  const generatedAt = Date.now()
  return { ...buildAnalysis(timeframe), id: `analysis_${generatedAt.toString(36)}`, generatedAt }
}

/** Static demo context. Events are placeholders with relative offsets, not a real calendar. */
export function getMarketContext(): MarketContext {
  const session = getSession(getDataAsOf())
  const volatility = getMarketVolatility()
  return {
    session,
    sessionNote: session === 'Closed' ? 'Market closed at the latest candle.' : `${session} session at the latest candle (approximate, by UTC hour).`,
    volatility,
    volatilityNote: 'Classified from 1h ATR (14) versus its recent average.',
    usdContext: { label: 'USD slightly softer', tone: 'bullish', note: 'Demo DXY is down 0.18% on the session — typically a mild tailwind for gold.' },
    sentiment: { bullishPercent: 62, label: 'Moderately bullish', note: 'Illustrative positioning gauge. Not sourced from any real survey or feed.' },
    events: [
      { id: 'evt_cpi', name: 'US CPI (m/m)', currency: 'USD', impact: 'High', when: 'T + 1 day', note: 'Inflation print' },
      { id: 'evt_fomc', name: 'Federal Reserve rate decision', currency: 'USD', impact: 'High', when: 'T + 6 days', note: 'Policy statement and press conference' },
      { id: 'evt_pce', name: 'Core PCE price index', currency: 'USD', impact: 'Medium', when: 'T + 9 days', note: 'Fed-preferred inflation gauge' },
      { id: 'evt_nfp', name: 'Non-Farm Payrolls', currency: 'USD', impact: 'High', when: 'T + 15 days', note: 'Monthly employment report' },
    ],
  }
}
