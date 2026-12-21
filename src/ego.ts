// Adapted from jackwener/OpenCLI PR #2800 by VicoHu (52e5fce, Apache-2.0).
import { createHash, randomUUID } from 'node:crypto';
import { BrowserConnectError, CommandExecutionError, ConfigError } from '@jackwener/opencli/errors';
import { CDPBasePage, waitForDomStableJs, roundBudget, type IBrowserFactory, type CookieScope } from './host.js';
import type { BrowserEvaluateFunction, ScreenshotOptions } from '@jackwener/opencli/types';
import { isRecord, saveBase64ToFile } from '@jackwener/opencli/utils';
import { runEgo } from './ego-transport.js';
import { buildEvaluateExpression } from '@jackwener/opencli/browser/utils';

interface EgoTab {
  page: string;
  title: string;
  url: string;
  active: boolean;
}

// A TaskSpace handle can outlive its ownership. Recheck the live space and
// resolve target IDs on each dispatch, including recovery and cleanup actions.
const spaceScript = `
const task = input.create ? await createTaskSpace(input.space) : await taskSpace(input.space);
let stopped = false;
function assertControl(liveOwner = task.ownership) {
  if (stopped || task.ownership !== 'agent' || liveOwner !== 'agent') {
    stopped = true;
    throw Object.assign(new Error('OpenCLI requires an agent-owned Ego Space'), { code: 'EGO_CONTROL' });
  }
}
async function controlled(action) {
  assertControl();
  const current = (await listTaskSpaces()).find(s => s.id === task.spaceId);
  assertControl(current?.ownership ?? null);
  return action();
}
assertControl();
`;

const tabsScript = `
async function ownedTabs() {
  const tabs = await controlled(() => task.tabs());
  assertControl();
  return tabs.filter(tab => tab.label && tab.targetId && tab.openedBy === 'agent');
}
const describeTab = ({ targetId, title, url, active }) => ({ page: targetId, title, url, active });
async function onPage(target, action) {
  const tab = (await ownedTabs()).find(tab => tab.targetId === target);
  if (!tab) throw new Error('The target tab is no longer in this OpenCLI Space');
  return controlled(() => action(task.page(tab.label)));
}
const dispatch = action => onPage(input.target, action);

async function resolveCreatedTab(created) {
  const resolve = async () => (await ownedTabs()).find(tab =>
    tab.label === created.label && (!created.targetId || tab.targetId === created.targetId));
  try {
    const tab = await resolve();
    if (!tab) throw new Error('The new Ego tab could not be resolved');
    return tab;
  } catch (error) {
    // Ephemeral initialization already reclaims the whole Space. In a named
    // Space only retry the lookup, never the creation or a failed close.
    if (!input.create) {
      const tab = await resolve().catch(() => undefined);
      if (tab) await controlled(() => task.page(tab.label).close()).catch(() => {});
    }
    throw error;
  }
}
`;

export class EgoBridge implements IBrowserFactory {
  static readonly apiVersion = 1;
  private page?: EgoPage;

  async connect(opts: NonNullable<Parameters<IBrowserFactory['connect']>[0]> = {}): Promise<EgoPage> {
    if (this.page) throw new BrowserConnectError('EgoBridge is already connected.');
    if (!opts.session) throw new ConfigError('The Ego backend requires a browser session name.');
    if (opts.contextId) {
      throw new ConfigError('OpenCLI Chrome profile routing is unavailable in Ego mode.',
        'Select the intended profile in Ego Lite before creating an OpenCLI Space.');
    }
    if (opts.siteSession === 'persistent') {
      throw new ConfigError('Persistent adapter sessions are unavailable in Ego mode.',
        'Use --site-session ephemeral. For a reusable Space, use browser --session <name>.');
    }

    const key = `${opts.surface ?? 'browser'}:${opts.session}`;
    const suffix = createHash('sha256').update(key).digest('hex').slice(0, 16);
    const create = opts.surface === 'adapter' && opts.siteSession === 'ephemeral';
    const name = `OpenCLI ${key.slice(0, 48)} ${create ? randomUUID() : suffix}`;
    const { spaceId, tab } = await runEgo<{ spaceId: number; tab: EgoTab }>(spaceScript + tabsScript + `
      try {
        const tabs = await ownedTabs();
        let tab = tabs.find(tab => tab.active) ?? tabs[0];
        if (!tab) {
          const created = await controlled(() => task.newPage());
          tab = await resolveCreatedTab(created);
        }
        return { spaceId: task.spaceId, tab: describeTab(tab) };
      } catch (error) {
        if (input.create) await controlled(() => task.finish({ keep: [] })).catch(() => {});
        throw error;
      }
    `, { space: name, create }, roundBudget(opts.timeout));

    this.page = new EgoPage(opts.session, spaceId, tab.page);
    return this.page;
  }

