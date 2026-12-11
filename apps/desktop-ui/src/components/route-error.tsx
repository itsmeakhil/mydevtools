"use client";

import { useEffect } from "react";
import { RotateCw } from "lucide-react";
import { useRouteError } from "react-router";

/**
 * Root `errorElement`. Replaces Next's error.tsx + global-error.tsx pair: in an
 * SPA there is no server boundary between them, so one component covers both.
 *
 * Deliberately plain — no translations, no design-system imports beyond the
 * icon. It has to render when something in the shell has already failed, so it
 * must not depend on the providers that may be what broke.
 */
export function RouteError() {
  const error = useRouteError();

  useEffect(() => {
    // The window has no other console; losing the cause makes these unreportable.
    console.error("[route error]", error);
  }, [error]);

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
