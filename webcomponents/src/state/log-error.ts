/** Tells a developer what went wrong; the element goes on, or shows its last state. */
export function logError(message: string, error: unknown): void {
  console.error(message, error);
}

/** Calls the function, and logs its error, also the one of an async function. */
export function runSafely(message: string, call: () => unknown): void {
  const failed = (error: unknown): void => {
    logError(message, error);
  };
  try {
    const result = call();
    if (result instanceof Promise) {
      result.catch(failed);
    }
  } catch (error) {
    failed(error);
  }
}