  async close(): Promise<void> {
    await this.page?.disconnect();
    this.page = undefined;
  }
}

export class EgoPage extends CDPBasePage {
  private activePage?: string;
  private closed = false;
  private pending: Promise<unknown> = Promise.resolve();

  constructor(readonly session: string, private readonly space: number, targetId: string) {
    super();
    this.activePage = targetId;
  }

  private run<T>(body: string, input: Record<string, unknown> = {}, target?: string): Promise<T> {
    const operation = this.pending.then(() => {
      if (this.closed) throw new CommandExecutionError('The Ego Space connection is closed.');
      return runEgo<T>(spaceScript + tabsScript + body,
        { ...input, space: this.space, target }, roundBudget());
    });
    this.pending = operation.catch(() => {});
    return operation;
  }

  private currentTarget(): string {
    if (!this.activePage) {
      throw new CommandExecutionError('No active Page in this Ego Space. Create or select a tab first.');
    }
    return this.activePage;
  }

  async goto(url: string, options?: { waitUntil?: 'load' | 'none'; settleMs?: number }): Promise<void> {
    const settleMs = options?.settleMs ?? 1000;
    // Adapter pre-navigation needs a usable document, even when media keeps loading.
    const waitUntil = options?.waitUntil === 'load' ? 'load' : 'commit';
    const waitForDocument = options?.waitUntil === undefined;
    const settle = options?.waitUntil !== 'none' && settleMs > 0
      ? waitForDomStableJs(settleMs, Math.min(500, settleMs)) : undefined;
    await this.run(`
      if (await dispatch(page => page.url()) !== input.url) {
        await dispatch(page => page.goto(input.url, { waitUntil: input.waitUntil }));
      }
      if (input.waitForDocument) {
        await dispatch(page => page.waitForFunction(() => document.readyState !== 'loading',
          undefined, { timeout: input.timeout }));
      }
      if (input.settle) await dispatch(page => page.evaluate(input.settle));
    `, { url, waitUntil, waitForDocument, settle, timeout: Math.max(1, roundBudget() - 500) }, this.currentTarget());
  }

