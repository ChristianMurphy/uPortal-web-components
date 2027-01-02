import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { createActor } from 'xstate';
import { TooLongError } from '../lib/patience';
import { createFillMachine, type Finish, type Make } from './fill.machine';
import { Held } from './held';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const tooLong: Make<string> = () => {
  throw new TooLongError(true);
};

describe('the fill machine', () => {
  it('has the result when "fill" returns, and makes it once for the same values', () => {
    const actor = createActor(createFillMachine<string>()).start();
    const make = vi.fn<Make<string>>(() => 'one');
    actor.send({ type: 'fill', values: ['a', 1], make });
    expect(actor.getSnapshot().context.result).toBe('one');
    actor.send({ type: 'fill', values: ['a', 1], make });
    expect(make).toHaveBeenCalledTimes(1);
    actor.send({ type: 'fill', values: ['a', 2], make: () => 'two' });
    expect(actor.getSnapshot().context.result).toBe('two');
  });

  it('has no result after an error, and does not try again by itself', () => {
    const actor = createActor(createFillMachine<string>()).start();
    actor.send({ type: 'fill', values: ['a'], make: () => 'one' });
    const make = vi.fn<Make<string>>(() => {
      throw new Error('no template');
    });
    actor.send({ type: 'fill', values: ['b'], make });
    expect(actor.getSnapshot().value).toBe('failed');
    expect(actor.getSnapshot().context.result).toBeUndefined();
    vi.advanceTimersByTime(5000);
    expect(make).toHaveBeenCalledTimes(1);
  });

  it('tries once more when others used the time', () => {
    const actor = createActor(createFillMachine<string>()).start();
    const make = vi.fn<Make<string>>((isAgain) => (isAgain ? 'late' : tooLong(false)));
    actor.send({ type: 'fill', values: ['a'], make });
    expect(actor.getSnapshot().value).toBe('failed');
    vi.advanceTimersByTime(5000);
    expect(make.mock.calls).toEqual([[false], [true]]);
    expect(actor.getSnapshot().context.result).toBe('late');
  });

  it('does not try again for values that are gone', () => {
    const actor = createActor(createFillMachine<string>()).start();
    const make = vi.fn(tooLong);
    actor.send({ type: 'fill', values: ['a'], make });
    actor.send({ type: 'fill', values: ['b'], make: () => 'new' });
    vi.advanceTimersByTime(5000);
    expect(make).toHaveBeenCalledTimes(1);
    expect(actor.getSnapshot().context.result).toBe('new');
  });

  it('stops what goes on with an earlier result', async () => {
    const signals: AbortSignal[] = [];
    const finish = vi.fn<Finish<string>>(async (_, signal) => {
      signals.push(signal);
    });
    const actor = createActor(createFillMachine<string>(finish)).start();
    actor.send({ type: 'fill', values: ['a'], make: () => 'one' });
    actor.send({ type: 'fill', values: ['b'], make: () => 'two' });
    expect(finish.mock.calls.map(([result]) => result)).toEqual(['one', 'two']);
    expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);
    await vi.waitFor(() => {
      expect(actor.getSnapshot().value).toBe('done');
    });
  });

  it('survives a move with values that hold themselves, without making the result again', () => {
    const circle: { self?: object } = {};
    circle.self = circle;
    const machine = createFillMachine<string>();
    const actor = createActor(machine).start();
    const make = vi.fn<Make<string>>(() => 'one');
    actor.send({ type: 'fill', values: [circle], make });
    const snapshot = actor.getPersistedSnapshot();
    actor.stop();
    const other = createActor(machine, { snapshot }).start();
    other.send({ type: 'fill', values: [circle], make });
    expect(make).toHaveBeenCalledTimes(1);
    expect(other.getSnapshot().context.result).toBe('one');
  });
});

it('keeps a value as it is', () => {
  const value = {};
  expect(new Held(value).value).toBe(value);
});
