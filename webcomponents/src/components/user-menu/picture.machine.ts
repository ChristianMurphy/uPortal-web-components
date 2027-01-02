/**
 * Which picture of a user could not be loaded, as an XState machine with a single state. Another
 * picture, or the same one of another `source`, is tried again.
 */
import { assign, setup } from 'xstate';

export type PictureEvent =
  | { type: 'broken'; picture: string }
  /** Where the picture comes from, when that is an address of its own. */
  | { type: 'source'; source: string };

export const pictureMachine = setup({
  // oxlint-disable-next-line typescript/no-unnecessary-type-assertion, typescript/no-unsafe-type-assertion -- XState reads the machine's types from it
  types: {} as {
    context: { source: string | undefined; broken: string | undefined };
    events: PictureEvent;
  },
}).createMachine({
  id: 'picture',
  context: { source: undefined, broken: undefined },
  on: {
    broken: { actions: assign({ broken: ({ event }) => event.picture }) },
    source: {
      guard: ({ context, event }) => event.source !== context.source,
      actions: assign({ source: ({ event }) => event.source, broken: undefined }),
    },
  },
});
