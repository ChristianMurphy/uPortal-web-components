import { logError } from './log-error';

/**
 * The effects of a machine, each of which logs an error instead of throwing it: an error would stop
 * the machine, and the element with it. So does what stops a lasting effect. An effect that fails
 * gives undefined, which counts as no.
 */
export function guardEffects<T extends object>(effects: T): T {
  const guard =
    (name: string, effect: (...given: unknown[]) => unknown) =>
    (...given: unknown[]): unknown => {
      try {
        const result = effect(...given);
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The function that stops it
        return typeof result === 'function' ? guard(name, result as () => void) : result;
      } catch (error) {
        logError(`The effect ${name} failed.`, error);
        return undefined;
      }
    };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The same functions
  return Object.fromEntries(
    Object.entries(effects).map(([name, effect]) => [name, guard(name, effect)]),
  ) as T;
}
