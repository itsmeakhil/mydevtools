"use client";

/**
 * The app's whole routing surface.
 *
 * Every component navigates through this module instead of importing the
 * framework directly, so the router can be swapped in one place. The types are
 * deliberately narrower than what the current router offers: only `push`,
 * `replace` and `back` are exposed, and `href` is always a string. Anything
 * that has no meaning in an offline desktop SPA — server refreshes, route
 * prefetching, object hrefs — is not available on purpose.
 */
import { forwardRef, type AnchorHTMLAttributes } from "react";
import NextLink from "next/link";
import {
  usePathname as useNextPathname,
  useRouter as useNextRouter,
  useSearchParams as useNextSearchParams,
} from "next/navigation";

export type AppRouter = {
  push(href: string): void;
  replace(href: string): void;
  back(): void;
};

export function useRouter(): AppRouter {
  return useNextRouter();
}

/** Current path, without query or hash (e.g. `/app/json-formatter`). */
export function usePathname(): string {
  return useNextPathname();
}

/** Read-only view of the query string. */
export type NavSearchParams = Pick<
  URLSearchParams,
  "get" | "getAll" | "has" | "forEach" | "toString"
>;

export function useSearchParams(): NavSearchParams {
  return useNextSearchParams();
}

export type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  href: string;
  /** Replace the current history entry instead of pushing a new one. */
  replace?: boolean;
};

/**
 * `forwardRef` because several call sites render this inside a Radix
 * `asChild` slot, which clones the child and hands it a ref.
 */
export const Link = forwardRef<HTMLAnchorElement, LinkProps>(function Link(
  { href, replace, ...rest },
  ref,
) {
  return <NextLink ref={ref} href={href} replace={replace} {...rest} />;
});
