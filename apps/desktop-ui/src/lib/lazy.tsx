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
import {
  Suspense,
  lazy as reactLazy,
  useMemo,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";

import { ErrorBoundary } from "@/components/error-boundary";

export type LazyOptions = {
  /** Rendered while the chunk is in flight. */
  loading?: () => ReactNode;
  ssr?: boolean;
};

type Loader<P> = () => Promise<ComponentType<P> | { default: ComponentType<P> }>;

/**
 * Call sites resolve named exports too (`.then(m => m.Thing)`), which
 * React.lazy does not accept — normalize to a module shape.
 */
export function normalizeModule<P>(
  mod: ComponentType<P> | { default: ComponentType<P> },
): { default: ComponentType<P> } {
  return typeof mod === "object" && mod !== null && "default" in mod
    ? (mod as { default: ComponentType<P> })
    : { default: mod as ComponentType<P> };
}

export function dynamic<P extends object>(
  loader: Loader<P>,
  opts?: LazyOptions,
): ComponentType<P> {
  const create = () => reactLazy(async () => normalizeModule<P>(await loader()));

  // Created once, so a component's identity is stable across mounts the way it
  // was when this wrapped next/dynamic. Retries get a fresh one (below).
  const First = create();
  const Loading = opts?.loading;

  return function LazyBoundary(props: P) {
    const [attempt, setAttempt] = useState(0);

    // React.lazy memoizes a rejected loader and rethrows it on every later
    // render, so a chunk that failed once can never load again — not even by
    // navigating away and back. Only a new lazy component clears that, which
    // is why retrying rebuilds it instead of just resetting the boundary.
    const Lazy = useMemo(() => (attempt === 0 ? First : create()), [attempt]);

    return (
      <ErrorBoundary
        // Remounting the boundary is what clears its captured error.
        key={attempt}
        label="lazy chunk"
        fallback={<ChunkFailed onRetry={() => setAttempt((a) => a + 1)} />}
      >
        <Suspense fallback={Loading ? <Loading /> : null}>
          <Lazy {...props} />
        </Suspense>
      </ErrorBoundary>
    );
  };
}

/**
 * Shown when a chunk cannot be fetched — a stale hashed asset after an app
 * update is the realistic case. Deliberately scoped to the slot the component
 * would have filled, so the sidebar, tabs and command palette stay usable;
 * Next's nested error.tsx did the same. Untranslated for the same reason
 * components/route-error.tsx is: it has to render when the tree around it is
 * already failing.
 */
function ChunkFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-sm text-muted-foreground">This part of the app failed to load.</p>
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex h-9 items-center justify-center rounded-md border px-4 text-sm font-medium transition-colors hover:bg-muted"
      >
        Try again
      </button>
    </div>
  );
}

export default dynamic;
