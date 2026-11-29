#!/usr/bin/env python3
"""Build a public, static full-text index from every public HTML page."""
from html.parser import HTMLParser
from pathlib import Path
import json, re

ROOT = Path(__file__).resolve().parents[2]
EXCLUDED = re.compile(r'(^|/)(admin[^/]*|[^/]*-admin|studio-control[^/]*)\.html$|(^|/)(403|404|500|502|503|504)\.html$', re.I)
SKIP_DIRS = {'.git', '.github', 'node_modules'}
class Extractor(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.skip = 0
        self.title = ''
        self.desc = ''
        self.in_title = False
        self.in_desc = False
        self.parts = []
        self.headings = []
        self.heading_level = 0
        self.heading_text = []
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ('script','style','noscript','svg','iframe','template'):
            self.skip += 1
        if tag == 'title': self.in_title = True
        if tag == 'meta' and a.get('name','').lower() == 'description': self.desc = a.get('content','')
        if tag in ('h1','h2','h3','h4'):
            self.heading_level += 1
            self.heading_text = []
    def handle_endtag(self, tag):
        if tag in ('script','style','noscript','svg','iframe','template') and self.skip: self.skip -= 1
        if tag == 'title': self.in_title = False
        if tag in ('h1','h2','h3','h4') and self.heading_level:
            h = ' '.join(' '.join(self.heading_text).split())
            if h: self.headings.append(h)
            self.heading_level -= 1
            self.heading_text = []
    def handle_data(self, data):
        s = ' '.join(data.split())
        if not s: return
        if self.in_title: self.title += ' ' + s
        if not self.skip:
            self.parts.append(s)
            if self.heading_level: self.heading_text.append(s)

# Ensure every public page without a shared loader receives the global search UI.
for page in ROOT.rglob('*.html'):
    rel=page.relative_to(ROOT).as_posix()
    if EXCLUDED.search(rel) or rel.startswith('admin') or rel.startswith('automation-admin'): continue
    try:
        html=page.read_text(encoding='utf-8', errors='ignore')
        if rel == 'index.html' and 'site-search.js' not in html and 'site-header.js' not in html and 'share-page.js' not in html:
            tag=chr(10)+'<script src="/site-search.js?v=4" defer></script>'+chr(10)
            if re.search(r'</body>', html, re.I):
                html=re.sub(r'</body>', lambda m: tag + m.group(0), html, count=1, flags=re.I)
            else:
                html += tag
            page.write_text(html, encoding='utf-8')
    except Exception as exc:
        print(f'Could not install search loader in {rel}: {exc}')

items=[]
for path in sorted(ROOT.rglob('*.html')):
    rel=path.relative_to(ROOT).as_posix()
    if any(part in SKIP_DIRS for part in path.parts) or EXCLUDED.search(rel): continue
    if rel.startswith('admin') or rel.startswith('automation-admin'): continue
    try:
        parser=Extractor(); parser.feed(path.read_text(encoding='utf-8', errors='ignore'))
        title=' '.join(parser.title.split()) or path.stem.replace('-',' ')
        text=' '.join(parser.parts)
        if not text and not parser.desc: continue
        url='/' if rel=='index.html' else '/' + rel
        items.append({'title':title,'url':url,'description':parser.desc[:260],
                      'content':text[:18000],'headings':parser.headings[:80]})
    except Exception as exc:
        print(f'Skipped {rel}: {exc}')
out=ROOT/'search-index.json'
out.write_text(json.dumps({'version':1,'generated':'github-actions','count':len(items),'items':items},ensure_ascii=False,separators=(',',':')),encoding='utf-8')
print(f'Indexed {len(items)} public HTML pages into {out}')
