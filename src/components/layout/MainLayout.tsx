import { Loader2 } from 'lucide-react'
import { Suspense, useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Header } from './Header'
import { Sidebar, SidebarContent } from './Sidebar'

function PageFallback() {
  return (
    <div className="flex h-64 items-center justify-center gap-2 text-xs text-muted-foreground" role="status">
      <Loader2 className="size-4 animate-spin" aria-hidden /> Loading page…
    </div>
  )
}

export function MainLayout() {
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const { pathname } = useLocation()

  useEffect(() => {
    document.getElementById('main-scroll')?.scrollTo({ top: 0 })
  }, [pathname])

  return (
    <div className="flex h-dvh overflow-hidden bg-background">
      <Sidebar />
      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent side="left" className="w-64 gap-0 bg-surface p-0" showCloseButton={false}>
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SheetDescription className="sr-only">AurumAI pages</SheetDescription>
          <SidebarContent onNavigate={() => setMobileNavOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <Header onOpenMobileNav={() => setMobileNavOpen(true)} />
        <main id="main-scroll" className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1760px] p-3 sm:p-4 xl:p-5">
            <Suspense fallback={<PageFallback />}>
              <Outlet />
            </Suspense>
          </div>
        </main>
        <footer className="flex h-7 shrink-0 items-center gap-2 border-t bg-surface px-3 text-[11px] text-muted-foreground sm:px-5">
          <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
          <span className="truncate">
            Simulated data · fixed demo snapshot · no live market connection · not financial advice
          </span>
          <span className="num ml-auto hidden shrink-0 sm:block">AurumAI v0.1 · Phase 1</span>
        </footer>
      </div>
    </div>
  )
}
