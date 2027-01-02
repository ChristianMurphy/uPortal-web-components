/**
 * Which picture of a user could not be loaded, as an XState machine with a single state. Another
 * picture, or the same one of another `source`, is tried again.
 */
import { setup, types } from 'xstate/fsm';
import { eventsOf } from '../../state/schemas';

export type PictureEvent =
  | { type: 'broken'; picture: string }
  /** Where the picture comes from, when that is an address of its own. */
  | { type: 'source'; source: string };

interface PictureContext {
  source: string | undefined;
  broken: string | undefined;
}

export const pictureMachine = setup({
  schemas: { context: types<PictureContext>(), events: eventsOf<PictureEvent>() },
}).createFSM({
  id: 'picture',
  context: { source: undefined, broken: undefined },
  initial: 'known',
  states: {
    known: {
      on: {
        broken: ({ event }) => ({ context: { broken: event.picture } }),
        source: ({ context, event: { source } }) =>
          source === context.source ? undefined : { context: { source, broken: undefined } },
      },
    },
  },
});
