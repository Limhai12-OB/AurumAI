# AurumAI

Trading intelligence dashboard for **XAUUSD** (Gold / US Dollar).

**Phase 1 is a frontend-only build on simulated data.** There is no live market
feed, no AI model, no broker connection and no backend. Every price, indicator
value, prediction, scenario and backtest result is generated from a fixed,
seeded mock dataset and is labelled as simulated in the UI.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check + production build into dist/
npm run preview    # serve the production build
```

Requires Node 20+.

## Stack

React 19 · TypeScript · Vite · Tailwind CSS v4 · shadcn/ui (Radix) · Lucide ·
TradingView Lightweight Charts v5 · Recharts · React Router · Zustand.

## Structure

```
src/
  app/          App shell, router, navigation config
  components/
    layout/     Sidebar, Header, MainLayout, search, notifications, user menu
    dashboard/  Chart and dashboard panels (reused by the analysis page)
    shared/     Panel, badges, selectors, form helpers, empty states
    ui/         shadcn/ui primitives
  features/     Page-specific pieces: analysis, backtest, journal, alerts
  pages/        One component per route
  services/     Mock data layer (the only place mock values live)
  store/        Zustand stores (app, settings, analysis, journal, alerts)
  lib/          Indicators, chart helpers, formatting, PRNG
  types/        Shared domain types
  styles/       Theme tokens and base styles
```

## How the mock data works

- `services/mock-market-data.ts` generates one deterministic 5-minute series
  (seeded PRNG, drift regimes, volatility clustering, session activity) ending
  at a fixed snapshot time, then aggregates it into 15m / 1h / 4h / 1D.
- Indicators (EMA, Bollinger, RSI, MACD, ATR, VWAP) are **calculated** from
  those candles in `lib/indicators.ts`. Trend, bias, multi-timeframe agreement,
  market structure, the signal assessment, scenarios and the demo prediction are
  all derived from the same series, so the panels agree with the chart.
- The "AI analysis" is template text filled from those derived values after an
  artificial delay. Backtest results come from a seeded random process keyed on
  the form input. Neither involves a model or an engine.
- Journal entries, alerts, settings and generated analyses persist in
  `localStorage` (`aurumai.*` keys).

## Adding real integrations later

Components depend only on the types in `src/types` and the functions exported
from `src/services`. To connect real systems, replace the bodies of those
functions (market data, `generateMockAnalysis`, `runMockBacktest`, prediction
history) with API calls; the market-data getters are synchronous today and will
need to become async (e.g. behind a query hook) when they do.

## Notes

- Chart: drag to pan, Ctrl/⌘ + scroll (or pinch) to zoom, plain scroll moves the
  page. In full-screen mode the wheel zooms directly.
- Not financial advice. Nothing in this app is a trading recommendation.
