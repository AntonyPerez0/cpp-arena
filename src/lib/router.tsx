// The router's links and navigation, with every site page's address ending in a slash
// (/learn/, not /learn), the same address as its canonical link and the sitemap.
// Import Link, NavLink, Navigate and useNavigate from here instead of from "react-router-dom".
import { forwardRef, useCallback } from "react";
import {
  Link as RouterLink,
  NavLink as RouterNavLink,
  Navigate as RouterNavigate,
  useNavigate as useRouterNavigate,
  type LinkProps,
  type NavigateOptions,
  type NavigateProps,
  type NavLinkProps,
  type To,
} from "react-router-dom";
import { withSlash } from "./trailing-slash.js";

export { withSlash };

/** `to` with the trailing slash on its path; query and hash are kept. */
export function slashed(to: To): To {
  if (typeof to === "string") return withSlash(to);
  return to.pathname ? { ...to, pathname: withSlash(to.pathname) } : to;
}

export const Link = forwardRef<HTMLAnchorElement, LinkProps>(function Link({ to, ...rest }, ref) {
  return <RouterLink ref={ref} to={slashed(to)} {...rest} />;
});

export const NavLink = forwardRef<HTMLAnchorElement, NavLinkProps>(function NavLink({ to, ...rest }, ref) {
  return <RouterNavLink ref={ref} to={slashed(to)} {...rest} />;
});

export function Navigate({ to, ...rest }: NavigateProps) {
  return <RouterNavigate to={slashed(to)} {...rest} />;
}

/** Like react-router's useNavigate; paths get their trailing slash. */
export function useNavigate() {
  const nav = useRouterNavigate();
  return useCallback(
    (to: To | number, options?: NavigateOptions) => {
      if (typeof to === "number") return nav(to);
      return nav(slashed(to), options);
    },
    [nav],
  );
}
