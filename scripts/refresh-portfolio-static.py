#!/usr/bin/env python3
"""Render published Supabase portfolio and video records into crawlable static HTML."""
import html
import json
import os
import re
import urllib.parse
import urllib.request
from datetime import datetime, timezone

SUPABASE_URL = os.environ["SUPABASE_URL"].rstrip("/")
SUPABASE_KEY = os.environ["SUPABASE_ANON_KEY"]
SITE = "https://alishams.ir"
BUCKET = "portfolio-images"


def fetch_rows(table, params):
    query = urllib.parse.urlencode(params, doseq=True)
    request = urllib.request.Request(
        f"{SUPABASE_URL}/rest/v1/{table}?{query}",
        headers={
            "apikey": SUPABASE_KEY,
            "Authorization": f"Bearer {SUPABASE_KEY}",
            "Accept": "application/json",
        },
    )
    with urllib.request.urlopen(request, timeout=45) as response:
        data = json.load(response)
    if not isinstance(data, list):
        raise RuntimeError(f"Unexpected response for {table}")
    return data


def clean(value):
    return str(value or "").strip()


def esc(value):
    return html.escape(clean(value), quote=True)


def public_image(path):
    path = clean(path)
    if not path:
        return ""
    if path.startswith(("https://", "http://")):
        return path
    return f"{SUPABASE_URL}/storage/v1/object/public/{BUCKET}/{urllib.parse.quote(path, safe='/')}"


def safe_json(data):
    # Prevent user-provided strings from terminating an application/json script element.
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")


