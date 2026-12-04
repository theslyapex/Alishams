#!/usr/bin/env python3
"""Build a public-page search index for alishams.ir using only Python stdlib."""
from __future__ import annotations
import concurrent.futures
import html
import json
import re
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from collections import deque
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath

BASE = "https://alishams.ir"
SITEMAPS = ["/sitemap.xml", "/sitemap-videos.xml"]
MAX_PAGES = 1400
WORKERS = 8
SKIP_TAGS = {"script", "style", "noscript", "svg", "canvas", "iframe", "template"}
PRIVATE_SEGMENTS = {
    "account", "admin", "admin-panel", "website-care-admin", "login",
    "register", "signup", "forgot-password", "reset-password", "auth-callback",
    "order-tracking", "project-tracking", "checkout", "payment", "dashboard",
    "private", "user", "users", "api"
}
EXCLUDED_FILES = {"search.html", "404.html", "offline.html"}
HEADERS = {"User-Agent": "AlishamsSiteSearchIndexer/1.0 (+https://alishams.ir/)"}

def clean_url(raw: str) -> str | None:
    u = urllib.parse.urljoin(BASE + "/", html.unescape(raw.strip()))
    p = urllib.parse.urlsplit(u)
    if p.scheme not in ("http", "https") or p.netloc.lower() not in ("alishams.ir", "www.alishams.ir"):
        return None
    path = urllib.parse.unquote(p.path or "/")
    if not path.startswith("/") or path.startswith("//"):
        return None
    low = path.lower()
    if PurePosixPath(low).stem.lower() in PRIVATE_SEGMENTS or any(seg.lower() in PRIVATE_SEGMENTS for seg in PurePosixPath(low).parts):
        return None
    if PurePosixPath(low).name in EXCLUDED_FILES:
        return None
    if re.search(r"\.(?:pdf|zip|rar|7z|png|jpe?g|webp|gif|svg|ico|mp4|webm|mov|mp3|wav|css|js|json|xml|txt|apk|exe|woff2?|ttf|otf)$", low):
        return None
    if PurePosixPath(low).suffix and PurePosixPath(low).suffix not in (".html", ".htm"):
        return None
    return urllib.parse.urlunsplit(("https", "alishams.ir", path, "", ""))

class PageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.skip_depth = 0
        self.skip_stack = []
        self.title = []
        self.description = ""
        self.keywords = ""
        self.headings = []
        self.text = []
        self.links = []
        self.in_title = False
        self.heading_level = 0
        self.noindex = False
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in SKIP_TAGS or (a.get("aria-hidden") == "true" and tag not in {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}):
            self.skip_stack.append(tag)
            self.skip_depth += 1
            return
        if tag in ("nav", "footer"):
            self.skip_stack.append(tag)
            self.skip_depth += 1
            return
        if self.skip_depth:
            self.skip_stack.append("")
            return
        if tag == "title":
            self.in_title = True
        if tag in ("h1", "h2", "h3"):
            self.heading_level = int(tag[1])
        if tag == "meta":
            name = (a.get("name") or "").lower()
            if name == "description":
                self.description = a.get("content", "")
            elif name == "keywords":
                self.keywords = a.get("content", "")
            elif name == "robots" and "noindex" in a.get("content", "").lower():
                self.noindex = True
        if tag == "a" and a.get("href"):
            self.links.append(a["href"])
        if tag == "img" and a.get("alt"):
            self.text.append(a["alt"])
    def handle_endtag(self, tag):
        if self.skip_stack:
            self.skip_depth = max(0, self.skip_depth - 1)
            self.skip_stack.pop()
            return
        if tag == "title":
            self.in_title = False
        if tag in ("h1", "h2", "h3"):
            self.heading_level = 0
    def handle_data(self, data):
        value = re.sub(r"\s+", " ", data).strip()
        if not value:
            return
        if self.in_title:
            self.title.append(value)
        if self.skip_depth:
            return
        self.text.append(value)
        if self.heading_level:
            self.headings.append(value)

