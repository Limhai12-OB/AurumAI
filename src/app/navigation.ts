import { Bell, BookOpenText, CandlestickChart, FlaskConical, LayoutDashboard, Settings, Sparkles, type LucideIcon } from 'lucide-react'

export interface NavItem {
  path: string
  label: string
  description: string
  icon: LucideIcon
}

export const NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Dashboard', description: 'Market overview and chart', icon: LayoutDashboard },
  { path: '/analysis', label: 'Market Analysis', description: 'Indicators, structure and analysis', icon: CandlestickChart },
  { path: '/predictions', label: 'Predictions', description: 'Model predictions and evaluation', icon: Sparkles },
  { path: '/backtesting', label: 'Backtesting', description: 'Strategy and model backtests on stored candles', icon: FlaskConical },
  { path: '/journal', label: 'Trading Journal', description: 'Record and review trades', icon: BookOpenText },
  { path: '/alerts', label: 'Alerts', description: 'Price and indicator alerts', icon: Bell },
  { path: '/settings', label: 'Settings', description: 'Preferences and placeholders', icon: Settings },
]

export function findNavItem(pathname: string): NavItem | undefined {
  return NAV_ITEMS.find((item) => (item.path === '/' ? pathname === '/' : pathname.startsWith(item.path)))
}
