import { NextResponse, type NextRequest } from "next/server";
import { detectLocale } from "@/lib/compliance/locale";
import { isLocale } from "@/lib/i18n/config";
import { isSocialRoute, socialDestination, socialListingPaths, socialPathParts } from "@/lib/social-redirect";

export function proxy(request: NextRequest) {
  const destination = socialDestination(request.nextUrl);
  if (destination) return NextResponse.redirect(destination, 302);

  const social = socialPathParts(request.nextUrl.pathname);
  if (social && socialListingPaths.has(social.slug)) {
    if (social.locale) {
      const url = request.nextUrl.clone();
      url.pathname = `/${social.slug}`;
      return NextResponse.redirect(url);
    }
    return NextResponse.next();
  }

  if (isSocialRoute(request.nextUrl.pathname) && social?.locale) {
    const url = request.nextUrl.clone();
    url.pathname = `/${social.slug}`;
    return NextResponse.redirect(url);
  }

  const { pathname } = request.nextUrl;
  if (pathname === "/oauth" || pathname.startsWith("/oauth/")) return NextResponse.next();

  const segment = pathname.split("/")[1] ?? "";

  if (isLocale(segment)) {
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-locale", segment);
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  const locale = detectLocale(request.headers);
  const url = request.nextUrl.clone();
  url.pathname = pathname === "/" ? `/${locale}` : `/${locale}${pathname}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next|api|.*\\..*).*)"],
};
