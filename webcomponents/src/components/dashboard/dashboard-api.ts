import { isObject, listIn, textIn, type JsonObject } from '../../lib/guards';
import { fetchJson } from '../../lib/portal-api';
import { USER_INFO_URL } from '../content-renderer/portlet-renderer';

/** A portlet of the dashboard, with the settings of its widget if it has one. */
export interface Card {
  readonly name: string;
  readonly url: string;
  readonly isInMaintenance: boolean;
  readonly maintenanceMessage: string | undefined;
  readonly widget:
    | {
        readonly template: string;
        readonly config: unknown;
        readonly url: string;
        readonly type: string;
      }
    | undefined;
}

/** A tab of the layout, which is one slide of the carousel. */
export interface Folder {
  readonly name: string;
  readonly cards: readonly Card[];
}

export interface DashboardRequest {
  readonly layoutUrl: string;
  /** Where more is said about the portlets, such as their widgets; undefined when nowhere. */
  readonly layoutDocUrl: string | undefined;
  readonly regionName: string;
  readonly debug: boolean;
  readonly tokenOrigins: string;
}

function readCard(portlet: JsonObject): Card {
  const template = textIn(portlet['widgetTemplate']);
  const parameters = isObject(portlet['parameters']) ? portlet['parameters'] : {};
  return {
    name: textIn(portlet['title']) ?? textIn(portlet['name']) ?? textIn(portlet['fname']) ?? '',
    url: textIn(portlet['url']) ?? '',
    isInMaintenance: portlet['lifecycleState'] === 'MAINTENANCE',
    maintenanceMessage: textIn(parameters['customMaintenanceMessage']),
    widget:
      template === undefined
        ? undefined
        : {
            template,
            config: portlet['widgetConfig'],
            // Version 1 read one of them in the carousel and the other in the grid
            url: textIn(portlet['widgetURL']) ?? textIn(portlet['widgetUrl']) ?? '',
            type: textIn(portlet['widgetType']) ?? '',
          },
  };
}

/** The folders of a region of the user's layout. */
export async function loadDashboard(
  { layoutUrl, layoutDocUrl, regionName, debug, tokenOrigins }: DashboardRequest,
  signal: AbortSignal,
): Promise<Folder[]> {
  const ask = async (url: string) => {
    const userInfoUrl = debug ? undefined : USER_INFO_URL;
    const body = await fetchJson({ url, userInfoUrl, tokenOrigins, signal });
    return isObject(body) ? body['layout'] : undefined;
  };
  const [layout, documents] = await Promise.all([
    ask(layoutUrl),
    layoutDocUrl === undefined
      ? undefined
      : // The portlets are worth showing without it
        ask(layoutDocUrl).catch((error: unknown) => {
          console.error(error);
          return undefined;
        }),
  ]);
  const region = listIn(isObject(layout) ? layout['regions'] : undefined)
    .filter(isObject)
    .find(({ name }) => name === regionName);
  const known = listIn(documents).filter(isObject);
  return listIn(region?.['folders'])
    .filter(isObject)
    .map((folder) => ({
      name: textIn(folder['name']) ?? '',
      cards: listIn(folder['content'])
        .filter(isObject)
        .map((portlet) =>
          readCard({ ...portlet, ...known.find(({ fname }) => fname === portlet['fname']) }),
        ),
    }));
}
