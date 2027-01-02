/**
 * What the user looks for in a grid of portlets, as an XState machine.
 *
 * ```
 * closed   "toggleSearch" opens the search of a narrow grid
 * open     "toggleSearch" closes it, and clears the filters that nobody would see
 * ```
 *
 * In both states it listens to the other elements of the page, and tells them the categories that it
 * has not told yet.
 */
import { createCallbackLogic, setup, types } from 'xstate';
import { eventsOf } from '../../state/schemas';
import { guardEffects } from '../../state/guard-effects';

interface Categories {
  readonly categories: readonly string[];
  /** Whether a filter elsewhere on the page shows them. */
  readonly isShared: boolean;
}

export type GridEvent =
  | { type: 'search'; search: string }
  | { type: 'category'; category: string }
  | { type: 'toggleSearch' }
  | { type: 'width'; width: number }
  /** The grid's categories after it rendered. */
  | ({ type: 'categories' } & Categories)
  /** A filter on the page asks for them. */
  | ({ type: 'asked' } & Categories)
  /** Another element of the page changed the favorites. */
  | { type: 'changedElsewhere' };

export interface GridContext {
  search: string;
  category: string;
  width: number | undefined;
  told: readonly string[];
}

export interface GridEffects {
  /** Tells what happens on the page and to the grid, until the function it returns is called. */
  readonly listen: (send: (event: GridEvent) => void) => () => void;
  readonly tell: (categories: readonly string[]) => void;
  readonly reload: () => void;
}

export function createGridMachine(effects: GridEffects) {
  const { listen, tell, reload } = guardEffects(effects);
  const share = ({ categories, isShared }: Categories) => {
    if (isShared && categories.length > 0) {
      tell(categories);
    }
  };
  return setup({
    schemas: {
      context: types<GridContext>(),
      events: eventsOf<GridEvent>(),
      /** The search has to get the focus once it is there. */
      emitted: eventsOf<{ type: 'searchOpened' }>(),
    },
    actors: { listen: createCallbackLogic<GridEvent>(({ sendBack }) => listen(sendBack)) },
  }).createMachine({
    id: 'grid',
    context: { search: '', category: '', width: undefined, told: [] },
    invoke: { src: 'listen' },
    initial: 'closed',
    on: {
      search: ({ event: { search } }) => ({ context: { search } }),
      category: ({ event: { category } }) => ({ context: { category } }),
      width: ({ event: { width } }) => ({ context: { width } }),
      categories: ({ context, event }, enq) => {
        if (JSON.stringify(event.categories) === JSON.stringify(context.told)) {
          return undefined;
        }
        enq(share, event);
        return { context: { told: event.categories } };
      },
      asked: ({ event }, enq) => {
        enq(share, event);
        return { context: { told: event.categories } };
      },
      changedElsewhere: (_, enq) => {
        enq(reload);
      },
    },
    states: {
      closed: {
        on: {
          toggleSearch: (_, enq) => {
            enq.emit({ type: 'searchOpened' });
            return { target: 'open' };
          },
        },
      },
      open: { on: { toggleSearch: { target: 'closed', context: { search: '', category: '' } } } },
    },
  });
}