def fetch(url: str):
    parsed = urllib.parse.urlsplit(url)
    # Sitemaps are fetched from the published site; page content comes from
    # the checked-out repository to avoid indexing stale CDN deployments.
    if parsed.path.lower().endswith(".xml"):
        req = urllib.request.Request(url, headers=HEADERS)
        try:
            with urllib.request.urlopen(req, timeout=18) as response:
                return response.read(2_500_000).decode(
                    response.headers.get_content_charset() or "utf-8",
                    errors="replace"
                )
        except Exception as exc:
            print(f"SKIP {url}: {exc}")
            return None
    local_name = urllib.parse.unquote(parsed.path).lstrip("/") or "index.html"
    local_path = Path(local_name)
    if local_path.is_dir():
        local_path = local_path / "index.html"
    if local_path.is_file() and local_path.suffix.lower() in (".html", ".htm"):
        try:
            return local_path.read_text(encoding="utf-8", errors="replace")
        except OSError as exc:
            print(f"SKIP local {local_path}: {exc}")
            return None
    return None

def sitemap_urls():
    found = []
    for path in SITEMAPS:
        xml = fetch(BASE + path)
        if not xml:
            continue
        try:
            root = ET.fromstring(xml)
            for el in root.iter():
                if el.tag.rsplit("}", 1)[-1] == "loc" and el.text:
                    candidate = clean_url(el.text)
                    if candidate:
                        found.append(candidate)
        except ET.ParseError:
            print(f"Invalid sitemap: {path}")
    return found

def parse_page(url, source):
    parser = PageParser()
    try:
        parser.feed(source)
    except Exception:
        pass
    if parser.noindex:
        return None, []
    title = re.sub(r"\s+", " ", " ".join(parser.title)).strip()
    description = re.sub(r"\s+", " ", parser.description).strip()
    headings = re.sub(r"\s+", " ", " ".join(parser.headings)).strip()
    content = re.sub(r"\s+", " ", " ".join(parser.text)).strip()
    if not title and not content:
        return None, []
    path = urllib.parse.urlsplit(url).path.lower()
    if path.startswith("/articles/") or path == "/blog.html":
        category = "مقالات و آموزش"
    elif path.startswith("/services/") or path in ("/pricing.html", "/packages.html", "/service-order.html", "/website-care.html"):
        category = "خدمات و تعرفه‌ها"
    elif "/case-studies/" in path or "portfolio" in path or "videos.html" in path or "website-demos" in path:
        category = "نمونه‌کارها"
    elif path.startswith("/tools") or path in ("/domain-lab.html", "/site-builder.html", "/color-studio.html", "/persian-fonts.html"):
        category = "ابزارهای آنلاین"
    elif path == "/" or path == "/index.html":
        category = "صفحه اصلی"
    else:
        category = "صفحات سایت"
    doc = {
        "url": url,
        "title": title or url.rsplit("/", 1)[-1],
        "description": description[:420],
        "headings": headings[:1800],
        "content": content[:14000],
        "keywords": parser.keywords[:500],
        "category": category
    }
    links = [clean_url(urllib.parse.urljoin(url, x)) for x in parser.links]
    return doc, [x for x in links if x]

def main():
    queue = deque(dict.fromkeys(sitemap_urls()))
    seen = set()
    docs = []
    started = time.time()
    while queue and len(seen) < MAX_PAGES:
        batch = []
        while queue and len(batch) < WORKERS * 2 and len(seen) + len(batch) < MAX_PAGES:
            url = queue.popleft()
            if url not in seen:
                seen.add(url)
                batch.append(url)
        if not batch:
            continue
        with concurrent.futures.ThreadPoolExecutor(max_workers=WORKERS) as pool:
            pages = list(pool.map(fetch, batch))
        for url, source in zip(batch, pages):
            if not source:
                continue
            doc, links = parse_page(url, source)
            if doc:
                docs.append(doc)
            for link in links:
                if link not in seen and len(seen) + len(queue) < MAX_PAGES:
                    queue.append(link)
        print(f"Indexed {len(docs)} pages; discovered {len(seen) + len(queue)}")
    payload = {
        "version": 1,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "count": len(docs),
        "pages": docs
    }
    with open("search-index.json", "w", encoding="utf-8") as file:
        json.dump(payload, file, ensure_ascii=False, separators=(",", ":"))
    print(f"Created search-index.json with {len(docs)} public pages in {time.time()-started:.1f}s")

if __name__ == "__main__":
    main()
