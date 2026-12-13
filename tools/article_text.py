#!/usr/bin/env python3
"""Substack article body (HTML from the local cache) -> plain text for an episode's `info` field.

  python3 tools/article_text.py 102            print the text of the article linked to Ep. 102
  python3 tools/article_text.py 102 103 --write   write it into `info` in the TeC data (timestamped .bak first, 5 kept)

Paragraphs are separated by a blank line, headings stand alone on their line, list items start with "- ".
The YouTube embed and the "Spotify podcast: …" link line are dropped: the episode already has those as fields.
"""
import datetime
import html
import json
import os
import re
import shutil
import sys
from html.parser import HTMLParser

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = json.load(open(os.path.join(ROOT, "site.json")))
DATA = os.path.join(os.path.abspath(os.path.join(ROOT, os.path.expanduser(SITE["data_dir"]))), "data")
DB = os.path.join(DATA, "torino_e_cultura.json")
BLOCK = {"p", "h1", "h2", "h3", "h4", "h5", "li", "blockquote", "pre", "figcaption"}
SKIP = {"iframe", "button", "svg", "form", "script", "style"}
LINK_LINE = re.compile(r"^(YouTube video|Spotify podcast|Apple podcast)s?\s*:", re.I)


class Text(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blocks, self.cur, self.skip, self.li = [], [], 0, False

    def flush(self):
        t = re.sub(r"[ \t ]+", " ", "".join(self.cur))
        for part in re.split(r"\n\s*\n", t):                       # <br><br> inside a paragraph = new paragraph
            part = "\n".join(l.strip() for l in part.split("\n") if l.strip())
            if part:
                self.blocks.append(("- " if self.li else "") + part)
        self.cur = []

    def handle_starttag(self, tag, attrs):
        if self.skip or tag in SKIP:
            self.skip += 1
        elif tag == "br":
            self.cur.append("\n")
        elif tag in BLOCK:
            self.flush()
            self.li = tag == "li"

    def handle_endtag(self, tag):
        if self.skip:
            self.skip -= 1
        elif tag in BLOCK:
            self.flush()
            self.li = False

    def handle_data(self, d):
        if not self.skip:
            self.cur.append(d)


def to_text(body_html):
    p = Text()
    p.feed(body_html or "")
    p.flush()
    blocks = [b for b in p.blocks if not LINK_LINE.match(b)]
    out, prev_li = [], False
    for b in blocks:                                              # list items stay on consecutive lines
        li = b.startswith("- ")
        out.append(("\n" if li and prev_li else "\n\n") + b)
        prev_li = li
    return "".join(out).strip()


def main():
    nums = [int(a) for a in sys.argv[1:] if a.isdigit()]
    write = "--write" in sys.argv
    data = json.load(open(DB))
    posts = {p["slug"]: p for p in json.load(open(os.path.join(DATA, "substack.json")))["posts"]}
    changed = 0
    for n in nums:
        ep = next(e for e in data["episodes"] if e["episode"] == n)
        m = re.search(r"/p/([^/?#]+)", ep.get("substack") or "")
        post = posts.get(m.group(1)) if m else None
        if not post:
            print(f"ep {n}: no cached Substack article for {ep.get('substack')!r}; run tools/fetch_substack.py")
            continue
        text = to_text(post["body_html"])
        if not write:
            print(text)
            continue
        if ep.get("info") != text:
            ep["info"] = text
            ep["last_edit"] = datetime.date.today().isoformat()
            changed += 1
        print(f"ep {n}: info = article text, {len(text)} chars")
    if write and changed:
        ts = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        shutil.copy2(DB, os.path.join(DATA, f"torino_e_cultura.{ts}.bak"))
        baks = sorted(b for b in os.listdir(DATA) if b.startswith("torino_e_cultura.") and b.endswith(".bak"))
        for old in baks[:-5]:
            os.remove(os.path.join(DATA, old))
        with open(DB, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        print(f"saved {DB} ({changed} episodes), backup torino_e_cultura.{ts}.bak")


if __name__ == "__main__":
    main()
