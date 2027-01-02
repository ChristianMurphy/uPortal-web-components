import { describe, expect, it, vi, type Mock } from 'vite-plus/test';
import { createActor, type Actor, type AnyStateMachine } from 'xstate';
import { restoreActor } from 'xstate/persist';
import { createCarouselMachine } from '../components/content-carousel/carousel.machine';
import { resolveOptions } from '../components/content-carousel/slick-options';
import { slideMachine } from '../components/dashboard/slide.machine';
import { createDialogMachine } from '../components/esco/dialog.machine';
import { createGridFilterMachine } from '../components/esco/grid-filter.machine';
import { createGridMachine, type GridEvent } from '../components/esco/grid.machine';
import { topicsMachine } from '../components/sidebar-nav/topics.machine';
import { pictureMachine } from '../components/user-menu/picture.machine';
import { createDropdownMachine, type DropdownEvent } from '../lib/dropdown.machine';
import { createResourceMachine } from './resource.machine';
import { createWatchMachine } from './watch.machine';

/** An effect that lasts: the events it can send, and whether it still goes on. */
function lasting<TEvent>() {
  const stop = vi.fn<() => void>();
  let sender: (event: TEvent) => void = () => undefined;
  const start = vi.fn((send: (event: TEvent) => void) => {
    sender = send;
    return stop;
  });
  return { start, stop, send: (event: TEvent) => sender(event) };
}

/** The same actor after its element moved in the page. */
function moved<T extends AnyStateMachine>(actor: Actor<T>, machine: T): Actor<T> {
  const snapshot = actor.getPersistedSnapshot();
  actor.stop();
  return restoreActor(machine, snapshot as never).start();
}

