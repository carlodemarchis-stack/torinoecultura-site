/* Torino e Cultura — search (page /cerca/). No library, no server: the build writes
   /search.json     what the pages show (titles, guests, categories, descriptions, articles, bios)
   /search-tr.json  per episode, the words said in the video and the second each is first said
   and this file indexes them in the browser on first use.

   What makes it forgiving:
   - case and accents ignored, Italian endings folded (fotografo / fotografi, musicista / musiciste)
   - results while typing: the word being typed matches as a prefix
   - typos: when a word matches nothing, the closest words in the index are used and the page says so
   - a few concept bridges (libri -> letteratura, film -> cinema, dj -> selector…)
   - fields weigh differently: guest and title first, then category / place, then the text, then the video
   - "ep 45", "#45" or "45" jumps to that episode
   - a word only said in the video still finds the episode, with a link to that moment
   The query lives in the URL (?q=…&t=e|a), so reload and shared links restore it. */
(function () {
  'use strict';
  var input = document.getElementById('sq');
  if (!input) return;
  var listEl = document.getElementById('sresults'), statusEl = document.getElementById('sstatus'),
      hintEl = document.getElementById('shint'), filtersEl = document.getElementById('sfilters');

  var STOP = {};
  ('a ad al allo alla ai agli alle all anche che chi ci come con da dal dallo dalla dai dagli dalle dall del dello della dei degli delle dell ' +
   'di e ed gli ha hanno ho i il in io la le lo ma mi ne nei nel nello nella negli nelle nell no non o per piu qui se si sono su sul sullo sulla ' +
   'sui sugli sulle sull tra fra un uno una the of and to era').split(' ').forEach(function (w) { STOP[w] = 1; });
  var STOPLIST = Object.keys(STOP).filter(function (w) { return w.length >= 3; });
  var SYN = {
    foto: ['fotografia', 'fotografo'], fotografo: ['fotografia'], fotografa: ['fotografia'], fotografia: ['fotografo', 'fotografa'],
    libro: ['letteratura', 'scrittore', 'scrittrice', 'romanzo', 'libreria', 'editore'], libri: ['letteratura', 'scrittore', 'scrittrice', 'romanzo', 'libreria', 'editore'],
    scrittore: ['letteratura', 'romanzo', 'scrittrice'], scrittrice: ['letteratura', 'romanzo', 'scrittore'], letteratura: ['scrittore', 'scrittrice', 'romanzo'],
    film: ['cinema', 'regista'], cinema: ['film', 'regista'], regista: ['cinema', 'film'],
    teatro: ['attore', 'attrice', 'palco'], attore: ['teatro', 'attrice'], attrice: ['teatro', 'attore'],
    musica: ['musicista', 'concerto', 'canzone'], musicista: ['musica'], cantante: ['musica', 'cantautore', 'cantautrice'],
    dj: ['selector', 'clubbing', 'djset'], club: ['clubbing', 'discoteca'], clubbing: ['club', 'dj'],
    pittura: ['arte', 'pittore', 'pittrice'], pittore: ['arte', 'pittura'], arte: ['artista', 'mostra', 'galleria'], artista: ['arte'],
    mostra: ['galleria', 'museo', 'esposizione'], museo: ['mostra'], galleria: ['mostra', 'arte'],
    danza: ['ballerina', 'ballerino', 'coreografa', 'coreografo'], giornalista: ['giornalismo'], giornalismo: ['giornalista'],
    universita: ['politecnico', 'ateneo'], ai: ['intelligenza', 'artificiale'], cibo: ['cucina', 'chef', 'ristorante'], cucina: ['chef', 'cibo'],
    tv: ['televisione'], televisione: ['tv'], radio: ['speaker', 'podcast'], podcast: ['radio']
  };
  var SUGGEST = ['Murazzi', 'jazz', 'Salone del Libro', 'fotografia', 'Einaudi', 'Club to Club', 'teatro', 'Vanchiglia', 'intelligenza artificiale', 'Regio'];
  // field bonus (added once per field a word is in) and flag bit
  var F = { g: [8, 2], t: [6, 1], s: [3, 4], c: [4, 8], tg: [2, 8], l: [3, 8] };
  var BODY = { x: [1, 16], ax: [0.8, 32], b: [0.5, 64] };
  var TR_BONUS = 0.5, TR_FLAG = 128;

  function fold(s) { return String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function stem(w) { return (w.length >= 4 && !/\d/.test(w)) ? w.replace(/[aeiou]$/, '') : w; }
  function keys(f) { var st = stem(f); return st === f ? [f] : [f, st]; }      // a word is indexed as itself and as its stem
  function words(folded) { return folded.match(/[a-z0-9]+/g) || []; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  var docs = [], N = 0, avgLen = 1, idx = new Map(), surface = new Map(), vocab = [], ready = false, trReady = false, cache = {}, names = {}, lowerSeen = {};

  function post(st, id) {
    var p = idx.get(st);
    if (!p) { p = new Map(); idx.set(st, p); }
    var e = p.get(id);
    if (!e) { e = [0, 0, -1, 0]; p.set(id, e); }     // [bonus, weighted tf, video second, field flags]
    return e;
  }
  function see(st, original) {
    if (!surface.has(st)) surface.set(st, original);
    var c = original.charAt(0);
    if (c !== c.toUpperCase()) lowerSeen[st] = 1;
  }
  function proper(key) { var o = surface.get(key); return !lowerSeen[key] && !!o && o.charAt(0) !== o.charAt(0).toLowerCase(); }   // Vanchiglia, Chiellini

  function build(data) {
    docs = data.docs; N = docs.length;
    var total = 0;
    docs.forEach(function (d, id) {
      d.ft = fold(d.t);
      Object.keys(F).forEach(function (k) {
        var v = d[k]; if (!v) return;
        var text = Array.isArray(v) ? v.join(' ') : v, seen = {};
        (text.match(/[0-9A-Za-z\u00C0-\u024F]+/g) || []).forEach(function (tok) {
          var f = fold(tok); if (STOP[f] || f.length < 2) return;
          keys(f).forEach(function (key) {
            see(key, tok);
            if (seen[key]) return; seen[key] = 1;
            var e = post(key, id); e[0] += F[k][0]; e[3] |= F[k][1];
          });
        });
      });
      d.len = 0;
      Object.keys(BODY).forEach(function (k) {
        var v = d[k]; if (!v) return;
        (v.match(/[0-9A-Za-z\u00C0-\u024F]+/g) || []).forEach(function (tok) {
          var f = fold(tok); if (STOP[f] || f.length < 2) return;
          keys(f).forEach(function (key) { see(key, tok); var e = post(key, id); e[1] += BODY[k][0]; e[3] |= BODY[k][1]; });
          d.len += BODY[k][0];
        });
      });
      total += d.len;
    });
    avgLen = total / Math.max(1, N) || 1;
    finish();
    ready = true;
  }
  function addTranscripts(tr) {
    tr.forEach(function (packed, id) {
      if (!packed || !docs[id]) return;
      packed.split(' ').forEach(function (item) {
        var i = item.indexOf(':'), w = i < 0 ? item : item.slice(0, i), t = i < 0 ? -1 : +item.slice(i + 1);
        if (STOP[w]) return;
        keys(w).forEach(function (key) {
          if (!surface.has(key)) { surface.set(key, w); lowerSeen[key] = 1; }
          var e = post(key, id);
          if (!(e[3] & TR_FLAG)) { e[0] += TR_BONUS; e[3] |= TR_FLAG; e[2] = t; }
          else if (t >= 0 && (e[2] < 0 || t < e[2])) e[2] = t;
        });
      });
    });
    finish();
    trReady = true;
  }
  function finish() { vocab = Array.from(idx.keys()).sort(); cache = {}; names = {}; }
  function isName(key) {          // is this word in some title or guest name? (what people misspell are mostly names)
    if (names[key] === undefined) { var hit = 0; idx.get(key).forEach(function (e) { if (e[3] & 3) hit = 1; }); names[key] = hit; }
    return names[key];
  }

  function idf(st) { var df = idx.get(st).size; return Math.log(1 + (N - df + 0.5) / (df + 0.5)); }
  function lowerBound(prefix) {
    var lo = 0, hi = vocab.length;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (vocab[mid] < prefix) lo = mid + 1; else hi = mid; }
    return lo;
  }
  // Levenshtein with transpositions, giving up as soon as the distance must exceed max
  function lev(a, b, max) {
    var la = a.length, lb = b.length;
    if (Math.abs(la - lb) > max) return max + 1;
    var prev2 = null, prev = [], cur, i, j;
    for (j = 0; j <= lb; j++) prev[j] = j;
    for (i = 1; i <= la; i++) {
      cur = [i]; var best = i;
      for (j = 1; j <= lb; j++) {
        var cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
        var v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        if (prev2 && i > 1 && j > 1 && a.charCodeAt(i - 1) === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === b.charCodeAt(j - 1)) v = Math.min(v, prev2[j - 2] + 1);
        cur[j] = v; if (v < best) best = v;
      }
      if (best > max) return max + 1;
      prev2 = prev; prev = cur;
    }
    return prev[lb];
  }
  function commonPrefix(a, b) { var n = 0; while (n < a.length && n < b.length && a.charCodeAt(n) === b.charCodeAt(n)) n++; return n; }

  // every index key a query word may stand for: [key, weight, kind]
  function candidates(raw, isLast) {
    var ck = raw + (isLast ? '|' : '');
    if (cache[ck]) return cache[ck];
    var st = stem(raw), out = [], seen = {}, direct = 0;
    function push(k, w, kind) { if (!seen[k]) { seen[k] = 1; out.push([k, w, kind]); } }
    if (idx.has(raw)) { push(raw, 1, 'exact'); direct++; }
    if (st !== raw && idx.has(st)) { push(st, 0.6, 'stem'); direct++; }
    function prefix(p, w, maxExtra) {
      for (var i = lowerBound(p), n = 0; i < vocab.length && n < 250; i++, n++) {
        var k = vocab[i];
        if (k.lastIndexOf(p, 0) !== 0) break;
        if (k.length - p.length > maxExtra) continue;
        if (!seen[k]) { push(k, w * Math.sqrt(p.length / k.length), 'prefix'); direct++; }
      }
    }
    if (raw.length >= 3 || (isLast && raw.length >= 2)) prefix(raw, isLast ? 0.75 : 0.5, 99);   // the word being typed
    if (st !== raw && st.length >= 4) prefix(st, 0.4, 4);                                        // same family: fotografo -> fotografia
    (SYN[raw] || []).forEach(function (w) { var f = fold(w); if (idx.has(f)) push(f, 0.4, 'syn'); });
    if (!direct && raw.length >= 4) {
      var max = raw.length >= 5 ? 2 : 1, found = [];
      for (var v = 0; v < vocab.length; v++) {
        var cand = vocab[v], first = cand.charCodeAt(0) === raw.charCodeAt(0);
        if (!first && cand.charCodeAt(1) !== raw.charCodeAt(1)) continue;          // typos rarely hit both first letters
        var dist = Math.min(lev(raw, cand, max), lev(st, cand, max));
        if (dist > max && cand.length > raw.length + max) dist = lev(raw, cand.slice(0, raw.length), 1) + 0.5;   // typo in a word still being typed
        if (dist > max) continue;
        // a wrong first letter is unlikely; a name or a proper noun is what people misspell
        found.push([cand, dist + (first ? 0 : 1) - (proper(cand) ? 0.8 : 0) - (isName(cand) ? 0.2 : 0), commonPrefix(raw, cand), dist]);
      }
      found.sort(function (x, y) { return x[1] - y[1] || y[2] - x[2]; });
      found.filter(function (f) { return f[1] <= found[0][1] + 0.5; }).slice(0, 8).forEach(function (f) { push(f[0], f[3] <= 1 ? 0.55 : 0.4, 'fuzzy'); });
    }
    return (cache[ck] = out);
  }

  function search(q) {
    var folded = fold(q).trim(), toks = words(folded);
    var terms = toks.filter(function (w) { return !STOP[w] && (w.length >= 2 || /\d/.test(w)); }), alts = {};
    if (terms.length > 1) {                      // "dela casa": a short unknown word one letter from a small word is that small word
      var solid = terms.filter(function (w) {
        if (w.length > 4 || idx.has(w)) return true;
        var near = STOPLIST.filter(function (x) { return lev(w, x, 1) <= 1; });
        if (near.length) alts[toks.indexOf(w)] = near;
        return !near.length;
      });
      if (solid.length) terms = solid; else alts = {};
    }
    if (!terms.length) terms = toks;
    terms = terms.filter(function (w, i) { return terms.indexOf(w) === i; });
    var acc = new Map(), fuzzyTerms = [], unknown = [];
    terms.forEach(function (raw, ti) {
      var cands = candidates(raw, ti === terms.length - 1), best = new Map();
      cands.forEach(function (c) {
        var p = idx.get(c[0]), w = c[1] * idf(c[0]);
        p.forEach(function (e, id) {
          var tf = e[1], bm = tf ? tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * docs[id].len / avgLen)) : 0;
          var sc = w * (e[0] + bm), b = best.get(id);
          if (!b || b.s < sc) best.set(id, { s: sc, st: c[0], kind: c[2], e: e });
        });
      });
      if (!best.size) { unknown.push(raw); return; }
      if (cands.length && cands.every(function (c) { return c[2] === 'fuzzy'; })) fuzzyTerms.push(ti);
      best.forEach(function (b, id) {
        var a = acc.get(id);
        if (!a) { a = { id: id, score: 0, n: 0, stems: {}, tr: null, best: {} }; acc.set(id, a); }
        a.score += b.s; a.n++; a.stems[b.st] = 1; a.best[ti] = b.st;
        // every candidate present in this document is worth highlighting, not only the best one
        cands.forEach(function (c) { if (idx.get(c[0]).has(id)) a.stems[c[0]] = 1; });
        if ((b.e[3] & TR_FLAG) && b.e[2] >= 0) {
          var textual = b.e[3] & ~TR_FLAG, w2 = idf(b.st) * (textual ? 1 : 3);    // prefer a word that is only in the video
          if (!a.tr || a.tr.w < w2) a.tr = { w: w2, t: b.e[2], st: b.st, only: !textual };
        }
      });
    });
    var res = Array.from(acc.values());
    // "ep 45", "#45", "45"
    var m = folded.match(/^(ep(?:isodio)?\.?\s*|#\s*)?(\d{1,3})$/);
    if (m && m[1]) {
      var only = res.filter(function (a) { return docs[a.id].k === 'e' && docs[a.id].n === +m[2]; });
      docs.forEach(function (d, id) { if (!only.length && d.k === 'e' && d.n === +m[2]) only.push({ id: id, score: 1000, n: 1, stems: {}, tr: null, best: {} }); });
      if (only.length) return { res: only, corrected: [], unknown: [], terms: terms };
    }
    if (m) docs.forEach(function (d, id) {
      if (d.k === 'e' && d.n === +m[2]) {
        var a = acc.get(id);
        if (!a) { a = { id: id, score: 0, n: terms.length, stems: {}, tr: null, best: {} }; res.push(a); }
        a.score += 1000; a.n = Math.max(a.n, terms.length);
      }
    });
    if (toks.length > 1) {                       // the words in this order, small words included: "club to club"
      var phrases = [toks];
      Object.keys(alts).forEach(function (i) {            // each reading of a mistyped small word
        phrases = [].concat.apply([], phrases.map(function (p) { return alts[i].map(function (sw) { var c = p.slice(); c[i] = sw; return c; }); }));
      });
      phrases = phrases.map(function (p) { return p.join(' '); });
      function has(text) { return phrases.some(function (p) { return text.indexOf(p) >= 0; }); }
      res.forEach(function (a) {
        var d = docs[a.id];
        if (has(d.ft.replace(/[^a-z0-9]+/g, ' ')) || (d.g && has(fold(d.g)))) a.score *= 4;
        else if (a.n === terms.length) {
          if (d.fx === undefined) d.fx = fold((d.x || '') + ' ' + (d.ax || '') + ' ' + (d.s || '')).replace(/[^a-z0-9]+/g, ' ');
          if (has(d.fx)) a.score *= 3;
        }
      });
    }
    res.sort(function (a, b) { return b.n - a.n || b.score - a.score; });
    // keep the documents matching the most words; widen only when that leaves very few
    if (res.length) {
      var top = res[0].n, keep = res.filter(function (a) { return a.n === top; });
      if (keep.length < 5 && top > 1) keep = res.filter(function (a) { return a.n >= top - 1; });
      // drop the long tail of loose matches (a related word, once, deep in a text)
      var ref = keep[0].score > 900 ? (keep[1] ? keep[1].score : 0) : keep[0].score;
      res = keep.filter(function (a, i) { return i < 5 || a.score >= ref * 0.12; });
    }
    var corrected = res.length ? fuzzyTerms.filter(function (ti) { return res[0].best[ti]; }).map(function (ti) { return [terms[ti], res[0].best[ti]]; }) : [];
    return { res: res, corrected: corrected, unknown: unknown, terms: terms };
  }

  // ---------------------------------------------------------------- rendering
  var TOKEN = /[0-9A-Za-z\u00C0-\u024F]+/g;
  function hits(text, stems) {
    var out = [], m; TOKEN.lastIndex = 0;
    while ((m = TOKEN.exec(text))) {
      var f = fold(m[0]); if (f.length < 2) continue;
      var st = stem(f);
      if (stems[st] || stems[f]) out.push([m.index, m.index + m[0].length, st]);
    }
    return out;
  }
  function mark(text, stems) {
    var h = hits(text, stems), out = '', pos = 0;
    h.forEach(function (x) { out += esc(text.slice(pos, x[0])) + '<mark>' + esc(text.slice(x[0], x[1])) + '</mark>'; pos = x[1]; });
    return out + esc(text.slice(pos));
  }
  function snippet(text, stems, width) {
    var h = hits(text, stems);
    if (!h.length) return null;
    var best = 0, bestScore = -1;
    for (var i = 0; i < h.length; i++) {           // window starting at hit i: count distinct words inside it
      var seen = {}, n = 0, total = 0;
      for (var j = i; j < h.length && h[j][1] - h[i][0] <= width; j++) { total++; if (!seen[h[j][2]]) { seen[h[j][2]] = 1; n++; } }
      var sc = n * 100 + Math.min(total, 9);
      if (sc > bestScore) { bestScore = sc; best = i; }
    }
    var start = Math.max(0, h[best][0] - 60), end = Math.min(text.length, start + width + 60);
    var nl = text.lastIndexOf('\n', h[best][0]);     // do not run across paragraphs before the hit
    if (nl >= start) start = nl + 1;
    else if (start > 0) { var sp = text.indexOf(' ', start); if (sp >= 0 && sp < h[best][0]) start = sp + 1; }
    if (end < text.length) { var sp2 = text.lastIndexOf(' ', end); if (sp2 > h[best][1]) end = sp2; }
    var piece = text.slice(start, end).replace(/\s*\n\s*/g, ' · ');
    return (start > 0 ? '… ' : '') + mark(piece, stems) + (end < text.length ? ' …' : '');
  }
  function clock(t) { var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60; return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (s < 10 ? '0' : '') + s; }

  function card(a) {
    var d = docs[a.id], st = a.stems, snip = null, src = '';
    [['x', ''], ['ax', "Dall'articolo"], ['b', 'Dalla biografia']].some(function (f) {
      if (!d[f[0]]) return false;
      snip = snippet(d[f[0]], st, 190); src = f[1];
      return !!snip;
    });
    if (!snip && d.s) snip = mark(d.s, st);
    if (!snip && d.x) snip = esc(d.x.slice(0, 170).replace(/\s*\n\s*/g, ' · ')) + (d.x.length > 170 ? ' …' : '');
    var meta = d.k === 'e'
      ? '<span class="num">' + (d.n ? 'Ep. ' + d.n : 'Intro') + '</span>' + (d.c ? '<span class="cat">' + mark(d.c, st) + '</span>' : '') + (d.l ? '<span>' + mark(d.l, st) + '</span>' : '')
      : '<span class="num">Articolo</span><span>' + esc(d.d || '') + '</span>';
    var more = [];
    if (a.tr) more.push('<a class="sres-tr" href="' + d.u + '#t=' + a.tr.t + '">▶ Nel video a ' + clock(a.tr.t) + ': «' + esc(surface.get(a.tr.st) || a.tr.st) + '»</a>');
    if (d.a) more.push('<a href="' + d.a + '">Leggi l’articolo</a>');
    return '<li class="sres" data-k="' + d.k + '">' +
      '<a class="sres-img" href="' + d.u + '" tabindex="-1" aria-hidden="true">' + (d.im ? '<img src="' + d.im + '" alt="" loading="lazy" decoding="async" width="480" height="270">' : '') + '</a>' +
      '<div class="sres-text"><div class="meta">' + meta + '</div>' +
      '<h3><a class="sres-link" href="' + d.u + '">' + mark(d.t, st) + '</a></h3>' +
      (snip ? '<p class="sres-snip">' + (src ? '<span class="src">' + src + ' · </span>' : '') + snip + '</p>' : '') +
      (more.length ? '<p class="sres-more">' + more.join('<span aria-hidden="true"> · </span>') + '</p>' : '') +
      '</div></li>';
  }

  var kind = '', last = null, shown = 30, trackTimer = null;
  function render() {
    var q = input.value.trim();
    hintEl.hidden = !!q;
    if (!q) { listEl.innerHTML = ''; statusEl.textContent = ''; filtersEl.hidden = true; last = null; return; }
    if (!ready) { statusEl.textContent = 'Carico l’indice…'; return; }
    last = search(q);
    var all = last.res, ne = 0, na = 0;
    all.forEach(function (a) { if (docs[a.id].k === 'e') ne++; else na++; });
    var res = kind ? all.filter(function (a) { return docs[a.id].k === kind; }) : all;
    filtersEl.hidden = !all.length;
    filtersEl.innerHTML = [['', 'Tutto', all.length], ['e', 'Episodi', ne], ['a', 'Articoli', na]].map(function (f) {
      return '<a href="#" data-kind="' + f[0] + '" aria-pressed="' + (kind === f[0]) + '">' + f[1] + ' <small>' + f[2] + '</small></a>';
    }).join('');
    var msg = res.length ? res.length + (res.length === 1 ? ' risultato' : ' risultati') : 'Nessun risultato per «' + q + '»';
    if (last.corrected.length) msg += ' · cerco anche ' + last.corrected.map(function (c) { return '«' + (surface.get(c[1]) || c[1]) + '» per «' + c[0] + '»'; }).join(', ');
    if (res.length && last.unknown.length) msg += ' · senza «' + last.unknown.join('», «') + '»';
    if (!trReady) msg += ' · carico le parole dei video…';
    statusEl.textContent = msg;
    listEl.innerHTML = res.slice(0, shown).map(card).join('') +
      (res.length > shown ? '<li class="sres-all"><button type="button" id="smore" class="btn ghost">Mostra tutti i ' + res.length + ' risultati</button></li>' : '');
    if (!res.length) hintEl.hidden = false;
  }
  function sync() {
    var q = input.value.trim(), url = location.pathname + (q ? '?q=' + encodeURIComponent(q) + (kind ? '&t=' + kind : '') : '');
    history.replaceState(null, '', url);
    clearTimeout(trackTimer);
    if (q.length >= 3) trackTimer = setTimeout(function () {
      if (window.umami && last) try { window.umami.track('search', { q: q.toLowerCase(), results: last.res.length }); } catch (e) {}
    }, 2000);
  }

  var timer = null;
  input.addEventListener('input', function () { shown = 30; clearTimeout(timer); timer = setTimeout(function () { render(); sync(); }, 70); });
  document.getElementById('sform').addEventListener('submit', function (e) { e.preventDefault(); render(); sync(); if (window.matchMedia('(pointer:coarse)').matches) input.blur(); });
  filtersEl.addEventListener('click', function (e) {
    var a = e.target.closest('a[data-kind]'); if (!a) return;
    e.preventDefault(); kind = a.dataset.kind; shown = 30; render(); sync();
  });
  listEl.addEventListener('click', function (e) { if (e.target.id === 'smore') { shown = 1e9; render(); } });
  hintEl.addEventListener('click', function (e) {
    var a = e.target.closest('a[data-q]'); if (!a) return;
    e.preventDefault(); input.value = a.dataset.q; render(); sync(); input.focus();
  });
  document.addEventListener('keydown', function (e) {      // arrows walk the results, like a menu
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    var links = Array.prototype.slice.call(listEl.querySelectorAll('.sres-link')); if (!links.length) return;
    var i = links.indexOf(document.activeElement);
    if (document.activeElement !== input && i < 0) return;
    e.preventDefault();
    var next = e.key === 'ArrowDown' ? i + 1 : i - 1;
    if (next < 0) input.focus(); else if (next < links.length) links[next].focus();
  });

  var params = new URLSearchParams(location.search);
  input.value = params.get('q') || '';
  kind = params.get('t') === 'e' || params.get('t') === 'a' ? params.get('t') : '';
  render();
  if (!window.matchMedia('(pointer:coarse)').matches || !input.value) input.focus();

  fetch('/search.json').then(function (r) { return r.json(); }).then(function (data) {
    build(data);
    hintEl.innerHTML = '<span>Prova con</span>' + SUGGEST.filter(function (s) { return search(s).res.length; }).map(function (s) {
      return '<a href="#" data-q="' + esc(s) + '">' + esc(s) + '</a>';
    }).join('');
    render();
    return fetch('/search-tr.json').then(function (r) { return r.json(); }).then(function (tr) { addTranscripts(tr); render(); });
  }).catch(function () { statusEl.textContent = 'La ricerca non è disponibile in questo momento.'; });
})();
