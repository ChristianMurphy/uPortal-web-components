# site-components

All the site components in one file, for a site whose pages use several of them. The elements are those of
the separate files, with the same attributes, slots and events:

- [waffle-menu](waffle-menu.md)
- [content-carousel](content-carousel.md)
- [esco-content-menu](esco-content-menu.md), with `esco-content-grid` and the other esco elements
- [user-profile-menu](user-profile-menu.md)
- [eyebrow-user-info](eyebrow-user-info.md)
- [sidebar-nav](sidebar-nav.md)
- [content-renderer](content-renderer.md), with both renderers
- [dashboard-carousel](dashboard-carousel.md), with `dashboard-content-grid`

```html
<script src="/path/to/site-components.js" defer></script>
<waffle-menu></waffle-menu>
<content-carousel
  type="portlet"
  source="/uPortal/api/v4-3/dlm/portletRegistry.json"
></content-carousel>
```

It can be a module or a plain script, like the separate files.

## Which file to load

Each separate file has its own copy of the libraries that the components share. This file has one copy.

| What a page loads                       | gzip   | Brotli |
| --------------------------------------- | ------ | ------ |
| `site-components.js`                    | 95 kB  | 80 kB  |
| `dashboard.js`                          | 73 kB  | 63 kB  |
| `waffle-menu.js`, `content-carousel.js` | 60 kB  | 53 kB  |
| these two and `esco.js`                 | 105 kB | 93 kB  |
| `dashboard.js`, `waffle-menu.js`        | 99 kB  | 86 kB  |
| all eight separate files                | 306 kB | 269 kB |

The combined file is the smaller choice for a page with four or more of the packages, and for one with a
dashboard and anything else. With two or three, add up their files: `esco.js` and `content.js` are larger,
and `waffle-menu.js` and `content-carousel.js` are smaller. A page with one component loads less with the
file of that component. The browser keeps the combined file for all pages of the site.

## Together with separate files

A page can load this file and separate ones of the same version, as when a portlet brings its own script.
The first file that defines an element is the one that the page uses, and the others leave it as it is. The
page still loads all of them, so remove the separate files where you can.

Do not load it with the files of version 1. Those throw an error for an element that is already there. When
they come first, `dashboard-carousel` gets the old carousel, and its buttons do nothing.
