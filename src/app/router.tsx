import { lazy } from 'react'
import { createBrowserRouter } from 'react-router'
import { MainLayout } from '@/components/layout/MainLayout'
import { DashboardPage } from '@/pages/DashboardPage'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { RouteErrorPage } from '@/pages/RouteErrorPage'

// The dashboard ships in the main bundle; secondary pages load on demand.
const MarketAnalysisPage = lazy(() => import('@/pages/MarketAnalysisPage'))
const PredictionsPage = lazy(() => import('@/pages/PredictionsPage'))
const BacktestingPage = lazy(() => import('@/pages/BacktestingPage'))
const TradingJournalPage = lazy(() => import('@/pages/TradingJournalPage'))
const AlertsPage = lazy(() => import('@/pages/AlertsPage'))
const SettingsPage = lazy(() => import('@/pages/SettingsPage'))

export const router = createBrowserRouter([
  {
    path: '/',
    element: <MainLayout />,
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'analysis', element: <MarketAnalysisPage /> },
      { path: 'predictions', element: <PredictionsPage /> },
      { path: 'backtesting', element: <BacktestingPage /> },
      { path: 'journal', element: <TradingJournalPage /> },
      { path: 'alerts', element: <AlertsPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])
