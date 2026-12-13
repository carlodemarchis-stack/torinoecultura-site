# Torino e Cultura — the public site

Static site for *Torino e Cultura*, Carlo De Marchis's video-interview project on
Turin's cultural scene. Lives at **https://torinoecultura.it** (GitHub Pages, served
from `docs/` on `main`, repo `carlodemarchis-stack/torinoecultura-site`).

There is **no CMS here**. The content is the JSON + photos of the sibling project
`../torinoecultura-data/` (edited with its `tec_ui.py` on http://127.0.0.1:8765);
this repo only reads them and renders pages.

```
torinoecultura-site/
├── build.py        renders docs/ with jinja2 + resizes images with Pillow into WebP
├── site.json       settings: data folder, base URL / domain, Umami id, social links, category labels
├── tools/publish.py          Substack refresh → build → commit → push (the "Publish site" button of tec_ui)
├── tools/fetch_substack.py   refreshes the local cache of the Substack articles (see below)
├── templates/      base, index, episodes, episode, articles, article, search, about, 404, _card (jinja2)
├── static/         style.css, site.js, search.js, logo, icons, og-default.jpg → copied into docs/
└── docs/           the generated site — what GitHub Pages serves
```

## Publish a change

1. Edit episodes / people in `tec_ui.py` (the data project). Only episodes with
   status `Published` are rendered; `candidates` are never read.
2. Press **⬆ Publish site** in `tec_ui` (it POSTs `/publish`, which runs
   `tools/publish.py` here: Substack refresh → build → commit → push, and shows the
   log). The same from the shell:

```bash
python3 tools/publish.py
```

`tec_ui.py` finds this folder as `../torinoecultura-site`; set `TEC_SITE_DIR` if it
moves. Step by step, the equivalent is `python3 build.py` then
`git add -A && git commit -m "content: …" && git push`.

`build.py` reads `<data_dir>/data/torino_e_cultura.json` and
`<data_dir>/data/photos/{episodes,people}/` (`data_dir` is in `site.json`, or pass
`--data PATH`). Every image becomes WebP at 2000 / 1200 / 900 / 480 px (quality 82,
cached: only new or changed sources are re-encoded) plus a 1200 px JPEG for
`og:image`, since LinkedIn and X do not read WebP. `--no-images` skips that step for
a quick template-only rebuild. Pages: `/`, `/episodi/` (category filter in the URL
hash, restored on reload), `/episodi/<n>/`, `/articoli/`, `/articoli/<slug>/`,
`/progetto/`, `404.html`, plus `sitemap.xml`, `robots.txt`, `.nojekyll` and `CNAME`.

## Articles (Substack)

The "Articoli" section mirrors every free post of
https://torinoecultura.substack.com. The posts are cached in the data folder
(`<data_dir>/data/substack.json` + cover images in `data/photos/substack/`) so the
build is reproducible offline; refresh the cache when a new post is out:

```bash
python3 tools/fetch_substack.py
```

It pages the archive API (`/api/v1/archive?offset=…`, the RSS feed only has the
latest ~20) and fetches each new post's full `body_html` from `/api/v1/posts/<slug>`,
one request per second with back-off on 429; bodies already cached are kept
(`--all` refetches everything). Each article page shows cover, date, title,
subtitle, the full text and a "Leggi su Substack" link. An article is linked to an
episode when the episode's `substack` field points at it or its title starts with
the same `Ep. N:`; the episode page then gets an "Articolo" button and the article
page shows the episode card.

## Search

`/cerca/` plus a field in the header of every page (`/` focuses it). No library and no server: `build.py`
writes `docs/search.json` (titles, guests, categories, descriptions, article texts, bios: what the pages
already show) and `docs/search-tr.json` (per episode, the words said in the video and the second each is
first said; the transcript text itself is not published), and `static/search.js` indexes them in the
browser the first time the page is opened (about 0.8 MB compressed, only on that page).

- Case, accents and Italian endings are ignored; the word being typed matches as a prefix.
- A word that matches nothing is replaced by the closest words in the index, proper nouns first
  (`valeta` → Valletta, `vanchilia` → Vanchiglia), and the status line says so.
- Guest and title weigh most, then category / place, then the text, then the video. The words in the
  typed order (`club to club`, `salone del libro`) lift a result; `ep 45` or `#45` opens that episode.
- A word only said in an interview still finds the episode, with a link `…/episodi/43/#t=150` that
  opens the player at that second.
- The query is in the URL (`?q=…&t=e|a`), so a reload or a shared link restores it. Searches of three
  letters or more are sent to Umami as a `search` event (query and number of results).

Tuning lives at the top of `static/search.js`: field weights (`F`, `BODY`), the concept bridges (`SYN`)
and the example chips (`SUGGEST`). Bump `search.js?v=` in `templates/search.html` after editing it.

## What the pages show

- **Episode page**: still image that turns into the YouTube embed on click
  (youtube-nocookie, nothing loaded before the click), description, YouTube /
  Spotify / LinkedIn / Substack / reel buttons, the guest box (photo, category, bio
  and link from the `people` record when the guest is linked to one; plain name
  otherwise), location, previous / next episode.
- **People have no pages of their own** (every episode *is* its person). A person
  record only enriches the guest box of their episodes, so linking a guest to a
  person in `tec_ui.py` is what adds the photo and bio there. The build prints the
  guests that have no person record.
- The description gets a light clean-up at build time: a first line that repeats the
  title and pasted YouTube header lines (`YouTube video:`, `Spotify podcast:`,
  `Torino e Cultura`, `27 minuti fa`) are dropped; descriptions without blank lines
  are split into one paragraph per line.
- Category labels can be localised in `site.json` (`Other` → `Altro`,
  `Education` → `Formazione`); the categories themselves come from the data.

## Analytics

Umami (self-hosted at m.aguywithascarf.com), website id in `site.json`. Every page
carries the standard `?noumami` opt-out line; add it to the URL whenever you open
the live site in something that runs JavaScript so the visit is not counted.

## Requirements

macOS system `python3` with `jinja2` and `Pillow` (`pip3 install --user pillow`
otherwise). No node, no build tool.

## Social cards

`python3 social/make_card.py` renders `social/card-1012x1350.png` (logo, tagline, URL, social icons, no photos) with headless Chrome; `--size WxH` and `--tagline "…"` override the defaults. The last render is committed next to the script.
