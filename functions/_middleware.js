const SKIP = new Set([
  "/", "/index.html", "/admin.html", "/admin-panel.html", "/admin-projects.html",
  "/admin-inbox.html", "/orders-admin.html", "/videos-admin.html",
  "/portfolio-admin.html", "/studio-control-7f3c9a.html"
]);
export async function onRequest(context) {
  const requestUrl = new URL(context.request.url);
  if (requestUrl.protocol === "http:") {
    requestUrl.protocol = "https:";
    return Response.redirect(requestUrl.toString(), 301);
  }
  if (requestUrl.pathname === "/index.html") {
    requestUrl.pathname = "/";
    return Response.redirect(requestUrl.toString(), 301);
  }
  const response = await context.next();
  const url = requestUrl;
  const type = response.headers.get("content-type") || "";
  if (!type.toLowerCase().includes("text/html")) return response;
  return new HTMLRewriter()
    .on("head", {
      element(element) {
        element.append('<meta name="color-scheme" content="dark light">', { html: true });
        element.append('<link rel="stylesheet" href="/alishams-theme.css?v=20261214">', { html: true });
        element.append('<script src="/alishams-theme.js?v=20261214" defer></script>', { html: true });
        if (!SKIP.has(url.pathname)) {
          element.append('<link rel="stylesheet" href="/site-header.css?v=20261128-account-status">', { html: true });
          element.append('<link rel="stylesheet" href="/share-page.css?v=1">', { html: true });
          element.append('<script src="/site-header.js?v=20261129-header-mount-fix" defer></script>', { html: true });
          element.append('<script src="/share-page.js?v=1" defer></script>', { html: true });
        }
      }
    })
    .transform(response);
}
