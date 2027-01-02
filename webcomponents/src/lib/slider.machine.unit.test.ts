import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { createActor } from 'xstate';
import { createDragMachine } from './drag.machine';
import { createSliderMachine, currentIndex, type SliderEffects } from './slider.machine';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const LAID_OUT = { type: 'measured', isResized: false, isOther: false, loops: false } as const;

/** A slider with five slides, without a page. */
function slider() {
  const row = { isMeasured: true, isAt: true, tellsEnd: true };
  const stopped = { listen: vi.fn<() => void>(), watchSizes: vi.fn<() => void>() };
  const effects = {
    listen: vi.fn<SliderEffects['listen']>(() => stopped.listen),
    watchSizes: vi.fn<SliderEffects['watchSizes']>(() => stopped.watchSizes),
    measure: vi.fn<SliderEffects['measure']>(),
    arrange: vi.fn<SliderEffects['arrange']>(),
    scroll: vi.fn<SliderEffects['scroll']>(),
    settle: vi.fn<SliderEffects['settle']>(),
    letGo: vi.fn<SliderEffects['letGo']>(),
    take: vi.fn<SliderEffects['take']>(),
    isMeasured: () => row.isMeasured,
    isAt: () => row.isAt,
    tellsEnd: () => row.tellsEnd,
  };
  const actor = createActor(createSliderMachine(effects)).start();
  actor.send({ type: 'attached' });
  actor.send({ type: 'at', place: { index: 0, last: 4 } });
  const scroll = (target: number, distance = 100, isInstant = false) => {
    actor.send({ type: 'scroll', target, distance, isInstant });
  };
  const index = () => currentIndex(actor.getSnapshot().context);
  return { actor, effects, row, stopped, scroll, index };
}

