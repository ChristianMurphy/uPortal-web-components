import { html, LitElement } from 'lit';
import { afterEach, expect, it } from 'vite-plus/test';
import { assign, setup } from 'xstate';
import { cleanupFixtures, fixture } from '../test-support/fixture';
import { ActorController } from './actor-controller';
import { sendCurrent } from './send-current';

const machine = setup({
  // oxlint-disable-next-line typescript/no-unnecessary-type-assertion -- XState reads the machine's types from it
  types: {} as { context: { seen: number[] }; events: { type: 'see'; value: number } },
}).createMachine({
  context: { seen: [] },
  on: {
    see: { actions: assign({ seen: ({ context, event }) => [...context.seen, event.value] }) },
  },
});

class TestCurrent extends LitElement {
  static override properties = { value: { type: Number } };
  declare value: number;
  readonly actor = new ActorController(this, machine, { selector: () => undefined });

  protected override willUpdate(): void {
    sendCurrent(this.actor, { type: 'see', value: this.value });
  }

  protected override render() {
    return html`${this.value}`;
  }
}
customElements.define('test-current', TestCurrent);

afterEach(cleanupFixtures);

it('sends what holds when the element is back, and nothing from before', async () => {
  const element = await fixture<TestCurrent>('<test-current value="1"></test-current>');
  const { parentElement: parent } = element;
  element.remove();
  for (const value of [2, 3, 4]) {
    element.value = value;
    // oxlint-disable-next-line no-await-in-loop -- one render after the other
    await element.updateComplete;
  }
  parent!.append(element);
  await element.updateComplete;
  expect(element.actor.snapshot.context.seen).toEqual([1, 4]);
});
