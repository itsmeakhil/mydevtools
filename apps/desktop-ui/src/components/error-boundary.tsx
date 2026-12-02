"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import { RotateCw } from "lucide-react";

/**
 * Catches render errors and offers a way out.
 *
 * Two jobs Next used to cover and no longer does:
 *
 *  - Above the router (`main.tsx`): the providers, the updater modal and the
 *    router construction itself have nothing below them to catch a throw, so
 *    one would leave a permanently blank window. This replaces
 *    `app/global-error.tsx`.
 *  - Around a lazy chunk (`lib/lazy.tsx`): `React.lazy` rethrows on every
 *    subsequent render once a loader has rejected, so a chunk that fails to
 *    arrive — a stale hashed asset after an update, say — cannot be recovered
 *    by navigating away. A boundary near the chunk keeps the failure local and
 *    lets the user retry. This replaces the nested `app/error.tsx`.
 *
 * `fallback` is for the second case: pass something small so the shell stays up.
 * With no `fallback`, it renders a full-window reload page.
 */
type Props = {
  children: ReactNode;
  /** Rendered in place of `children` after a throw. Defaults to a reload page. */
  fallback?: ReactNode;
  /** Prefixes the console report, so the origin is identifiable. */
  label?: string;
};

type State = { error: Error | null };

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // This window has no devtools open in a packaged build, but the log is
    // what a user can be asked for; losing it makes these unreportable.
    console.error(`[${this.props.label ?? "error boundary"}]`, error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;

    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="text-lg font-semibold">Something went wrong</h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          An unexpected error occurred. Try reloading.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="inline-flex h-10 items-center justify-center rounded-md border px-5 text-sm font-medium transition-colors hover:bg-muted"
        >
          <RotateCw className="mr-2 h-4 w-4" />
          Reload
        </button>
      </div>
    );
  }
}
