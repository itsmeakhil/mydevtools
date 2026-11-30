"use client";

/**
 * Code-splitting facade. Heavy tools (Monaco, the terminal, the API client)
 * load on demand through this module rather than importing a framework
 * loader, which is what made replacing next/dynamic a change to this one file.
 *
 * `ssr` is accepted and ignored: nothing here is server-rendered. Call sites
 * pass `{ ssr: false }` only because next/dynamic required it to skip the
 * server pass.
 */
import { Suspense, lazy as reactLazy, type ComponentType, type ReactNode } from "react";

export type LazyOptions = {
  /** Rendered while the chunk is in flight. */
  loading?: () => ReactNode;
  ssr?: boolean;
};

export function dynamic<P extends object>(
  loader: () => Promise<ComponentType<P> | { default: ComponentType<P> }>,
  opts?: LazyOptions,
): ComponentType<P> {
  // Call sites resolve named exports too (`.then(m => m.Thing)`), which
  // React.lazy does not accept — normalize to a module shape.
  const Lazy = reactLazy(async () => {
    const mod = await loader();
    return "default" in mod ? (mod as { default: ComponentType<P> }) : { default: mod };
  });

  const Loading = opts?.loading;

  return function LazyBoundary(props: P) {
    return (
      <Suspense fallback={Loading ? <Loading /> : null}>
        <Lazy {...props} />
      </Suspense>
    );
  };
}

export default dynamic;
