/**
 * Which slide of a dashboard is in view, as an XState machine with a single state. Other folders get
 * another carousel, which starts at the first.
 */
import { assign, setup } from 'xstate';
import { Held } from '../../state/held';
import type { Folder } from './dashboard-api';

type Folders = readonly Folder[] | undefined;

export type SlideEvent = { type: 'folders'; folders: Folders } | { type: 'slide'; index: number };

export const slideMachine = setup({
  // oxlint-disable-next-line typescript/no-unnecessary-type-assertion, typescript/no-unsafe-type-assertion -- XState reads the machine's types from it
  types: {} as { context: { folders: Held<Folders>; index: number }; events: SlideEvent },
}).createMachine({
  id: 'slide',
  context: { folders: new Held(undefined), index: 0 },
  on: {
    folders: {
      guard: ({ context, event }) => event.folders !== context.folders.value,
      actions: assign({ folders: ({ event }) => new Held(event.folders), index: 0 }),
    },
    slide: { actions: assign({ index: ({ event }) => event.index }) },
  },
});
