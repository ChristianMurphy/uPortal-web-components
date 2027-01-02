import type { types } from 'xstate';

/** The schemas of a union of events, which XState reads the types of a machine from. */
export function eventsOf<TEvent extends { type: string }>(): {
  [TType in TEvent['type']]: ReturnType<
    typeof types<Omit<Extract<TEvent, { type: TType }>, 'type'>>
  >;
} {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Only the types are read
  return {} as never;
}
