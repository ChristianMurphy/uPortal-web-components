/**
 * Which slide of a dashboard is in view, as an XState machine with a single state. Other folders get
 * another carousel, which starts at the first.
 */
import { setup, types } from 'xstate';
import { Held } from '../../state/held';
import { eventsOf } from '../../state/schemas';
import type { Folder } from './dashboard-api';

type Folders = readonly Folder[] | undefined;

export type SlideEvent = { type: 'folders'; folders: Folders } | { type: 'slide'; index: number };

export const slideMachine = setup({
  schemas: {
    context: types<{ folders: Held<Folders>; index: number }>(),
    events: eventsOf<SlideEvent>(),
  },
}).createMachine({
  id: 'slide',
  context: { folders: new Held<Folders>(undefined), index: 0 },
  on: {
    folders: ({ context, event: { folders } }) =>
      folders === context.folders.value
        ? undefined
        : { context: { folders: new Held(folders), index: 0 } },
    slide: ({ event: { index } }) => ({ context: { index } }),
  },
});
