"use client";

/**
 * Code-splitting facade. Heavy tools (Monaco, the terminal, the API client)
 * load on demand through this module rather than importing the framework's
 * loader directly, so the mechanism can be swapped in one place.
 *
 * `ssr` is accepted and ignored by design — this is a client-rendered desktop
 * app; call sites pass `{ ssr: false }` only because the current loader
 * required it.
 */
import dynamicImport from "next/dynamic";
import type { ComponentType, ReactNode } from "react";

export type LazyOptions = {
  /** Rendered while the chunk is in flight. */
  loading?: () => ReactNode;
  ssr?: boolean;
};

export function dynamic<P extends object>(
  loader: () => Promise<ComponentType<P> | { default: ComponentType<P> }>,
  opts?: LazyOptions,
): ComponentType<P> {
  // The options have to stay a syntactic object literal here: Next's SWC
  // transform reads `ssr` at compile time and refuses a forwarded variable
  // ("next/dynamic options must be an object literal"). `ssr: false` is
  // hardcoded rather than taken from `opts` for the same reason — every call
  // site in this app passes it, since nothing here is server-rendered.
  return dynamicImport(loader, {
    ssr: false,
    loading: opts?.loading,
  } as never) as ComponentType<P>;
}

export default dynamic;
