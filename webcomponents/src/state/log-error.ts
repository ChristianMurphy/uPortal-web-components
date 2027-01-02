/** Tells a developer what went wrong; the element goes on, or shows its last state. */
export function logError(message: string, error: unknown): void {
  console.error(message, error);
}
