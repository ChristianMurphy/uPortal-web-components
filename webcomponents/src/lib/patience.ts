/** The milliseconds of work on markup that a page has to spare; real markup takes a few. */
const PATIENCE = 1000;
/** What each piece of work gets when the others used that up. */
const LEAST = 20;
const TICK = 100;

let used = 0;
let isWaiting = false;

/** Gives time back while the page is idle: a tick that comes late, because of work, gives no more. */
function giveBack(): void {
  used = Math.max(0, used - TICK);
  isWaiting = used > 0;
  if (isWaiting) {
    setTimeout(giveBack, TICK);
  }
}

export class TooLongError extends Error {
  override name = 'TooLongError';
  /** Whether others used the time, so that it can work later. */
  readonly canRetry: boolean;

  constructor(canRetry: boolean) {
    super('markup takes too long to read; it may have many tags without an end');
    this.canRetry = canRetry;
  }
}

/** To call often during the work. Throws a {@link TooLongError} when that takes too long. */
export type Work = () => void;

/** Starts a piece of work on markup. All the portlets of a page share the time for it. */
export function startWork(): Work {
  const start = performance.now();
  let last = start;
  return () => {
    const now = performance.now();
    // No more than all of it, so that one long step does not count for minutes
    used = Math.min(PATIENCE, used + now - last);
    last = now;
    if (!isWaiting) {
      isWaiting = true;
      setTimeout(giveBack, TICK);
    }
    const own = now - start;
    if (used >= PATIENCE && own > LEAST) {
      throw new TooLongError(own < PATIENCE / 2);
    }
  };
}

const RETRIES = 3;
const PAUSE = 2000;

/** Calls `retry` later when the work failed only because of others, a few times for each `subject`. */
export class Retries {
  #subject = '';
  #count = 0;

  later(error: unknown, subject: string, retry: () => void): void {
    if (subject !== this.#subject) {
      this.#subject = subject;
      this.#count = 0;
    }
    if (error instanceof TooLongError && error.canRetry && this.#count < RETRIES) {
      this.#count += 1;
      setTimeout(retry, PAUSE * this.#count);
    }
  }
}
