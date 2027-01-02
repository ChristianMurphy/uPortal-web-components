import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { define } from '../../lib/define';
import { isObject, listIn, textIn, type JsonObject } from '../../lib/guards';
import { cleanPart, Markup, type MarkupOptions } from '../../lib/markup';
import { focusStyles, noticeStyles, problemNotice, statusNotice } from '../../lib/notice';
import { fullUrl, parseUrl } from '../../lib/parse-url';
import { data, defaults, restoreDefaults, text } from '../../lib/properties';
import { startWork } from '../../lib/patience';
import { safeUrl } from '../../lib/safe-url';
import { mayReceiveToken } from '../../lib/token-origins';
import { ActorController } from '../../state/actor-controller';
import { createFillMachine, isMadeFrom } from '../../state/fill.machine';
import { ResourceController } from '../../state/resource-controller';
import { sendCurrent } from '../../state/send-current';
import {
  catalog,
  contentStyles,
  loadContent,
  SOURCE_PROPERTIES,
  USER_INFO_URL,
  type ContentRequest,
} from './portlet-renderer';
import { renderTemplate } from './template';

/** The data of a widget without an address, always the same object, so that nothing seems to have changed. */
const NOTHING: JsonObject = {};

/** The settings of a widget, from a page as an object or as JSON in the attribute. */
function readConfig(value: unknown): JsonObject {
  if (typeof value !== 'string') {
    return isObject(value) ? value : {};
  }
  try {
    const parsed: unknown = JSON.parse(value);
    return isObject(parsed) ? parsed : {};
  } catch {
    console.error('content-widget-renderer: config is not JSON');
    return {};
  }
}

interface Made {
  readonly html: string;
  readonly options: MarkupOptions;
}

const PROPERTIES = {
  template: text('template'),
  config: { attribute: 'config', fallback: {} },
  type: text('type'),
  url: text('url'),
  templateOrigin: data(''),
  ...SOURCE_PROPERTIES,
};

/**
 * `<content-widget-renderer>`: a Handlebars template filled with `config` and the JSON of an
 * address, and the links of `config`. What the template makes is cleaned, unless the page sets
 * `raw-markup`.
 */
export class WidgetRenderer extends LitElement {
  static override properties = PROPERTIES;

  declare template: string;
  declare config: string | object;
  declare type: string;
  declare url: string;
  /** The origin of the template when it is not that of the page; for scripts. */
  declare templateOrigin: string;
  declare debug: boolean;
  declare tokenOrigins: string;
  declare contentOrigins: string;
  declare formOrigins: string;
  declare rawMarkup: boolean;
  declare customElements: string;

  readonly #content = new ResourceController(this, loadData);
  readonly #markup = new Markup(this, () => catalog.text('status.failed'));
  /** What the template makes, with the options it was made for; no result when it cannot be filled. */
  readonly #made = new ActorController(this, createFillMachine<Made>());
  /** What the template was to be filled with in the last render. */
  #values: readonly unknown[] = [];
  /** The config as it was read, to read it once. */
  #settings: JsonObject = {};

  static override styles = [
    noticeStyles,
    focusStyles,
    contentStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
      }

