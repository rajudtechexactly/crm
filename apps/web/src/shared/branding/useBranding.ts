import { useEffect } from "react";
import { useTenant } from "@/features/settings/api/useTenant";

const APP_NAME = "CRM SaaS";
const FAVICON_ID = "app-favicon";
const DEFAULT_FAVICON_HREF =
  "data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2032%2032%22%3E%3Crect%20width%3D%2232%22%20height%3D%2232%22%20rx%3D%227%22%20fill%3D%22%234f46e5%22%2F%3E%3Cpath%20d%3D%22M16%208l2.5%204.5L23%2014l-3.5%203.4L20%2022l-4-2-4%202%20.5-4.6L9%2014l4.5-1.5L16%208Z%22%20fill%3D%22white%22%2F%3E%3C%2Fsvg%3E";

function setFavicon(href: string): void {
  if (typeof document === "undefined") return;
  let link = document.getElementById(FAVICON_ID) as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement("link");
    link.id = FAVICON_ID;
    link.rel = "icon";
    document.head.appendChild(link);
  }
  // Letting the browser sniff the type avoids breakage when swapping between
  // SVG (default) and PNG/JPG/WebP (uploaded logos).
  link.removeAttribute("type");
  link.href = href;
}

/**
 * Reflects the current tenant in the browser tab — title becomes
 *   `${pageTitle} · ${tenantName}` (or `${tenantName} · ${APP_NAME}` if no
 *   per-page title is given), and the favicon swaps to the uploaded logo.
 *
 * Mount once near the top of authed shells; pass an optional per-page title
 * from individual pages for the "<Page> · <Org>" pattern.
 */
export function useBranding(pageTitle?: string): void {
  const { data: tenant } = useTenant();

  useEffect(() => {
    if (typeof document === "undefined") return;
    const orgName = tenant?.name?.trim();
    const left = pageTitle?.trim();
    const right = orgName || APP_NAME;
    document.title = left ? `${left} · ${right}` : `${right} · ${APP_NAME}`;
  }, [tenant?.name, pageTitle]);

  useEffect(() => {
    setFavicon(tenant?.logoUrl || DEFAULT_FAVICON_HREF);
  }, [tenant?.logoUrl]);
}
