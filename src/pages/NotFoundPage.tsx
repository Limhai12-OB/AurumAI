import { Compass } from 'lucide-react'
import { Link } from 'react-router'
import { EmptyState } from '@/components/shared/EmptyState'
import { Button } from '@/components/ui/button'

export function NotFoundPage() {
  return (
    <EmptyState
      icon={Compass}
      title="Page not found"
      description="The address does not match any AurumAI page."
      action={<Button asChild variant="outline"><Link to="/">Back to dashboard</Link></Button>}
      className="min-h-[50vh]"
    />
  )
}
