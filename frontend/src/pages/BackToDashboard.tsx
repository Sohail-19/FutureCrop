import { Link } from 'react-router'
import { Icon } from '../components/Icon'
import { dashboard } from '../navigation/modules'

export function BackToDashboard() {
  return (
    <Link to={dashboard.path}
      className="inline-flex min-h-11 items-center gap-2 rounded-control px-2 text-sm font-semibold text-action-ink hover:bg-neutral-soft hover:underline motion-safe:transition-colors">
      <Icon name="back" className="size-4" />
      Back to Dashboard
    </Link>
  )
}