def fa_num(value):
    return str(value).translate(str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹"))


def portfolio_card(item):
    title = clean(item.get("title")) or "نمونه‌کار"
    description = clean(item.get("description"))
    image = public_image(item.get("cover_path") or item.get("image_path"))
    image_html = (
        f'<img loading="lazy" decoding="async" src="{esc(image)}" alt="{esc(title)}" width="900" height="900">'
        if image else '<div class="empty">تصویر این نمونه‌کار در دسترس نیست.</div>'
    )
    return (
        '<article class="card seo-static-card">'
        f'<div class="cover">{image_html}</div>'
        f'<div class="cardbody"><h2>{esc(title)}</h2>'
        f'<p>{esc(description)}</p>'
        '<div class="meta"><span>نمونه‌کار منتشرشده</span></div></div>'
        '</article>'
    )


def replace_between(source, start_marker, end_marker, replacement):
    if source.count(start_marker) != 1 or source.count(end_marker) != 1:
        raise RuntimeError(f"Expected exactly one marker pair: {start_marker}")
    start = source.index(start_marker) + len(start_marker)
    end = source.index(end_marker, start)
    if end < start:
        raise RuntimeError(f"Invalid marker order: {start_marker}")
    return source[:start] + "\n" + replacement + "\n" + source[end:]


def replace_json_script(source, script_id, data):
    pattern = re.compile(
        rf'(<script\b[^>]*\bid="{re.escape(script_id)}"[^>]*>).*?(</script>)',
        re.IGNORECASE | re.DOTALL,
    )
    replacement = lambda match: match.group(1) + safe_json(data) + match.group(2)
    updated, count = pattern.subn(replacement, source, count=1)
    if count != 1:
        raise RuntimeError(f"Could not find JSON-LD script {script_id}")
    return updated


def build_portfolio_pages(items):
    configs = [
        ("logo-portfolio.html", "logo"),
        ("ad-image-portfolio.html", "ad-image"),
    ]
    for filename, category in configs:
        path = filename
        with open(path, "r", encoding="utf-8") as file:
            source = file.read()
        rows = [row for row in items if row.get("category") == category]
        cards = "\n".join(portfolio_card(row) for row in rows)
        source = replace_between(source, "<!-- PORTFOLIO_CARDS_START -->", "<!-- PORTFOLIO_CARDS_END -->", cards)
        static_rows = []
        for row in rows:
            static_rows.append({
                "id": row.get("id"),
                "category": row.get("category"),
                "title": clean(row.get("title")),
                "description": clean(row.get("description")),
                "image_path": public_image(row.get("image_path")),
                "cover_path": public_image(row.get("cover_path")) if row.get("cover_path") else None,
                "created_at": row.get("created_at"),
                "view_count": int(row.get("view_count") or 0),
            })
        source = replace_json_script(source, "portfolioStaticData", static_rows)
        total_views = sum(row["view_count"] for row in static_rows)
        source = re.sub(
            r'(<strong id="itemViews">).*?(</strong>)',
            lambda m: m.group(1) + fa_num(total_views) + m.group(2),
            source, count=1, flags=re.DOTALL,
        )
        source = re.sub(
            r'(<strong id="itemCount">).*?(</strong>)',
            lambda m: m.group(1) + fa_num(len(static_rows)) + m.group(2),
            source, count=1, flags=re.DOTALL,
        )
        with open(path, "w", encoding="utf-8") as file:
            file.write(source)
        print(f"Rendered {len(rows)} published {category} portfolio items into {filename}")


def video_card(video):
    title = clean(video.get("title")) or "ویدئوی علی شمس"
    description = clean(video.get("description"))
    poster = clean(video.get("poster_url"))
    source = clean(video.get("video_url"))
    slug = clean(video.get("slug"))
    video_id = clean(video.get("id"))
    aspect = clean(video.get("aspect_ratio"))
    ratio = "16 / 9" if aspect == "16:9" else ("1 / 1" if aspect == "1:1" else "9 / 12")
    category_names = {
        "motion-graphics": "موشن‌گرافیک",
        "reels": "ریلز",
        "advertisement": "تیزر تبلیغاتی",
        "other": "سایر آثار",
    }
    categories = video.get("categories") or [video.get("category")]
    tags = "، ".join(category_names.get(value, value) for value in categories if value)
    featured = '<span class="tag featured">✦ اثر منتخب</span>' if video.get("featured") else ""
    poster_attr = f' poster="{esc(poster)}"' if poster else ""
    poster_image = (
        f'<img class="poster" src="{esc(poster)}" alt="{esc(title)}" loading="lazy" decoding="async">'
        if poster else ""
    )
    return (
        f'<article class="video-card" id="video-{esc(slug)}" data-id="{esc(video_id)}">'
        '<div class="video-main">'
        f'<div class="video-player" style="aspect-ratio:{ratio}">'
        f'{poster_image}<video controls playsinline preload="none"{poster_attr} aria-label="{esc(title)}" src="{esc(source)}"></video>'
        '</div>'
        '<div class="video-info">'
        f'<h2 class="video-title">{esc(title)}</h2>'
        f'<p class="video-description">{esc(description)}</p>'
        '<div class="video-meta"><div class="meta-tags">'
        f'<span class="tag">{esc(tags or "ویدئو")}</span>{featured}'
        '</div></div></div></div></article>'
    )


def build_videos_page(videos):
    path = "videos.html"
    with open(path, "r", encoding="utf-8") as file:
        source = file.read()
    cards = "\n".join(video_card(video) for video in videos)
    source = replace_between(source, "<!-- VIDEO_CARDS_START -->", "<!-- VIDEO_CARDS_END -->", cards)

    static_videos = []
    schema_items = []
    for index, video in enumerate(videos, start=1):
        row = {
            "id": video.get("id"),
            "slug": clean(video.get("slug")),
            "title": clean(video.get("title")),
            "description": clean(video.get("description")),
            "category": clean(video.get("category")),
            "categories": video.get("categories") or [],
            "video_url": clean(video.get("video_url")),
            "poster_url": clean(video.get("poster_url")),
            "aspect_ratio": clean(video.get("aspect_ratio")),
            "featured": bool(video.get("featured")),
            "published_at": video.get("published_at") or video.get("created_at"),
        }
        static_videos.append(row)
        schema_items.append({
            "@type": "ListItem",
            "position": index,
            "item": {
                "@type": "VideoObject",
                "name": row["title"],
                "description": row["description"],
                "thumbnailUrl": [row["poster_url"]] if row["poster_url"] else None,
                "uploadDate": row["published_at"],
                "contentUrl": row["video_url"],
                "url": f"{SITE}/videos.html#video-{urllib.parse.quote(row['slug'], safe='-')}",
                "publisher": {"@type": "Person", "name": "علی شمس", "url": f"{SITE}/"},
            },
        })
    schema = {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        "name": "نمونه‌کار ویدئویی علی شمس | موشن‌گرافیک، ریلز و تیزر تبلیغاتی",
        "url": f"{SITE}/videos.html",
        "description": "نمونه‌کارهای ویدئویی علی شمس شامل موشن‌گرافیک، ریلز، تیزر تبلیغاتی و تولید محتوای ویدئویی برای معرفی برند و کسب‌وکار.",
        "inLanguage": "fa-IR",
        "mainEntity": {
            "@type": "ItemList",
            "numberOfItems": len(schema_items),
            "itemListElement": schema_items,
        },
    }
    source = replace_json_script(source, "staticVideoData", static_videos)
    source = replace_json_script(source, "videoSeoSchema", schema)
    source = re.sub(
        r'(<strong id="videoCount">).*?(</strong>)',
        lambda m: m.group(1) + fa_num(len(videos)) + m.group(2),
        source, count=1, flags=re.DOTALL,
    )
    with open(path, "w", encoding="utf-8") as file:
        file.write(source)
    print(f"Rendered {len(videos)} published videos into videos.html")


def main():
    portfolio = fetch_rows("portfolio_items", {
        "select": "id,category,title,description,image_path,cover_path,created_at,view_count",
        "published": "eq.true",
        "order": "created_at.desc",
        "limit": "1000",
    })
    videos = fetch_rows("studio_videos", {
        "select": "id,slug,title,description,category,categories,video_url,poster_url,aspect_ratio,featured,published_at,created_at",
        "is_published": "eq.true",
        "order": "featured.desc,published_at.desc",
        "limit": "1000",
    })
    # Fail closed if the API returns an unexpectedly empty set; don't erase existing static SEO content.
    if not portfolio:
        raise RuntimeError("Supabase returned zero published portfolio records; refusing to overwrite static galleries.")
    if not videos:
        raise RuntimeError("Supabase returned zero published videos; refusing to overwrite the video page.")
    build_portfolio_pages(portfolio)
    build_videos_page(videos)


if __name__ == "__main__":
    main()
