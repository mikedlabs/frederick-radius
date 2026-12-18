import Skeleton from "@/components/ui/Skeleton";

/** The bounded client request only needs placeholders when it has no rows.
 * A route-wide loading boundary would obscure the public list without scripts. */
export default function EventsLoading() {
  return (
    <div data-events-pending aria-hidden="true">
      <Skeleton.Row />
      <Skeleton.Row />
      <Skeleton.Row />
    </div>
  );
}
