/** The milliseconds of work on markup that a page has to spare; real markup takes a few. */
const PATIENCE = 1000;
/** What each piece of work gets when the others used that up. */
const LEAST = 20;

let used = 0;
let last = 0;

/**
 * Starts a piece of work on markup. The function it gives says whether the work takes too long. All the
 * portlets of a page share the time, and it comes back while the page does something else.
 */
export function startWork(): () => boolean {
  const start = performance.now();
  used = Math.max(0, used - (start - last));
  last = start;
  return () => {
    const now = performance.now();
    used += now - last;
    last = now;
    return used > PATIENCE && now - start > LEAST;
  };
}
