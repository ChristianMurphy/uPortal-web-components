import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { userEvent } from 'vite-plus/test/browser';
import { axeViolations } from '../../test-support/axe';
import { FetchStub, text } from '../../test-support/fetch-stub';
import { cleanupFixtures, fixture } from '../../test-support/fixture';
import type { EyebrowUserInfo } from './eyebrow-user-info';
import './eyebrow-user-info';
import type { UserProfileMenu } from './user-profile-menu';
import './user-profile-menu';

const USER_INFO = '/uPortal/api/v5-1/userinfo';
const PICTURE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>')}`;
const token = (claims: object) => {
  const bytes = new TextEncoder().encode(JSON.stringify(claims));
  return `h.${btoa(String.fromCharCode(...bytes))}.s`;
};
const answer = (claims: object) => new FetchStub().on('GET', USER_INFO, text(token(claims)));
const button = (element: Element) => element.shadowRoot!.querySelector('button')!;
const inside = (element: Element, selector: string) =>
  element.shadowRoot!.querySelector<HTMLElement>(selector);

afterEach(async () => {
  cleanupFixtures();
  // Elements share a request for the token that is under way
  await new Promise((resolve) => {
    setTimeout(resolve);
  });
});

describe('user-profile-menu', () => {
  const mount = (attributes = '', content = '<a href="/account">Account</a>') =>
    fixture<UserProfileMenu>(
      `<user-profile-menu style="background: #001c4d" ${attributes}>${content}</user-profile-menu>`,
    );

  it.each([
    [{ name: 'Zoë Lee', given_name: 'Zoë', family_name: 'Lee' }, 'Zoë Lee', 'ZL'],
    [{ name: 'Sam', given_name: ' 𝒮am' }, 'Sam', '𝒮'],
    [{ name: 'Guest' }, 'Guest', ''],
    [{ sub: 'guest' }, 'User menu', ''],
  ])('names the user of the token %j', async (claims, name, initials) => {
    answer(claims);
    const element = await mount();
    await vi.waitFor(() => {
      expect(button(element).innerText).toContain(name);
      expect(inside(element, '.fallback')!.textContent.trim()).toBe(initials);
    });
    expect(inside(element, '.fallback svg') === null).toBe(initials !== '');
  });

  it('opens its menu without a user, as when nobody is signed in', async () => {
    new FetchStub().on('GET', USER_INFO, text('', 401));
    const element = await mount();
    expect(button(element).textContent).toContain('User menu');
    button(element).click();
    await element.updateComplete;
    expect(element.querySelector('a')!.getClientRects()).toHaveLength(1);
    expect(await axeViolations(element)).toEqual([]);
  });

  it.each(['image', 'picture'])(
    'shows the %s of the token, or initials when it is broken',
    async (claim) => {
      answer({ name: 'Sam', given_name: 'Sam', [claim]: PICTURE });
      const element = await mount();
      await vi.waitFor(() => {
        expect(inside(element, 'img')?.getAttribute('src')).toBe(PICTURE);
      });
      inside(element, 'img')!.dispatchEvent(new Event('error'));
      await element.updateComplete;
      expect(inside(element, '.fallback')!.textContent).toBe('S');
      // Another user has another picture
      new FetchStub().on('GET', '/other', text(token({ name: 'Kim', picture: PICTURE })));
      element.oidcUrl = '/other';
      await vi.waitFor(() => {
        expect(inside(element, 'img')).not.toBeNull();
        expect(button(element).textContent).toContain('Kim');
      });
    },
  );

  it('has bars for the slots that the page fills, also later', async () => {
    answer({ name: 'Sam' });
    const element = await mount();
    button(element).click();
    await element.updateComplete;
    expect(inside(element, '.profile-dropdown-header')).toBeNull();
    element.insertAdjacentHTML('beforeend', '<p slot="header">Sam</p><p slot="footer">Out</p>');
    await vi.waitFor(() => {
      expect(inside(element, '.profile-dropdown-header')).not.toBeNull();
      expect(inside(element, '.profile-dropdown-footer')).not.toBeNull();
    });
  });
});

describe('eyebrow-user-info', () => {
  const mount = (attributes: string) =>
    fixture<EyebrowUserInfo>(
      `<eyebrow-user-info style="background: #2a5c1c" ${attributes}></eyebrow-user-info>`,
    );

  it('has a name without a user, and a person in place of a picture', async () => {
    const element = await mount('');
    expect(button(element).ariaLabel).toBe('User menu');
    expect(inside(element, '.avatar svg')).not.toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('shows a person for a broken picture, and tries another one', async () => {
    const element = await mount(`display-name="Sam" picture="${PICTURE}"`);
    inside(element, 'img')!.dispatchEvent(new Event('error'));
    await element.updateComplete;
    expect(inside(element, 'img')).toBeNull();
    element.picture = `${PICTURE}#2`;
    await element.updateComplete;
    expect(inside(element, 'img')).not.toBeNull();
  });

  it('leaves out links that are none', async () => {
    const script = 'javascript:alert(1)';
    const element = await mount(`display-name="Sam" more-link="${script}" logout-link="${script}"`);
    button(element).click();
    await element.updateComplete;
    expect(inside(element, '#menu')).not.toBeNull();
    expect(inside(element, 'a')).toBeNull();
  });

  it('closes on Escape and gives the focus back', async () => {
    const element = await mount('display-name="Sam" logout-link="/out" more-link="/me"');
    button(element).focus();
    await userEvent.keyboard('{Enter}{Tab}{Tab}');
    expect(element.shadowRoot!.activeElement!.textContent).toContain('Sign out');
    expect(await axeViolations(element)).toEqual([]);
    await userEvent.keyboard('{Escape}');
    expect(inside(element, '#menu')).toBeNull();
    expect(element.shadowRoot!.activeElement).toBe(button(element));
  });

  it('stays open when what is around it gets the focus, and closes for the rest', async () => {
    const host = document.createElement('div');
    host.tabIndex = -1;
    document.body.append(host);
    const element = document.createElement('eyebrow-user-info');
    host.attachShadow({ mode: 'open' }).append(element);
    await element.updateComplete;
    const leaveTo = async (relatedTarget: EventTarget | null) => {
      element.dispatchEvent(new FocusEvent('focusout', { relatedTarget }));
      await element.updateComplete;
      return inside(element, '#menu') !== null;
    };
    button(element).click();
    await element.updateComplete;
    expect([await leaveTo(host), await leaveTo(null), await leaveTo(element)]).toEqual([
      true,
      true,
      true,
    ]);
    const other = document.createElement('a');
    host.after(other);
    expect(await leaveTo(other)).toBe(false);
    host.remove();
    other.remove();
  });

  it.each(['left', 'right'])('stays in the window at its %s edge', async (side) => {
    const element = await mount('display-name="Sam"');
    element.style.cssText = `position: fixed; top: 0; ${side}: -20px; width: 60px`;
    button(element).click();
    await element.updateComplete;
    const menu = () => inside(element, '#menu')!.getBoundingClientRect();
    expect(Math.round(side === 'left' ? menu().left : innerWidth - menu().right)).toBe(8);
    element.style[side === 'left' ? 'left' : 'right'] = '-200px';
    window.dispatchEvent(new Event('resize'));
    expect(Math.round(side === 'left' ? menu().left : innerWidth - menu().right)).toBe(8);
  });
});
