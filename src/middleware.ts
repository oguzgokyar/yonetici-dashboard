import { NextRequest, NextResponse } from "next/server";
import { isAssistant } from "@/lib/asistan-host";
import { AUTH_COOKIE_NAME, verifySessionToken, getAuthSecret } from "@/lib/auth-token";

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (isAssistant(request.headers.get("host"))) {
    if (pathname === "/api/asistan" || pathname === "/api/health" || pathname === "/favicon.ico" || pathname === "/login-bg.webp" || pathname.startsWith("/_next/static/")) return NextResponse.next();
    if (!/^\/(?:giris|markalar(?:\/[a-zA-Z0-9_-]+(?:\/(?:kanallar|paketim|marka|etkilesimler))?)?)?\/?$/.test(pathname)) {
      return new NextResponse(null, {status:404});
    }
    const response=NextResponse.next();
    response.headers.set("Cache-Control","private, no-store");
    response.headers.set("X-Robots-Tag","noindex, nofollow");
    response.headers.set("Referrer-Policy","no-referrer");
    response.headers.set("Content-Security-Policy","frame-ancestors 'none'");
    return response;
  }
  if (pathname === "/giris" || pathname.startsWith("/markalar") || pathname.startsWith("/api/asistan")) return new NextResponse(null,{status:404});

  // 1. Whitelist static assets & public system routes
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/assets") ||
    pathname.startsWith("/api/assets/") ||
    pathname === "/favicon.ico" ||
    pathname === "/login-bg.webp" ||
    pathname === "/robots.txt" ||
    pathname === "/gizlilik" ||
    pathname === "/veri-silme" ||
    pathname === "/api/health" ||
    pathname === "/api/auth/login" ||
    pathname === "/api/auth/session" ||
    pathname.startsWith("/api/voice/") ||
    pathname === "/call" ||
    pathname.startsWith("/api/internal/") ||
    pathname.startsWith("/api/integrations/")
  ) {
    return NextResponse.next();
  }

  // 2. Check session token
  const token = request.cookies.get(AUTH_COOKIE_NAME)?.value;
  const secret = getAuthSecret();
  const isValid = await verifySessionToken(token, secret);

  // 3. Login page handling
  if (pathname === "/login") {
    if (isValid) {
      const nextUrl = request.nextUrl.searchParams.get("next") || "/";
      return NextResponse.redirect(new URL(nextUrl, request.url));
    }
    return NextResponse.next();
  }

  // 4. Protected routes: block unauthorized access
  if (!isValid) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }
    const loginUrl = new URL("/login", request.url);
    if (pathname !== "/") {
      loginUrl.searchParams.set("next", pathname);
    }
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - favicon.ico (favicon file)
     */
    "/((?!_next/static|favicon.ico).*)",
  ],
};
