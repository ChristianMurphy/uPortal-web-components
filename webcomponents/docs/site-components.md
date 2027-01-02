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
dashboard and anything else. A page with one component loads less with the file of that component. The
combined file is also one
request, which the browser keeps for all pages of the site.

## Together with separate files

A page can load this file and separate ones, as when a portlet brings its own script. The first
file that defines an element is the one that the page uses, and the others leave it as it is. The page
still loads all of them, so remove the separate files where you can. Use the same version for all files on
a page.