describe('the slider machine', () => {
  it('listens while it has a list, and watches the sizes anew after each render', () => {
    const { actor, effects, stopped } = slider();
    actor.send({ type: 'rendered' });
    expect(effects.listen).toHaveBeenCalledTimes(1);
    expect(effects.watchSizes).toHaveBeenCalledTimes(2);
    expect(stopped.watchSizes).toHaveBeenCalledTimes(1);
    actor.send({ type: 'wait' });
    actor.send({ type: 'wait' });
    expect(stopped.listen).not.toHaveBeenCalled();
    actor.send({ type: 'gone' });
    expect(stopped.listen).toHaveBeenCalledTimes(1);
    expect(stopped.watchSizes).toHaveBeenCalledTimes(2);
  });

  it('counts from where a scroll under way will end, and no further than the last slide', () => {
    const { actor, scroll, index } = slider();
    scroll(3);
    actor.send({ type: 'at', place: { index: 1, last: 4 } });
    expect(index()).toBe(3);
    actor.send({ type: 'at', place: { index: 1, last: 2 } });
    expect(index()).toBe(2);
    actor.send({ type: 'still', isFromBrowser: true });
    expect(index()).toBe(1);
  });

  it('settles when the browser says so, unless another scroll has replaced that one', () => {
    const { actor, effects, row, scroll } = slider();
    scroll(3);
    row.isAt = false;
    actor.send({ type: 'still', isFromBrowser: true });
    expect(effects.settle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(149);
    actor.send({ type: 'scrolled' });
    vi.advanceTimersByTime(1000);
    expect(effects.settle).not.toHaveBeenCalled();
    row.isAt = true;
    actor.send({ type: 'still', isFromBrowser: true });
    expect(effects.settle).toHaveBeenCalledExactlyOnceWith({ target: 3, wasCutShort: false });
  });

  it('settles by itself after a moment without scrolling, when the browser says nothing', () => {
    const { actor, effects, row, scroll } = slider();
    row.tellsEnd = false;
    scroll(3);
    actor.send({ type: 'scrolled' });
    vi.advanceTimersByTime(100);
    actor.send({ type: 'scrolled' });
    vi.advanceTimersByTime(149);
    expect(effects.settle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(effects.settle).toHaveBeenCalledTimes(1);
  });

  it('settles at once after an instant scroll, and waits after a return before the row moved', () => {
    const { effects, scroll } = slider();
    scroll(3, 100, true);
    expect(effects.settle).toHaveBeenCalledTimes(1);
    scroll(2, 0);
    expect(effects.settle).toHaveBeenCalledTimes(2);
    scroll(3);
    scroll(2, 0);
    expect(effects.scroll).toHaveBeenLastCalledWith({
      distance: 0,
      isInstant: false,
      isUnderWay: true,
    });
    expect(effects.settle).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(150);
    expect(effects.settle).toHaveBeenCalledTimes(3);
  });

  it('leaves the row to a user who cuts a scroll short, then settles', () => {
    const { actor, effects, scroll, index } = slider();
    scroll(3);
    actor.send({ type: 'interrupted', isTouch: false, isFocus: false });
    expect(effects.letGo).toHaveBeenCalledTimes(1);
    expect(index()).toBe(0);
    expect(actor.getSnapshot().context).toMatchObject({ wasMoved: true, isCutShort: true });
    actor.send({ type: 'scrolled' });
    vi.advanceTimersByTime(150);
    expect(effects.settle).toHaveBeenCalledExactlyOnceWith({
      target: undefined,
      wasCutShort: true,
    });
    expect(actor.getSnapshot().context.isCutShort).toBe(false);
  });

  it('settles after the focus moved the row, not after a wheel that the browser follows', () => {
    const { actor, effects } = slider();
    actor.send({ type: 'interrupted', isTouch: false, isFocus: false });
    vi.advanceTimersByTime(1000);
    expect(effects.settle).not.toHaveBeenCalled();
    actor.send({ type: 'interrupted', isTouch: false, isFocus: true });
    vi.advanceTimersByTime(1000);
    expect(effects.settle).toHaveBeenCalledTimes(1);
  });

  it('does not settle under a finger', () => {
    const { actor, effects, scroll } = slider();
    scroll(3);
    actor.send({ type: 'interrupted', isTouch: true, isFocus: false });
    vi.advanceTimersByTime(1000);
    actor.send({ type: 'still', isFromBrowser: true });
    expect(effects.settle).not.toHaveBeenCalled();
    actor.send({ type: 'released' });
    vi.advanceTimersByTime(150);
    expect(effects.settle).toHaveBeenCalledExactlyOnceWith({
      target: undefined,
      wasCutShort: true,
    });
  });

  it('does not settle under the mouse, also when the size changes', () => {
    const { actor, effects, scroll } = slider();
    scroll(3);
    actor.send({ type: 'dragged' });
    expect(effects.take).toHaveBeenCalledTimes(1);
    actor.send({ type: 'interrupted', isTouch: false, isFocus: true });
    actor.send({ type: 'released' });
    vi.advanceTimersByTime(1000);
    actor.send({ ...LAID_OUT, isResized: true });
    expect(effects.arrange).toHaveBeenLastCalledWith(false, undefined);
    expect(effects.settle).not.toHaveBeenCalled();
    actor.send({ type: 'dropped' });
    scroll(1, 0);
    vi.advanceTimersByTime(150);
    expect(effects.settle).toHaveBeenCalledTimes(1);
  });

  it('does not settle with places that are out of date', () => {
    const { effects, row, scroll } = slider();
    row.isMeasured = false;
    scroll(3, 100, true);
    expect(effects.settle).not.toHaveBeenCalled();
  });

  it('goes to its slide at once when the size changes, and lets a scroll go on otherwise', () => {
    const { actor, effects, scroll } = slider();
    actor.send(LAID_OUT);
    expect(effects.arrange).toHaveBeenLastCalledWith(true, undefined);
    actor.send({ ...LAID_OUT, isOther: true, loops: true });
    expect(effects.arrange).toHaveBeenLastCalledWith(true, 0);
    expect(actor.getSnapshot().context.loops).toBe(true);
    scroll(3);
    actor.send({ ...LAID_OUT, isOther: true });
    expect(effects.arrange).toHaveBeenLastCalledWith(false, undefined);
    vi.advanceTimersByTime(150);
    expect(effects.settle).toHaveBeenCalledTimes(1);
    scroll(3);
    actor.send({ ...LAID_OUT, isResized: true });
    expect(effects.arrange).toHaveBeenLastCalledWith(true, 3);
  });

  it('has no place without slides', () => {
    const { actor, scroll } = slider();
    scroll(3);
    actor.send({ type: 'at', place: undefined });
    expect(actor.getSnapshot().context).toMatchObject({ index: 0, last: 0, target: undefined });
  });

  it('looks again until a row that is scaled to nothing appears', () => {
    const { actor, effects } = slider();
    actor.send({ type: 'unseen' });
    vi.advanceTimersByTime(200);
    actor.send({ type: 'unseen' });
    vi.advanceTimersByTime(200);
    expect(effects.measure).toHaveBeenCalledTimes(2);
    actor.send({ type: 'unseen' });
    actor.send(LAID_OUT);
    vi.advanceTimersByTime(1000);
    expect(effects.measure).toHaveBeenCalledTimes(2);
  });

  it('forgets a scroll when the element goes, and keeps where it was', () => {
    const { actor, effects, scroll } = slider();
    actor.send({ type: 'at', place: { index: 2, last: 4 } });
    scroll(3);
    actor.send({ type: 'interrupted', isTouch: true, isFocus: false });
    actor.send({ type: 'unseen' });
    actor.send({ type: 'gone' });
    vi.advanceTimersByTime(1000);
    expect(effects.settle).not.toHaveBeenCalled();
    expect(effects.measure).not.toHaveBeenCalled();
    expect(actor.getSnapshot().value).toEqual({
      page: 'away',
      hold: 'free',
      wait: 'idle',
      look: 'seen',
    });
    expect(actor.getSnapshot().context).toMatchObject({
      index: 2,
      target: undefined,
      isCutShort: false,
      wasMoved: true,
    });
  });

  it('starts the moment over when it has to wait again', () => {
    const { actor, effects } = slider();
    actor.send({ type: 'wait' });
    vi.advanceTimersByTime(100);
    actor.send({ type: 'wait' });
    vi.advanceTimersByTime(100);
    expect(effects.settle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(50);
    expect(effects.settle).toHaveBeenCalledTimes(1);
  });

  it('remembers that a scroll was cut short when the user goes on', () => {
    const { actor, scroll } = slider();
    scroll(3);
    actor.send({ type: 'interrupted', isTouch: false, isFocus: false });
    actor.send({ type: 'interrupted', isTouch: false, isFocus: false });
    expect(actor.getSnapshot().context.isCutShort).toBe(true);
  });

  it('keeps a scroll that was asked for under the mouse when the size changes', () => {
    const { actor, scroll, index } = slider();
    actor.send({ type: 'dragged' });
    scroll(3);
    actor.send({ ...LAID_OUT, isResized: true });
    expect(index()).toBe(3);
  });

  it('leaves the row to the mouse when a finger comes as well', () => {
    const { actor, effects } = slider();
    actor.send({ type: 'dragged' });
    actor.send({ type: 'interrupted', isTouch: true, isFocus: false });
    expect(actor.getSnapshot().value).toMatchObject({ hold: 'dragging' });
    expect(effects.letGo).toHaveBeenCalledTimes(1);
  });
});

describe('the drag machine', () => {
  function drag() {
    const stopped = {
      followMouse: vi.fn<() => void>(),
      grab: vi.fn<() => void>(),
      swallowClick: vi.fn<() => void>(),
    };
    const effects = {
      followMouse: vi.fn(() => stopped.followMouse),
      grab: vi.fn<(id: number) => () => void>(() => stopped.grab),
      swallowClick: vi.fn(() => stopped.swallowClick),
      start: vi.fn<() => void>(),
      move: vi.fn<(by: number) => void>(),
      end: vi.fn<(moved: number) => void>(),
    };
    const actor = createActor(createDragMachine(effects)).start();
    return { actor, effects, stopped };
  }

  it('is a click until the mouse has moved more than 5 pixels', () => {
    const { actor, effects, stopped } = drag();
    actor.send({ type: 'press', id: 1, x: 100 });
    actor.send({ type: 'move', id: 1, x: 105 });
    expect(effects.start).not.toHaveBeenCalled();
    actor.send({ type: 'end', id: 1, x: 105 });
    expect(actor.getSnapshot().value).toBe('idle');
    expect(effects.end).not.toHaveBeenCalled();
    expect(effects.swallowClick).not.toHaveBeenCalled();
    expect(stopped.followMouse).toHaveBeenCalledTimes(1);
  });

  it('follows the pointer that was pressed, and keeps the click that ends it', () => {
    const { actor, effects, stopped } = drag();
    actor.send({ type: 'press', id: 1, x: 100 });
    actor.send({ type: 'move', id: 2, x: 300 });
    actor.send({ type: 'end', id: 2, x: 300 });
    actor.send({ type: 'move', id: 1, x: 110 });
    actor.send({ type: 'move', id: 2, x: 300 });
    actor.send({ type: 'move', id: 1, x: 90 });
    actor.send({ type: 'end', id: 2, x: 300 });
    expect(effects.start).toHaveBeenCalledTimes(1);
    expect(effects.grab).toHaveBeenCalledExactlyOnceWith(1);
    expect(effects.move.mock.calls).toEqual([[10], [-20]]);
    expect(effects.end).not.toHaveBeenCalled();
    actor.send({ type: 'end', id: 1, x: 60 });
    expect(effects.end).toHaveBeenCalledExactlyOnceWith(-40);
    expect(stopped.grab).toHaveBeenCalledTimes(1);
    expect(stopped.followMouse).toHaveBeenCalledTimes(1);
    expect(actor.getSnapshot().value).toBe('released');
    actor.send({ type: 'over' });
    expect(stopped.swallowClick).toHaveBeenCalledTimes(1);
    expect(actor.getSnapshot().value).toBe('idle');
  });
});
