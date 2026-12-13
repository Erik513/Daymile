/**
 * Loads modules of the UI layer in Node. They look at the browser while they load (document, window,
 * localStorage, matchMedia, ResizeObserver), so these globals get a harmless stand-in first. The stand-in
 * answers every call and every property with itself and draws nothing; the tests only look at what the
 * functions compute and return as text. Use it per test file (each file runs in its own process).
 */
import { memoryStorage } from './memory-storage.mjs';

const APP = new URL('../../src/ui/public/app/', import.meta.url).href;

const element = () => {
  const target = function () {};
  const self = new Proxy(target, {
    get: (_, key) => key === Symbol.toPrimitive ? () => '' : key === 'then' ? undefined : key === 'length' ? 0 : self,
    apply: () => self,
    set: () => true,
    construct: () => self
  });
  return self;
};

export const storage = memoryStorage();

export function installBrowserStandIn() {
  globalThis.window = globalThis;
  globalThis.document = element();
  globalThis.addEventListener = () => {};
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
}

/** Imports `path` below src/ui/public/app/ after the stand-in is in place; the language is English. */
export async function loadUi(path) {
  installBrowserStandIn();
  const { setPreference } = await import(APP + 'core/preferences.mjs');
  setPreference('language', 'en');
  return { module: await import(APP + path), setPreference };
}
