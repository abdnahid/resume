import PageContainer from "@/components/PageContainer";
import { SkeletonBlock, SkeletonLine } from "@/components/Skeleton";

/** Same container and the same bands as the report: header, filters, tiles, cards, table. */
export default function Loading() {
  return (
    <PageContainer>
      <div className="py-2">
        <SkeletonLine className="h-4 w-56" />
        <SkeletonLine className="mt-3 h-9 w-72" />
        <SkeletonLine className="mt-2 h-4 w-80" />
      </div>
      <SkeletonBlock className="h-20 rounded-2xl" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <SkeletonBlock key={i} className="h-24 rounded-2xl" />
        ))}
      </div>
      <SkeletonBlock className="h-40 rounded-2xl" />
      <SkeletonBlock className="h-96 rounded-2xl" />
    </PageContainer>
  );
}