describe('the resource machine', () => {
  it('asks once for the same request', () => {
    const load = vi.fn(() => new Promise<string>(() => undefined));
    const actor = createActor(createResourceMachine<{ url: string }, string>(load)).start();
    actor.send({ type: 'load', request: { url: '/a' } });
    actor.send({ type: 'load', request: { url: '/a' } });
    expect(load).toHaveBeenCalledTimes(1);
    actor.send({ type: 'load', request: { url: '/b' } });
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe('the watch machine', () => {
  it('keeps the value, and stops watching with the element', () => {
    const { start, stop, send } = lasting<readonly string[]>();
    const actor = createActor(createWatchMachine<readonly string[]>([], start)).start();
    send(['a']);
    const first = actor.getSnapshot();
    expect(first.context.value).toEqual(['a']);
    send(['a']);
    expect(actor.getSnapshot()).toBe(first);
    actor.stop();
    expect(stop).toHaveBeenCalledTimes(1);
  });
});

describe('the dropdown machine', () => {
  function dropdown() {
    const page = lasting<DropdownEvent>();
    const focusButton = vi.fn<() => void>();
    const machine = createDropdownMachine({ listen: page.start, focusButton });
    return { page, focusButton, machine, actor: createActor(machine).start() };
  }

  it('opens and closes only for the user', () => {
    const { page, actor, focusButton } = dropdown();
    page.send({ type: 'leave' });
    page.send({ type: 'escape' });
    expect(focusButton).not.toHaveBeenCalled();
    expect(actor.getSnapshot().value).toBe('closed');
    actor.send({ type: 'toggle' });
    expect(actor.getSnapshot().value).toBe('open');
    actor.send({ type: 'toggle' });
    expect(actor.getSnapshot().value).toBe('closed');
    expect(page.start).toHaveBeenCalledTimes(1);
    actor.stop();
    expect(page.stop).toHaveBeenCalledTimes(1);
  });

  it('gives the focus back after Escape, not when the user goes elsewhere', () => {
    const { page, actor, focusButton } = dropdown();
    actor.send({ type: 'toggle' });
    page.send({ type: 'leave' });
    expect(actor.getSnapshot().value).toBe('closed');
    expect(focusButton).not.toHaveBeenCalled();
    actor.send({ type: 'toggle' });
    page.send({ type: 'escape' });
    expect(actor.getSnapshot().value).toBe('closed');
    expect(focusButton).toHaveBeenCalledTimes(1);
  });

  it('stays open and listens again after the element moved', () => {
    const { page, actor, machine } = dropdown();
    actor.send({ type: 'toggle' });
    const other = moved(actor, machine);
    expect(page.stop).toHaveBeenCalledTimes(1);
    expect(page.start).toHaveBeenCalledTimes(2);
    page.send({ type: 'leave' });
    expect(other.getSnapshot().value).toBe('closed');
  });
});

describe('an effect that fails', () => {
  it('is logged, and the machine goes on', () => {
    const logged = vi.spyOn(console, 'error').mockReturnValue();
    const fail = () => {
      throw new Error('no such node');
    };
    const actor = createActor(
      createDropdownMachine({
        listen: () => () => {
          fail();
        },
        focusButton: fail,
      }),
    ).start();
    actor.send({ type: 'toggle' });
    actor.send({ type: 'escape' });
    actor.send({ type: 'toggle' });
    expect(actor.getSnapshot()).toMatchObject({ status: 'active', value: 'open' });
    expect(logged).toHaveBeenCalledTimes(1);
    actor.stop();
    expect(logged).toHaveBeenCalledTimes(2);
    logged.mockRestore();
  });
});

describe('the picture machine', () => {
  it('tries another source again, not the same one', () => {
    const actor = createActor(pictureMachine).start();
    actor.send({ type: 'source', source: '/a' });
    actor.send({ type: 'broken', picture: 'x.png' });
    actor.send({ type: 'source', source: '/a' });
    expect(actor.getSnapshot().context.broken).toBe('x.png');
    actor.send({ type: 'source', source: '/b' });
    expect(actor.getSnapshot().context.broken).toBeUndefined();
  });
});

describe('the topics machine', () => {
  it('opens and closes each topic by itself, and closes all for another source', () => {
    const actor = createActor(topicsMachine).start();
    actor.send({ type: 'source', source: '/a' });
    actor.send({ type: 'toggle', topic: 0 });
    actor.send({ type: 'toggle', topic: 2 });
    actor.send({ type: 'toggle', topic: 0 });
    actor.send({ type: 'source', source: '/a' });
    expect(actor.getSnapshot().context.open).toEqual([2]);
    actor.send({ type: 'source', source: '/b' });
    expect(actor.getSnapshot().context.open).toEqual([]);
  });
});

describe('the slide machine', () => {
  it('starts at the first slide of other folders', () => {
    const actor = createActor(slideMachine).start();
    const folders = [{ name: 'A', cards: [] }];
    actor.send({ type: 'folders', folders });
    actor.send({ type: 'slide', index: 2 });
    actor.send({ type: 'folders', folders });
    expect(actor.getSnapshot().context.index).toBe(2);
    actor.send({ type: 'folders', folders: [...folders] });
    expect(actor.getSnapshot().context.index).toBe(0);
  });
});

describe('the grid machine', () => {
  function grid() {
    const page = lasting<GridEvent>();
    const tell = vi.fn<(categories: readonly string[]) => void>();
    const reload = vi.fn<() => void>();
    const machine = createGridMachine({ listen: page.start, tell, reload });
    const actor = createActor(machine).start();
    const focusSearch = vi.fn<() => void>();
    actor.on('searchOpened', focusSearch);
    return { page, focusSearch, tell, reload, actor };
  }

  it('clears the filters when the search closes', () => {
    const { actor, focusSearch } = grid();
    actor.send({ type: 'toggleSearch' });
    expect(actor.getSnapshot().value).toBe('open');
    expect(focusSearch).toHaveBeenCalledTimes(1);
    actor.send({ type: 'search', search: 'mail' });
    actor.send({ type: 'category', category: 'Tools' });
    expect(actor.getSnapshot().context).toMatchObject({ search: 'mail', category: 'Tools' });
    actor.send({ type: 'toggleSearch' });
    expect(actor.getSnapshot().value).toBe('closed');
    expect(actor.getSnapshot().context).toMatchObject({ search: '', category: '' });
    expect(focusSearch).toHaveBeenCalledTimes(1);
  });

  it('tells each list of categories once, and again when a filter asks', () => {
    const { actor, tell, page } = grid();
    actor.send({ type: 'categories', categories: [], isShared: true });
    page.send({ type: 'asked', categories: [], isShared: true });
    expect(tell).not.toHaveBeenCalled();
    actor.send({ type: 'categories', categories: ['A'], isShared: true });
    actor.send({ type: 'categories', categories: ['A'], isShared: true });
    expect(tell).toHaveBeenCalledTimes(1);
    page.send({ type: 'asked', categories: ['A'], isShared: true });
    expect(tell).toHaveBeenCalledTimes(2);
    page.send({ type: 'asked', categories: ['A'], isShared: false });
    actor.send({ type: 'categories', categories: ['B'], isShared: false });
    expect(tell).toHaveBeenCalledTimes(2);
  });

  it('reads again when another element changed the favorites', () => {
    const { page, reload } = grid();
    page.send({ type: 'changedElsewhere' });
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('the grid filter machine', () => {
  it('keeps the categories of the grids, and tells them the choice', () => {
    const tell = vi.fn<(category: string) => void>();
    const machine = createGridFilterMachine({
      // A grid that is there answers at once
      listen: (send) => {
        send({ type: 'categories', categories: ['A', 'B'] });
        return () => undefined;
      },
      tell,
    });
    const actor = createActor(machine).start();
    actor.send({ type: 'choose', category: 'B' });
    expect(actor.getSnapshot().context).toEqual({ categories: ['A', 'B'], category: 'B' });
    expect(tell).toHaveBeenCalledWith('B');
  });
});

describe('the dialog machine', () => {
  it('holds the page until the browser has closed the dialog', () => {
    const page = lasting<never>();
    const [open, opened, close] = [0, 1, 2].map(() => vi.fn<() => void>()) as [Mock, Mock, Mock];
    const holdPage = () => page.start(() => undefined);
    const actor = createActor(createDialogMachine({ open, close, holdPage })).start();
    actor.on('opened', opened);
    actor.send({ type: 'hide' });
    expect(close).not.toHaveBeenCalled();
    actor.send({ type: 'show' });
    actor.send({ type: 'show' });
    expect(open).toHaveBeenCalledTimes(1);
    expect(opened).toHaveBeenCalledTimes(1);
    expect(page.start).toHaveBeenCalledTimes(1);
    actor.send({ type: 'hide' });
    expect(close).toHaveBeenCalledTimes(1);
    expect(page.stop).not.toHaveBeenCalled();
    actor.send({ type: 'closed' });
    expect(actor.getSnapshot().value).toBe('closed');
    expect(page.stop).toHaveBeenCalledTimes(1);
  });
});

describe('the carousel machine', () => {
  function carousel() {
    const timers = { speeds: [] as number[], stops: 0 };
    const effects = {
      place: vi.fn<() => void>(),
      go: vi.fn<(move: object) => void>(),
      autoplay: (speed: number) => {
        timers.speeds.push(speed);
        return () => {
          timers.stops++;
        };
      },
      watchSizes: () => () => undefined,
    };
    const machine = createCarouselMachine(resolveOptions({}, 0, 0), effects);
    return { timers, effects, machine, actor: createActor(machine).start() };
  }

  it('tries to place the slides when there are others, until they are there', () => {
    const { actor, effects } = carousel();
    actor.send({ type: 'place', count: 0, wasMoved: false });
    expect(effects.place).not.toHaveBeenCalled();
    actor.send({ type: 'place', count: 3, wasMoved: false });
    expect(effects.place).toHaveBeenCalledTimes(1);
    actor.send({ type: 'tried', count: 0, isDone: false });
    actor.send({ type: 'place', count: 3, wasMoved: false });
    expect(effects.place).toHaveBeenCalledTimes(2);
    actor.send({ type: 'tried', count: 3, isDone: false });
    actor.send({ type: 'place', count: 3, wasMoved: false });
    expect(effects.place).toHaveBeenCalledTimes(2);
    actor.send({ type: 'place', count: 4, wasMoved: false });
    actor.send({ type: 'tried', count: 4, isDone: true });
    actor.send({ type: 'place', count: 5, wasMoved: false });
    expect(effects.place).toHaveBeenCalledTimes(3);
  });

  it('leaves the slides where the user went, until there are other items', () => {
    const { actor, effects } = carousel();
    actor.send({ type: 'place', count: 2, wasMoved: false });
    actor.send({ type: 'tried', count: 2, isDone: false });
    actor.send({ type: 'place', count: 3, wasMoved: true });
    actor.send({ type: 'place', count: 4, wasMoved: false });
    expect(effects.place).toHaveBeenCalledTimes(1);
    actor.send({ type: 'items', items: [] });
    actor.send({ type: 'place', count: 4, wasMoved: true });
    expect(effects.place).toHaveBeenCalledTimes(2);
    actor.send({ type: 'go', index: 1 });
    actor.send({ type: 'place', count: 5, wasMoved: false });
    expect(effects.place).toHaveBeenCalledTimes(2);
  });

  it('goes to a slide also before the slides are placed, and says what the user asked for', () => {
    const { actor, effects } = carousel();
    const announcement = () => actor.getSnapshot().context.announcement;
    actor.send({ type: 'go', index: 1, text: 'Slide 2' });
    expect(effects.go).toHaveBeenCalledTimes(1);
    expect(announcement()).toBe('Slide 2');
    actor.send({ type: 'go', index: 2 });
    expect(effects.go).toHaveBeenCalledTimes(2);
    expect(announcement()).toBe('Slide 2');
    actor.send({ type: 'place', count: 1, wasMoved: false });
    expect(announcement()).toBe('Slide 2');
    actor.send({ type: 'place', count: 0, wasMoved: false });
    expect(announcement()).toBe('');
  });

  it('changes nothing when it is told the same again', () => {
    const { actor } = carousel();
    actor.send({ type: 'at', index: 1 });
    expect(actor.getSnapshot().context.reported).toBe(1);
    const before = actor.getSnapshot();
    actor.send({ type: 'at', index: 1 });
    actor.send({ type: 'options', options: resolveOptions({}, 0, 0) });
    actor.send({ type: 'items', items: undefined });
    actor.send({ type: 'play', speed: 0 });
    actor.send({ type: 'tried', count: 0, isDone: false });
    expect(actor.getSnapshot()).toBe(before);
  });

  it('plays with one timer, which starts over only for another speed', () => {
    const { actor, timers, machine } = carousel();
    actor.send({ type: 'play', speed: 0 });
    expect(timers.speeds).toEqual([]);
    actor.send({ type: 'play', speed: 3000 });
    actor.send({ type: 'play', speed: 3000 });
    expect(timers).toEqual({ speeds: [3000], stops: 0 });
    actor.send({ type: 'play', speed: 2000 });
    expect(timers).toEqual({ speeds: [3000, 2000], stops: 1 });
    actor.send({ type: 'togglePause' });
    actor.send({ type: 'play', speed: 2000 });
    expect(timers).toEqual({ speeds: [3000, 2000], stops: 2 });
    const other = moved(actor, machine);
    other.send({ type: 'play', speed: 2000 });
    expect(other.getSnapshot().matches({ motion: 'paused' })).toBe(true);
    other.send({ type: 'togglePause' });
    other.send({ type: 'play', speed: 2000 });
    other.send({ type: 'play', speed: 0 });
    expect(timers).toEqual({ speeds: [3000, 2000, 2000], stops: 3 });
  });
});
