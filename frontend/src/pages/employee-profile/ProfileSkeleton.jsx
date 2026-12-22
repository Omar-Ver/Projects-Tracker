import { CardSkeleton, Skeleton } from '../../components/ui'

/** The profile while it loads: same layout as the real page (header card, tabs, two columns), so nothing jumps. */
export function ProfileSkeleton() {
  return (
    <div role="status" aria-label="Loading profile">
      <Skeleton className="mb-4 h-4 w-24" />
      <div className="card mb-6 flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
        <Skeleton className="h-14 w-14 shrink-0 rounded-2xl" />
        <div className="flex-1 space-y-2.5">
          <Skeleton className="h-6 w-56 max-w-full" />
          <div className="flex flex-wrap gap-2"><Skeleton className="h-5 w-16 rounded-full" /><Skeleton className="h-5 w-40" /><Skeleton className="h-5 w-20" /></div>
        </div>
        <div className="flex flex-wrap gap-2"><Skeleton className="h-9 w-20" /><Skeleton className="h-9 w-24" /><Skeleton className="h-9 w-28" /></div>
      </div>
      <div className="mb-6 flex gap-2"><Skeleton className="h-9 w-24" /><Skeleton className="h-9 w-24" /></div>
      <div className="grid gap-7 lg:grid-cols-3">
        <div className="space-y-7 lg:col-span-2">
          <CardSkeleton lines={4} />
          <CardSkeleton lines={2} />
          <CardSkeleton lines={3} />
        </div>
        <div className="space-y-7">
          <CardSkeleton lines={4} />
          <CardSkeleton lines={5} />
        </div>
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  )
}