  async evaluate<T = unknown>(js: string): Promise<T>;
  async evaluate<Args extends unknown[], T>(fn: BrowserEvaluateFunction<Args, T>, ...args: Args): Promise<Awaited<T>>;
  async evaluate(input: string | BrowserEvaluateFunction<unknown[], unknown>, ...args: unknown[]): Promise<unknown> {
    const expression = buildEvaluateExpression(input, args);
    // Use the page-scoped CDP transport so existing adapter waits longer than
    // Ego's fixed Page.evaluate limit still work (e.g. Douyin's 15s render wait).
    const result = await this.cdp('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true,
    }) as { result?: { value?: unknown }; exceptionDetails?: unknown };
    if (result.exceptionDetails) {
      throw new CommandExecutionError('Page evaluation failed.');
    }
    return result.result?.value;
  }

  async evaluateOnce<T = unknown>(js: string): Promise<T> {
    return this.evaluate<T>(js);
  }

  protected async readCookies(options: CookieScope): Promise<unknown> {
    if (options.url) {
      const result = await this.cdp('Network.getCookies', { urls: [options.url] });
      return isRecord(result) ? result.cookies : undefined;
    }
    // A root URL would omit child hosts and non-root paths. Filter inside
    // the SDK process so unrelated records never cross the transport.
    const domain = options.domain?.replace(/^\./, '').toLowerCase();
    if (!domain) throw new ConfigError('A cookie domain is required.');
    return this.run(`
      const result = await dispatch(page => page.cdp('Storage.getCookies', {}, { timeout: input.timeout }));
      return result.cookies.filter(cookie => {
        const host = cookie.domain.replace(/^\\./, '').toLowerCase();
        return host === input.domain || host.endsWith('.' + input.domain);
      });
    `, { domain, timeout: Math.max(1, roundBudget() - 500) }, this.currentTarget());
  }

  async getCurrentUrl(): Promise<string> {
    return this.run('return await dispatch(page => page.url());', {}, this.currentTarget());
  }

  getActivePage(): string | undefined {
    return this.activePage;
  }

  setActivePage(target?: string): void {
    this.activePage = target;
  }

  async tabs(): Promise<EgoTab[]> {
    return this.run('return (await ownedTabs()).map(describeTab);');
  }

  async newTab(url?: string): Promise<string> {
    return this.run(`
      const created = await controlled(() => task.newPage());
      let target;
      try {
        const tab = await resolveCreatedTab(created);
        target = tab.targetId;
        if (input.url) await onPage(target, page => page.goto(input.url));
        return target;
      } catch (error) {
        if (target) await onPage(target, page => page.close()).catch(() => {});
        throw error;
      } finally {
        if (input.previous) await onPage(input.previous, page => page.evaluate('true')).catch(() => {});
      }
    `, { url, previous: this.activePage });
  }

  async selectTab(target: number | string): Promise<void> {
    const tab = typeof target === 'number' ? (await this.tabs())[target]?.page : target;
    if (!tab) throw new CommandExecutionError('Ego tab not found.');
    await this.run('await dispatch(page => page.evaluate("true"));', {}, tab);
    this.setActivePage(tab);
  }

  async closeTab(target?: number | string): Promise<void> {
    const tab = typeof target === 'number' ? (await this.tabs())[target]?.page : target ?? this.currentTarget();
    if (!tab) throw new CommandExecutionError('Ego tab not found.');
    await this.run('await dispatch(page => page.close());', {}, tab);
    if (this.activePage === tab) this.setActivePage();
  }

  async screenshot(options: ScreenshotOptions = {}): Promise<string> {
    if (options.width || options.height) {
      throw new ConfigError('Ego mode does not support screenshot viewport overrides.');
    }
    const result = await this.run(`
      const params = input.params;
      if (params.captureBeyondViewport) {
        const metrics = await dispatch(page => page.cdp('Page.getLayoutMetrics'));
        const { width, height } = metrics.cssContentSize ?? metrics.contentSize;
        params.clip = { x: 0, y: 0, width, height, scale: 1 };
      }
      return await dispatch(page => page.cdp('Page.captureScreenshot', params));
    `, { params: {
      format: options.format ?? 'png',
      ...(options.format === 'jpeg' && { quality: options.quality ?? 80 }),
      captureBeyondViewport: options.fullPage === true,
    } }, this.currentTarget());
    if (!isRecord(result) || typeof result.data !== 'string') {
      throw new CommandExecutionError('Ego did not return screenshot data.');
    }
    if (options.path) await saveBase64ToFile(result.data, options.path);
    return result.data;
  }

  async insertText(text: string): Promise<void> {
    await this.nativeType(text);
  }

  async cdp(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    return this.run('return await dispatch(page => page.cdp(input.method, input.params, { timeout: input.timeout }));',
      { method, params, timeout: Math.max(1, roundBudget() - 500) }, this.currentTarget());
  }

  async disconnect(): Promise<void> {
    this.closed = true;
    await this.pending;
  }

  async closeWindow(): Promise<void> {
    await this.disconnect();
    await runEgo(spaceScript + 'await controlled(() => task.finish({ keep: [] }));', { space: this.space }, 5000);
  }
}

export default EgoBridge;