      .widget {
        display: flex;
        flex: 1;
        flex-direction: column;
        justify-content: space-between;
        height: 100%;
        color: var(--widget-fg-color, #333);
      }

      .widget > :first-child {
        flex-grow: 1;
      }

      .widget a {
        color: var(--widget-title-fg-link-color, #333);
        text-decoration: none;
      }

      .widget a:hover {
        color: var(--widget-title-fg-link-hover-color, #444);
        text-decoration: underline;
      }
    `,
  ];

  constructor() {
    super();
    Object.assign(this, defaults(PROPERTIES));
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    restoreDefaults(this, changed);
    if (changed.has('config')) {
      this.#settings = readConfig(this.config);
    }
    if (this.url) {
      this.#content.request({
        url: fullUrl(this.url),
        userInfoUrl: this.debug ? undefined : USER_INFO_URL,
        tokenOrigins: this.tokenOrigins,
        contentOrigins: this.contentOrigins,
        templateOrigin: this.templateOrigin,
      });
    }
    this.#fill();
  }

  get #options(): MarkupOptions {
    return {
      isRaw: this.rawMarkup,
      isOwn: this.templateOrigin === '' && (!this.url || (this.#content.data?.isOwn ?? true)),
      formOrigins: this.formOrigins,
      customElements: this.customElements,
    };
  }

  /** Fills the template again when it, its settings or its data are others. */
  #fill(): void {
    const loaded = this.#content.data;
    const content = this.url ? loaded?.json : NOTHING;
    const options = this.#options;
    const { template, type } = this;
    const config = this.#settings;
    this.#values = [template, config, type, content, ...Object.values(options)];
    sendCurrent(this.#made, {
      type: 'fill',
      values: this.#values,
      make: (isAgain) => ({
        options,
        html:
          this.url && loaded === undefined
            ? ''
            : renderTemplate(
                template,
                { $root: { tabContext: type }, content, config },
                options.isRaw
                  ? undefined
                  : (markup, isInForm, checkTime) =>
                      cleanPart(markup, options, isInForm, checkTime),
                startWork(isAgain),
              ),
      }),
    });
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    const { context } = this.#made.snapshot;
    const made = isMadeFrom(context, this.#values) ? context.result?.value : undefined;
    this.#markup.show(made?.html ?? '', made?.options ?? this.#options);
  }

  protected override render(): TemplateResult {
    const { problem } = this.#content;
    const isLoading = Boolean(this.url) && this.#content.isLoading;
    const failure = this.url ? problem : undefined;
    return html`${statusNotice(isLoading ? catalog.text('status.loading') : '')}
      <div class="widget" tabindex="-1" data-retry-focus>
        ${
          failure === undefined
            ? this.#made.snapshot.matches('failed')
              ? html`<p class="notice" role="alert">${catalog.text('status.failed')}</p>`
              : html`<div class="foreign-content"></div>`
            : problemNotice(catalog, failure, () => {
                this.#content.reload();
              })
        }
        ${this.#renderLinks()}
      </div>`;
  }

  #renderLinks(): TemplateResult | typeof nothing {
    const links = listIn(this.#settings['links']).filter(isObject);
    const launch = textIn(this.#settings['launchText']);
    return links.length === 0
      ? nothing
      : html`<div class="links">
          ${links.map((link) => {
            const title = textIn(link['title']);
            const target = textIn(link['target']);
            return html`<a
              href=${safeUrl(textIn(link['href'])) ?? nothing}
              title=${title ?? nothing}
              target=${target ?? nothing}
              rel=${target === undefined ? nothing : 'noopener noreferrer'}
              aria-label=${title === undefined ? nothing : `Launch ${title}`}
              >${launch ?? title}</a
            > `;
          })}
        </div>`;
  }
}

interface DataRequest extends ContentRequest {
  readonly templateOrigin: string;
}

async function loadData({ templateOrigin, ...request }: DataRequest, signal: AbortSignal) {
  // A template could send what the user may read elsewhere to its own site, in the address of an image
  const check = (url: string) => {
    if (
      templateOrigin !== '' &&
      parseUrl(url, document.baseURI)?.origin !== templateOrigin &&
      mayReceiveToken(url, request.tokenOrigins)
    ) {
      throw new TypeError(`a template of ${templateOrigin} cannot have the user's data of ${url}`);
    }
  };
  check(request.url);
  const { text: body, isOwn, origin } = await loadContent(request, signal);
  check(origin);
  const json: unknown = JSON.parse(body);
  return { json, isOwn };
}

define('content-widget-renderer', WidgetRenderer);

declare global {
  interface HTMLElementTagNameMap {
    'content-widget-renderer': WidgetRenderer;
  }
}
