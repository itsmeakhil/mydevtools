"use client";

/**
 * The app's whole routing surface.
 *
 * Every component navigates through this module instead of importing the
 * router directly, which is what made replacing Next's router a change to
 * this one file. The types are deliberately narrow: only `push`, `replace`
 * and `back`, and `href` is always a string. Anything with no meaning in an
 * offline desktop SPA — server refreshes, route prefetching, object hrefs —
 * is unavailable on purpose.
 */
import { forwardRef, useMemo, type AnchorHTMLAttributes } from "react";
import {
  Link as RouterLink,
  useLocation,
  useNavigate,
  useSearchParams as useRouterSearchParams,
} from "react-router";

export type AppRouter = {
  push(href: string): void;
  replace(href: string): void;
  back(): void;
};

export function useRouter(): AppRouter {
  const navigate = useNavigate();
  return useMemo(
    () => ({
      push: (href: string) => void navigate(href),
      replace: (href: string) => void navigate(href, { replace: true }),
      back: () => void navigate(-1),
    }),
    [navigate],
  );
}

/** Current path, without query or hash (e.g. `/app/json-formatter`). */
export function usePathname(): string {
  return useLocation().pathname;
}

/** Read-only view of the query string. */
export type NavSearchParams = Pick<
  URLSearchParams,
  "get" | "getAll" | "has" | "forEach" | "toString"
>;

export function useSearchParams(): NavSearchParams {
  return useRouterSearchParams()[0];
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
  return <RouterLink ref={ref} to={href} replace={replace} {...rest} />;
});
