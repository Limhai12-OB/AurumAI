import { TriangleAlert } from 'lucide-react'
import { useRouteError } from 'react-router'
import { EmptyState } from '@/components/shared/EmptyState'
import { Button } from '@/components/ui/button'

/** Shown when a route throws while rendering or a lazy page fails to load. */
export function RouteErrorPage() {
  const error = useRouteError()
  const message = error instanceof Error ? error.message : 'An unexpected error occurred.'
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background">
      <EmptyState
        icon={TriangleAlert}
        title="Something went wrong"
        description={message}
        action={<Button variant="outline" onClick={() => window.location.assign('/')}>Reload dashboard</Button>}
      />
    </div>
  )
}
