// OpenCLI v1 exposes the factory protocol but no public base page.
// Resolve helpers from the installed peer so command scope and errors share identity.
const root = import.meta.resolve('@jackwener/opencli/errors');
const load = (file: string) => import(new URL(file, root).href);
export const { CDPBasePage }: typeof import('opencli-host/browser/base-page.js') =
  await load('browser/base-page.js');
export const { waitForDomStableJs }: typeof import('opencli-host/browser/dom-helpers.js') =
  await load('browser/dom-helpers.js');
const { browserCommandScope, assertBrowserDispatch }: typeof import('opencli-host/browser/command-scope.js') =
  await load('browser/command-scope.js');
const { DEFAULT_BROWSER_COMMAND_TIMEOUT }: typeof import('opencli-host/browser/config.js') =
  await load('browser/config.js');
export type { IBrowserFactory } from 'opencli-host/runtime.js';
export type { CookieScope } from 'opencli-host/browser/cookies.js';

export function roundBudget(limitSeconds?: number) {
  assertBrowserDispatch();
  const seconds = browserCommandScope().timeout ?? DEFAULT_BROWSER_COMMAND_TIMEOUT;
  return Math.min(seconds, limitSeconds ?? seconds) * 1000;
}
