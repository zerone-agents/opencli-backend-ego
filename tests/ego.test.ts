// Adapted from jackwener/OpenCLI PR #2800 by VicoHu (52e5fce, Apache-2.0).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Provider from '../src/ego.js';
import { EgoBridge } from '../src/ego.js';
import { runEgo } from '../src/ego-transport.js';

vi.mock('../src/ego-transport.js');

const personalTab = { label: 'p1', targetId: 'manual', openedBy: 'unknown', active: true, url: 'https://personal.example' };
const agentTab = { label: 'p2', targetId: 'agent', openedBy: 'agent', active: false, url: 'about:blank' };

describe('Ego browser backend', () => {
  const page = {
    goto: vi.fn(),
    waitForFunction: vi.fn(),
    url: vi.fn(() => agentTab.url),
    evaluate: vi.fn(),
    cdp: vi.fn(),
    close: vi.fn(),
  };
  const task = {
    spaceId: 41,
    ownership: 'agent',
    tabs: vi.fn(() => [personalTab, agentTab]),
    page: vi.fn(() => page),
    newPage: vi.fn(() => ({ label: 'p3', targetId: 'new' })),
    finish: vi.fn(),
  };
  const taskSpace = vi.fn(() => task);

  const createTaskSpace = vi.fn(() => task);
  const listTaskSpaces = vi.fn(() => [{ id: task.spaceId, ownership: task.ownership }]);

  beforeEach(() => {
    vi.clearAllMocks();
    task.ownership = 'agent';
    vi.mocked(runEgo).mockImplementation((body, input) =>
      new Function('input', 'taskSpace', 'createTaskSpace', 'listTaskSpaces',
        `return (async () => { ${body} })();`)(input, taskSpace, createTaskSpace, listTaskSpaces));
  });

  afterEach(() => vi.unstubAllEnvs());

  it('exports a v1 provider with prototype methods', () => {
    expect(Provider).toBe(EgoBridge);
    expect(Provider.apiVersion).toBe(1);
    expect(Provider.prototype.connect).toBeTypeOf('function');
    expect(Provider.prototype.close).toBeTypeOf('function');
  });

  it('rejects unsupported routing before starting Ego', async () => {
    const provider = new Provider();
    await expect(provider.connect({session: 't', contextId: 'wrong'})).rejects.toThrow(/profile/);
    await expect(provider.connect({session: 't', siteSession: 'persistent'})).rejects.toThrow(/Persistent/);
    expect(runEgo).not.toHaveBeenCalled();
  });

  it('shares the host command budget and rejects dispatch after expiry', async () => {
    const root = import.meta.resolve('@jackwener/opencli/errors');
    const { withBrowserCommand, browserCommandScope } =
      await import(new URL('browser/command-scope.js', root).href);
    await withBrowserCommand(async () => {
      const scope = browserCommandScope();
      scope.timeout = 3;
      const bridge = new Provider();
      const page = await bridge.connect({ session: 'budget', timeout: 10 });
      expect(vi.mocked(runEgo).mock.calls[0][2]).toBe(3000);
      scope.expired = true;
      await expect(page.tabs()).rejects.toThrow(/adapter finished/);
      expect(runEgo).toHaveBeenCalledTimes(1);
      await bridge.close();
      expect(task.finish).not.toHaveBeenCalled();
    });
  });

  it('uses the agent Page inside the resolved Space, rejecting unmanaged tabs', async () => {
    const bridge = new EgoBridge();
    const ego = await bridge.connect({ session: 'research', surface: 'browser' });
    expect(taskSpace).toHaveBeenCalledWith(expect.stringContaining('OpenCLI browser:research'));
    expect(ego.getActivePage()).toBe('agent');
    expect(await ego.tabs()).toEqual([{ page: 'agent', url: 'about:blank', active: false, title: undefined }]);
    await expect(ego.closeTab('manual')).rejects.toThrow(/no longer in this OpenCLI Space/);
    expect(page.close).not.toHaveBeenCalled();
    await ego.goto('https://example.com', { waitUntil: 'none' });
    expect(taskSpace).toHaveBeenLastCalledWith(41);
    expect(task.page).toHaveBeenLastCalledWith('p2');
    expect(page.goto).toHaveBeenCalledWith('https://example.com', { waitUntil: 'commit' });
    await ego.closeWindow();
    expect(task.finish).toHaveBeenCalledWith({ keep: [] });
    await expect(ego.tabs()).rejects.toThrow(/connection is closed/);
  });

  it('waits for a readable document by default and honors explicit load', async () => {
    const ego = await new EgoBridge().connect({ session: 'navigation' });
    await ego.goto('https://example.org/');
    expect(page.goto).toHaveBeenCalledWith('https://example.org/', { waitUntil: 'commit' });
    expect(page.waitForFunction).toHaveBeenCalledOnce();
    expect(page.evaluate).toHaveBeenCalledOnce();
    await ego.goto('https://example.org/full', { waitUntil: 'load' });
    expect(page.goto).toHaveBeenLastCalledWith('https://example.org/full', { waitUntil: 'load' });
    expect(page.waitForFunction).toHaveBeenCalledOnce();
  });

  it('fails closed when a user takes control during a command sequence', async () => {
    const ego = await new EgoBridge().connect({ session: 'research' });
    task.ownership = 'user';
    await expect(ego.goto('https://example.com')).rejects.toThrow(/agent-owned Ego Space/);
    await expect(ego.closeWindow()).rejects.toThrow(/agent-owned Ego Space/);
    expect(page.goto).not.toHaveBeenCalled();
    expect(task.finish).not.toHaveBeenCalled();
  });

  it('checks live ownership after url even when the handle is stale', async () => {
    const ego = await new EgoBridge().connect({ session: 'navigation' });
    page.url.mockImplementationOnce(() => {
      listTaskSpaces.mockReturnValueOnce([{ id: task.spaceId, ownership: 'user' }]);
      return agentTab.url;
    });
    await expect(ego.goto('https://example.org')).rejects.toMatchObject({ code: 'EGO_CONTROL' });
    expect(page.goto).not.toHaveBeenCalled();
  });

  it('rejects a target that changed ownership after url', async () => {
    const ego = await new EgoBridge().connect({ session: 'navigation' });
    page.url.mockImplementationOnce(() => {
      task.tabs.mockReturnValueOnce([{ ...agentTab, openedBy: 'user' }]);
      return agentTab.url;
    });
    await expect(ego.goto('https://example.org')).rejects.toThrow(/no longer/);
    expect(page.goto).not.toHaveBeenCalled();
  });

  it('stops settling after takeover during document readiness', async () => {
    const ego = await new EgoBridge().connect({ session: 'navigation' });
    page.waitForFunction.mockImplementationOnce(() => { task.ownership = 'user'; });
    await expect(ego.goto('https://example.org')).rejects.toMatchObject({ code: 'EGO_CONTROL' });
    expect(page.evaluate).not.toHaveBeenCalled();
  });

  it('stops capture after takeover during layout measurement', async () => {
    const ego = await new EgoBridge().connect({ session: 'capture' });
    page.cdp.mockImplementationOnce(() => {
      task.ownership = 'user';
      return { cssContentSize: { width: 30, height: 20 } };
    });
    await expect(ego.screenshot({ fullPage: true })).rejects.toMatchObject({ code: 'EGO_CONTROL' });
    expect(page.cdp).toHaveBeenCalledOnce();
  });

  it('does not replay creation or refocus after an unknown creation outcome', async () => {
    const ego = await new EgoBridge().connect({ session: 'tab' });
    task.newPage.mockRejectedValueOnce(new Error('unknown outcome'));
    await expect(ego.newTab()).rejects.toThrow(/unknown outcome/);
    expect(task.newPage).toHaveBeenCalledOnce();
    expect(task.page).not.toHaveBeenCalled();
  });

  it.each(['error', 'missing', 'takeover', 'replaced', 'unmanaged', 'close failure'])(
    'guards cleanup after new tab lookup fails: %s', async mode => {
      const ego = await new EgoBridge().connect({ session: 'tab' });
      const created = { ...agentTab, label: 'p3', targetId: mode === 'replaced' ? 'other' : 'new',
        openedBy: mode === 'unmanaged' ? 'user' : 'agent' };
      task.tabs.mockImplementationOnce(() => {
        if (mode === 'missing') return [agentTab];
        if (mode === 'takeover') task.ownership = 'user';
        throw new Error('lookup failed');
      });
      if (mode !== 'takeover') task.tabs.mockReturnValueOnce([personalTab, agentTab, created]);
      if (mode === 'close failure') page.close.mockRejectedValueOnce(new Error('cleanup failed'));

      await expect(ego.newTab('https://example.org')).rejects.toThrow(
        mode === 'missing' ? /could not be resolved/ : /lookup failed/);
      expect(task.newPage).toHaveBeenCalledOnce();
      expect(page.goto).not.toHaveBeenCalled();
      const cleanup = ['error', 'missing', 'close failure'].includes(mode);
      expect(page.close).toHaveBeenCalledTimes(cleanup ? 1 : 0);
      if (cleanup) expect(task.page).toHaveBeenNthCalledWith(1, 'p3');
      expect(page.evaluate).toHaveBeenCalledTimes(mode === 'takeover' ? 0 : 1);
      expect(task.finish).not.toHaveBeenCalled();
    });

  it('cleans up only the new page when initializing a named session fails', async () => {
    task.tabs.mockReturnValueOnce([personalTab]).mockRejectedValueOnce(new Error('lookup failed'))
      .mockReturnValueOnce([personalTab, { ...agentTab, label: 'p3', targetId: 'new' }]);
    await expect(new EgoBridge().connect({ session: 'saved' })).rejects.toThrow(/lookup failed/);
    expect(task.newPage).toHaveBeenCalledOnce();
    expect(task.page).toHaveBeenCalledWith('p3');
    expect(page.close).toHaveBeenCalledOnce();
    expect(task.finish).not.toHaveBeenCalled();
  });

  it.each([true, false])('guards tab cleanup and focus restoration, takeover=%s', async takeover => {
    const ego = await new EgoBridge().connect({ session: 'tab' });
    const tabs = [agentTab, { ...agentTab, label: 'p3', targetId: 'new' }];
    task.tabs.mockReturnValueOnce(tabs).mockReturnValueOnce(tabs);
    page.goto.mockImplementationOnce(() => {
      if (takeover) listTaskSpaces.mockReturnValueOnce([{ id: task.spaceId, ownership: 'user' }]);
      else task.tabs.mockReturnValueOnce(tabs);
      throw new Error('navigation failed');
    });
    await expect(ego.newTab('https://example.org')).rejects.toThrow(/navigation failed/);
    expect(page.close).toHaveBeenCalledTimes(takeover ? 0 : 1);
    expect(page.evaluate).toHaveBeenCalledTimes(takeover ? 0 : 1);
  });

  it.each(['tabs', 'unresolved', 'takeover', 'named'])('handles initialization failure: %s', async mode => {
    const bridge = new EgoBridge();
    if (mode === 'unresolved') {
      task.tabs.mockReturnValueOnce([]).mockReturnValueOnce([]);
    } else {
      task.tabs.mockImplementationOnce(() => {
        if (mode === 'takeover') task.ownership = 'user';
        throw new Error('tabs failed');
      });
    }
    await expect(bridge.connect(mode === 'named' ? { session: 'saved' } :
      { session: 'temp', surface: 'adapter', siteSession: 'ephemeral' })).rejects.toThrow();
    await bridge.close();
    expect(createTaskSpace).toHaveBeenCalledTimes(mode === 'named' ? 0 : 1);
    expect(task.finish).toHaveBeenCalledTimes(['tabs', 'unresolved'].includes(mode) ? 1 : 0);
  });

  it('scopes domain records inside Ego and applies host and path rules for URLs', async () => {
    const ego = await new EgoBridge().connect({ session: 'cookies' });
    const root = { name: 'test', value: 'sample', domain: 'example.org', path: '/' };
    const child = { ...root, domain: 'www.example.org' };
    const app = { ...root, path: '/app' };
    const cookies = [root, child, app, { ...root, domain: 'notexample.org' }];
    page.cdp.mockResolvedValueOnce({ cookies }).mockResolvedValueOnce({ cookies });
    expect(await ego.getCookies({ domain: '.Example.org' })).toEqual([root, child, app]);
    expect(await vi.mocked(runEgo).mock.results.at(-1)?.value).toEqual([root, child, app]);
    expect(await ego.getCookies({ url: 'https://example.org/application' })).toEqual([root]);
  });

  it('keeps page exceptions out of diagnostics', async () => {
    const ego = await new EgoBridge().connect({ session: 'errors' });
    page.cdp.mockResolvedValueOnce({ exceptionDetails: { exception: { description: 'PRIVATE_PAGE' } } });
    const error = await ego.evaluate<never>('test()').catch((e: Error) => e);
    expect(error.message).toMatch(/Page evaluation failed/);
    expect(JSON.stringify(error) + error.stack).not.toContain('PRIVATE_PAGE');
  });

  it('delegates URL filtering to the shared page implementation', async () => {
    const ego = await new EgoBridge().connect({ session: 'research' });
    const cookie = { name: 'test', value: 'sample', domain: 'example.org', path: '/' };
    page.cdp.mockResolvedValueOnce({ cookies: [cookie, { ...cookie, domain: 'other.example' }] });
    expect(await ego.getCookies({ url: 'https://example.org/' })).toEqual([cookie]);
    expect(page.cdp).toHaveBeenCalledWith('Network.getCookies', { urls: ['https://example.org/'] }, expect.anything());
  });

  it('passes Unicode arguments to page-scoped CDP and evaluates a write only once', async () => {
    const ego = await new EgoBridge().connect({ session: 'research' });
    page.cdp.mockResolvedValueOnce({ result: { value: '小红书' } });
    expect(await ego.evaluate((value: string) => value, '小红书')).toBe('小红书');
    expect(page.cdp).toHaveBeenLastCalledWith('Runtime.evaluate',
      { expression: expect.stringContaining('小红书'), awaitPromise: true, returnByValue: true }, { timeout: expect.any(Number) });
    page.cdp.mockRejectedValueOnce(new Error('unknown outcome'));
    await expect(ego.evaluateOnce('submit()')).rejects.toThrow(/unknown outcome/);
    expect(page.cdp).toHaveBeenCalledTimes(2);
  });
});
