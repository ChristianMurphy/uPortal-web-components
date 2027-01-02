/**
 * The states of a favorite button, as an XState machine.
 *
 * ```
 * idle      "toggle" waits for a save that the element started
 * saving    the portal has not answered (busy); more clicks do nothing
 * failed    the portal refused; the button is as it was, and "toggle" tries again
 * ```
 *
 * The machine only waits for the save. The save goes on without it, so that a card that leaves the
 * page meanwhile, as when the user searches, neither loses the change nor sends it twice.
 */
import { createAsyncLogic, setup, types } from 'xstate';
import { eventsOf } from '../../state/schemas';

export type FavoriteEvent = { type: 'toggle'; saving: Promise<void> };

export const favoriteMachine = setup({
  schemas: {
    context: types<{ saving: Promise<void> }>(),
    events: eventsOf<FavoriteEvent>(),
  },
  actors: { save: createAsyncLogic<void, Promise<void>>({ run: ({ input }) => input }) },
}).createMachine({
  id: 'favorite',
  context: { saving: Promise.resolve() },
  initial: 'idle',
  states: {
    idle: {
      on: { toggle: ({ event: { saving } }) => ({ target: 'saving', context: { saving } }) },
    },
    saving: {
      invoke: {
        id: 'save',
        src: 'save',
        input: ({ context }) => context.saving,
        onDone: { target: 'idle' },
        onError: { target: 'failed' },
      },
    },
    failed: {
      on: { toggle: ({ event: { saving } }) => ({ target: 'saving', context: { saving } }) },
    },
  },
});
