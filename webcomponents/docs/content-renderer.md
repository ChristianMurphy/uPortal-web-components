# The content renderers

One file, `content.js`, defines two elements that show content from elsewhere:

- `content-portlet-renderer` shows the markup of a portlet.
- `content-widget-renderer` fills a [Handlebars](https://handlebarsjs.com/) template with data.

[dashboard-carousel](dashboard-carousel.md) shows its portlets with them.

```html
<content-portlet-renderer
  portlet-html-url="/uPortal/api/v4-3/portlet/campus-news.html"
></content-portlet-renderer>
<content-widget-renderer
  template="<h2>{{config.title}}</h2><p>{{content.text}}</p>"
  config='{"title": "Today", "launchText": "Open", "links": [{"title": "Map", "href": "/map"}]}'
  url="/today.json"
></content-widget-renderer>
```

## Attributes

| Attribute          | Default | Meaning                                                                         |
| ------------------ | ------- | ------------------------------------------------------------------------------- |
| `portlet-html-url` | none    | Portlet renderer: the address of the markup                                     |
| `template`         | none    | Widget renderer: the Handlebars template                                        |
| `config`           | `{}`    | Widget renderer: the settings as JSON, or as an object in the property `config` |
| `type`             | none    | Widget renderer: a word for the template, `{{$root.tabContext}}`                |
| `url`              | none    | Widget renderer: the address of JSON for the template, `content`                |
| `content-origins`  | none    | Other origins that may give the content                                         |
| `token-origins`    | none    | Other origins that may have the user's ID token                                 |
| `raw-markup`       | `false` | Shows the markup as it is, without cleaning it                                  |
| `debug`            | `false` | Sends no ID token                                                               |

Each attribute is also a property in camel case. A boolean attribute is false only when it is absent
or `"false"`. They have no slots and dispatch no events.

CSS variables of a widget: `--widget-fg-color`, `--widget-title-fg-link-color` and
`--widget-title-fg-link-hover-color`.

## Requests

`GET /uPortal/api/v5-1/userinfo`, and then `GET` of the address with `Authorization: Bearer <token>` and the
cookie of the page's own origin.

The content comes from the page's own origin, and from the origins in `content-origins`. An address on any
other is not asked, and what it redirects to on another is not shown. The token goes to the page's own origin,
and to the origins in `token-origins`; a request to any other origin goes without it. Both attributes list
`https` origins separated by spaces, each written as `https://api.example.edu` or
`https://api.example.edu:8443`: without a path, a final slash or a wildcard. Any other entry has no effect, and
the console says so.

## What stays of the markup

Text, headings, lists, tables, links, images and forms stay, with classes, ids, roles, `aria-` and `data-`
attributes. The rest goes:

- Scripts and event handlers such as `onclick`, style sheets, frames, drawings (`svg`), audio and video.
- The tags of other elements, such as custom elements. What is in them stays.
- Addresses that are not `http`, `https` or relative. Links can be `mailto` and `tel` too, and an image can be
  in its address (`data:image/`).
- In a `style` attribute, everything but text, colors, sizes, margins, padding and borders. So nothing is placed
  over the page.
- The `<form>` tag when the content comes from another origin. Its fields stay.

`raw-markup` turns this off for a page that trusts the source. With it, `<script>` still does not run, but
event handlers do. The styles of the page do not reach the content, and its style sheets do not reach the page.

## Templates

A template has the syntax of Handlebars 4.7, with its helpers `if`, `unless`, `each`, `with`, `lookup` and
`log`. It is read and not compiled, so the page's content security policy need not allow `unsafe-eval`. There
are no partials, decorators or helpers of the site.

The template gets `config`, `content` (the JSON of `url`, or an empty object) and `$root.tabContext` (the
`type`). It sees only what the data itself has. `{{{markup}}}` is cleaned as the rest is.

A template can have 100,000 characters, make 1,000,000, repeat 10,000 times and have 50 blocks in one another.

Below it are the links in `config.links`, each with `title`, `href` and `target`, and the text of
`config.launchText`.

## States

| State                                                 | What it shows                            |
| ----------------------------------------------------- | ---------------------------------------- |
| No answer yet                                         | "Loading…"                               |
| A failure, or an address that is not allowed          | A message with a button to try again     |
| A template that is not one, or that goes past a limit | A message, and the reason in the console |

## Changes in version 2

- One file without Vue. It can be a module or a plain script.
- The markup is cleaned, unless `raw-markup` is set. The section above says what goes.
- Content comes from the page's own origin. Another one gives it when `content-origins` names it, and gets the
  ID token when `token-origins` does.
- Templates have limits, and need no `unsafe-eval`.
- `config` can be JSON in the attribute, and needs no `links`.
- Links are `http`, `https`, `mailto`, `tel` or relative addresses.
- Messages for the states above, in English, French and Spanish.
