type SkeletonProps = {
  className?: string
}

export function Skeleton({ className = '' }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={`min-h-3 rounded-control bg-line motion-safe:animate-pulse ${className}`}
    />
  )
}
