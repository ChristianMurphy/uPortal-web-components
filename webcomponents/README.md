# uPortal's site web components

Components for portal pages, written with Lit and TypeScript. They
replace the Vue 2 packages of the same names, up to version 1.40, and keep their elements, attributes,
slots, events and CSS variables.

| Package and file                          | Elements                                                | Behavior                                                 |
| ----------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------- |
| `waffle-menu`                             | `waffle-menu`                                           | [docs/waffle-menu.md](docs/waffle-menu.md)               |
| `content-carousel`                        | `content-carousel`                                      | [docs/content-carousel.md](docs/content-carousel.md)     |
| `esco-content-menu`, file `esco.js`       | `esco-content-menu`, `esco-content-grid` and eight more | [docs/esco-content-menu.md](docs/esco-content-menu.md)   |
| `user-profile-menu`                       | `user-profile-menu`                                     | [docs/user-profile-menu.md](docs/user-profile-menu.md)   |
| `eyebrow-user-info`                       | `eyebrow-user-info`                                     | [docs/eyebrow-user-info.md](docs/eyebrow-user-info.md)   |
| `sidebar-nav`                             | `sidebar-nav`                                           | [docs/sidebar-nav.md](docs/sidebar-nav.md)               |
| `content-renderer`, file `content.js`     | `content-portlet-renderer`, `content-widget-renderer`   | [docs/content-renderer.md](docs/content-renderer.md)     |
| `dashboard-carousel`, file `dashboard.js` | `dashboard-carousel`, `dashboard-content-grid`          | [docs/dashboard-carousel.md](docs/dashboard-carousel.md) |
| `site-components`                         | all of the above                                        | [docs/site-components.md](docs/site-components.md)       |

Each file defines its elements when it loads and needs nothing before it: no Vue, no font and no
style sheet. Load it as a module:

```html
<script type="module" src="/path/to/waffle-menu.js"></script>
<waffle-menu url="/uPortal/api/v4-3/dlm/portletRegistry.json?category=Quicklinks"></waffle-menu>
```

The files have no imports or exports, so `<script src="..." defer>`, as pages have it for the Vue 2
bundles, works as well, and loading a file twice does no harm. The Vue script beside it can go.

Each file has all it needs, so a page with several loads the shared libraries several times. For such a
page `site-components.js` has all the elements in one file.

They need Chrome or Edge 120, Firefox 115 or Safari 16.4, or a later version. uPortal 6's own
components, on the same page, need Chrome or Edge 123, Firefox 120 or Safari 17.5.

## Work on them

The stack is that of uPortal's own components (`uPortal-webcomponents` and ADR 0013 in uPortal):
Lit 3, XState 5, Vite+ and Vitest. This directory has its own `package.json` and is not one of the
Lerna packages.

```sh
npm ci
npm run check     # format, lint and types (npm run fix corrects what it can)
npm test          # unit, browser and model-based tests, 90 % coverage of each file
npm run test:engines  # the browser tests in Firefox and WebKit
npm run build     # build/dist
npm run package   # build/packages, the npm packages
npm run legacy    # the Vue 2 bundles, for the contract tests
npm run e2e       # Playwright: Chromium, Firefox, WebKit and a phone
```

`PLAYWRIGHT_CHROMIUM=/path/to/chrome` uses an installed Chromium.

- `src/lib` and `src/state` hold what the components share: requests as the user, the portlet
  registry, texts, the slider, and the state machine of data that is read from the portal.
- `e2e/*.contract.spec.ts` is what a site relies on. It runs on the Vue 2 bundles (project
  `legacy`) and on the new files. A change that needs a change there changes what sites see.
- `e2e/*.spec.ts` covers what only the new files do, with axe in each state.
- A new element goes into `src/components/index.ts` too. `e2e/site-components.spec.ts` compares the elements
  of the combined file with those of the single files.

### State

What a component remembers, waits for or listens to is in an XState machine, and the rest follows from
it:

- A function makes each machine from its effects, as `createDropdownMachine({ listen, focusButton })`.
  The machine decides, and a test runs without a page. An effect that lasts returns the function that
  stops it, and the machine invokes it in the states that need it.
- The element runs the machine with `ActorController`. It sends the properties that matter to the
  machine as events from `willUpdate`, and what it has rendered from `updated`.
- `render` reads the properties and the snapshot. An element has no `state: true` and no private field
  that changes, except what the next list allows.
- What needs the nodes of the next render, such as the focus on a field that only then is there, is an
  event that the machine emits, with a function in `effects`. Lit runs these before `updated`.
- `ResourceController` is for data of the portal, and `WatchController` for one value that the browser
  tells, such as a width.
- What an element sends from `willUpdate` or `updated` goes through `sendCurrent`. An element can still
  render after it has left the page, and its snapshot is an old one then. So a result in the context
  has with it what it was made for, as the options of cleaned markup.

These stay outside the machines:

- Elements, the layout measured from them, the styles to put back and the style sheets of markup. XState looks through the whole context when
  an element moves in the page. An object that a page made can be in it as a `Held` value.
- The parsed form of a property, which changes with the property alone.
- The last request or values of an element that is out of the page, when its machine does not run. The
  result in the machine is for something else then, and must not be shown.
- What all elements of a page share, such as the saves under way and the time for cleaning markup.

Each of these has led to a mistake:

- An event that an element sends after each render has to change nothing when it says the same again,
  or the element renders forever. A guard does that.
- In a machine with parallel parts, `reenter` on a part starts the other parts over as well, and a part
  that takes an event keeps it from the handler of the whole machine.
- A machine stops when an effect throws, and doesn't start again. So each function that makes a
  machine wraps its effects in `guardEffects`, which logs the error.
- An effect runs before the machine has its new state, so a script of the page that it calls still sees
  the state of before.
- A delayed transition (`after`) is lost when the element moves in the page: use a timer in a
  `fromCallback`. An unfinished promise runs again. So the save
  of a favorite starts outside the machine, because it must not be sent twice.

Texts are in English and French, and those of all components but the esco elements also in Spanish.
A component takes the language from `<html lang>`.

## Release

`npm run package` makes one npm package for each file in `build/packages`, with the version in
`package.json`. Each has the file under two names, `dist/<file>.js` and `dist/<file>.min.js`, because pages
written for the Vue 2 packages use either; the two are the same. It has the licenses of the libraries in
the file as well. The packages are published from there, all with one version;
the steps are in [RELEASE.md](../docs/en/developer/RELEASE.md).
