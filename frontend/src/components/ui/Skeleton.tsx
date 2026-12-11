type SkeletonProps = {
  className?: string
}

export function Skeleton({ className = '' }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={`skeleton-shimmer relative min-h-3 overflow-hidden rounded-control ${className}`}
    />
  )
}
