import type * as Monaco from "monaco-editor";

// Shared lazy loader for the full Monaco ESM bundle.
//
// Every module that needs Monaco at runtime goes through this single promise:
// the monaco-editor package is never statically imported from the app entry,
// so Vite emits it as an on-demand async chunk instead of bundling ~4.3 MB
// into the initial page load. Once resolved, getMonaco() offers synchronous
// access for code paths that run after the editor has been set up.

let pending: Promise<typeof import("monaco-editor")> | null = null;
let resolved: typeof import("monaco-editor") | null = null;

/** Lazily load the Monaco ESM bundle. Safe to call many times; returns the same promise. */
export function loadMonaco(): Promise<typeof import("monaco-editor")> {
  if (resolved) return Promise.resolve(resolved);
  if (!pending) {
    pending = import("monaco-editor").then((m) => {
      resolved = m;
      return m;
    });
  }
  return pending;
}

/** Synchronous access to Monaco. Only valid after loadMonaco() has resolved. */
export function getMonaco(): typeof import("monaco-editor") {
  if (!resolved) throw new Error("Monaco has not been loaded yet");
  return resolved;
}

export type { Monaco };
