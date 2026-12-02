"use client";

import { useEffect } from "react";
import { useMatches } from "react-router";

/**
 * Sets the window title from the deepest matched route's `handle.title`.
 *
 * Next did this with per-route `metadata` exports, which only exist in a
 * server-rendered tree. Renders nothing, and must sit inside the router so
 * `useMatches` resolves.
 */
export function DocumentTitle() {
  const matches = useMatches();

  useEffect(() => {
    const titled = [...matches]
      .reverse()
      .find((m) => typeof (m.handle as { title?: unknown })?.title === "string");
    const title = (titled?.handle as { title?: string } | undefined)?.title;
    document.title =
      title && title !== "MyDevTools" ? `${title} | MyDevTools` : "MyDevTools";
  }, [matches]);

  return null;
}
