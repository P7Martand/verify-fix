// probe-element.js - ONE function expression. Paste into a page as `(<this file>)({testId:'x'})`.
// Input: {testId?, text?, css?, frame?, scrollTo?:{selector, to:'end'|'start'|'next'|number, axis?:'y'|'x'}}.
// Returns JSON, sync. Open shadow roots are searched. Scrollers with zero width/height or display:none are ignored
// (the gate ignores them too). 'next' advances one clientHeight (clientWidth for axis x).
(function (opts) {
  opts = opts || {};
  var doc = document, win = window, frameSel = opts.frame || null;
  var MAX_SCAN = 20000, MAX_TEXT_HITS = 200, MAX_SCROLLERS = 60;
  var query = { testId: opts.testId || null, text: opts.text || null, css: opts.css || null };
  var qerr = (opts.testId || opts.text || opts.css) ? null : 'no_query';
  if (frameSel) {
    var fr = doc.querySelector(frameSel), fdoc = null;
    try { fdoc = fr && fr.contentDocument; } catch (e) { fdoc = null; }
    if (!fdoc) return { found: false, count: 0, frame: frameSel, query: query, error: 'frame_inaccessible:' + frameSel, unreachable: 'cross_origin' };
    doc = fdoc; win = fr.contentWindow;
  }
  var cs = function (el) { return win.getComputedStyle(el); };
  var esc = function (s) { return String(s).replace(/["\\]/g, '\\$&'); };
  var up = function (n) { return n.parentElement || (n.getRootNode && n.getRootNode().host) || null; };
  var visible = function (el) {
    var r = el.getBoundingClientRect(), s = cs(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  var selOf = function (el) {
    if (el === doc.documentElement) return 'html';
    var t = el.getAttribute('data-test-id');
    if (t) return '[data-test-id="' + esc(t) + '"]';
    if (el.id) return '#' + (win.CSS && win.CSS.escape ? win.CSS.escape(el.id) : el.id);
    var parts = [], n = el;
    while (n && n.nodeType === 1 && n !== doc.body && parts.length < 4) {
      if (n !== el && (n.getAttribute('data-test-id') || n.id)) { parts.unshift(selOf(n)); return parts.join(' > '); }
      var i = 1, p = n.previousElementSibling;
      while (p) { if (p.tagName === n.tagName) i++; p = p.previousElementSibling; }
      parts.unshift(n.tagName.toLowerCase() + ':nth-of-type(' + i + ')');
      n = n.parentElement;
    }
    return 'body > ' + parts.join(' > ');
  };
  var axisOf = function (el) {
    if (!visible(el)) return null;
    var s = cs(el), y = /(auto|scroll|overlay)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 1,
      x = /(auto|scroll|overlay)/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 1;
    return y && x ? 'both' : y ? 'y' : x ? 'x' : null;
  };
  var VIRT = '[data-virtuoso-scroller], .ReactVirtualized__Grid';
  var virtOf = function (s) {
    if (s.matches(VIRT) || s.querySelector(VIRT)) return true;
    var kids = s; while (kids.children.length === 1) kids = kids.children[0]; // unwrap spacer/wrapper divs
    var sum = 0; Array.prototype.forEach.call(kids.children, function (c) { sum += c.getBoundingClientRect().height; });
    var rows = Array.prototype.slice.call(s.querySelectorAll('[data-index]')).map(function (r) { return +r.getAttribute('data-index'); }).sort(function (a, b) { return a - b; });
    return (rows.length > 1 && rows[rows.length - 1] - rows[0] + 1 > rows.length) || s.scrollHeight > 3 * sum;
  };
  var ancInfo = function (el, axis) {
    var s = cs(el);
    return { selector: selOf(el), axis: axis, scrollTop: el.scrollTop, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, overflowY: s.overflowY,
      scrollLeft: el.scrollLeft, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, overflowX: s.overflowX, virtualized: virtOf(el) };
  };

  // optional pre-scroll (one call per ancestor/axis/step)
  var scrolled = null;
  if (opts.scrollTo) {
    var st = opts.scrollTo, ax = st.axis === 'x' ? 'x' : 'y';
    var sn = st.selector === 'html' ? doc.scrollingElement : doc.querySelector(st.selector);
    if (sn) {
      var size = ax === 'x' ? sn.clientWidth : sn.clientHeight, full = ax === 'x' ? sn.scrollWidth : sn.scrollHeight, cur = ax === 'x' ? sn.scrollLeft : sn.scrollTop;
      var tgt = st.to === 'end' ? full : st.to === 'start' ? 0 : st.to === 'next' ? cur + size : Number(st.to);
      if (ax === 'x') sn.scrollLeft = tgt; else sn.scrollTop = tgt;
      scrolled = { selector: st.selector, axis: ax, scrollTop: sn.scrollTop, scrollLeft: sn.scrollLeft };
    } else scrolled = { selector: st.selector, axis: ax, error: 'not_found' };
  }

  // every element, descending into open shadow roots
  var roots = [doc], all = [], scanTrunc = false;
  for (var ri = 0; ri < roots.length && !scanTrunc; ri++) {
    var els = roots[ri].querySelectorAll('*');
    for (var ei = 0; ei < els.length; ei++) {
      if (all.length >= MAX_SCAN) { scanTrunc = true; break; }
      all.push(els[ei]);
      if (els[ei].shadowRoot) roots.push(els[ei].shadowRoot);
    }
  }
  var textTruncated = scanTrunc;
  var matches = [];
  if (opts.testId) matches = all.filter(function (e) { return e.getAttribute('data-test-id') === String(opts.testId); });
  else if (opts.css) roots.forEach(function (r) { try { matches = matches.concat(Array.prototype.slice.call(r.querySelectorAll(opts.css))); } catch (e) { qerr = 'bad_selector'; } });
  else if (opts.text) {
    var want = String(opts.text).trim(), low = want.toLowerCase();
    var cand = all.filter(function (e) { return !/^(SCRIPT|STYLE|NOSCRIPT|HEAD|TITLE|META|LINK)$/.test(e.tagName); });
    var deepest = function (pred) {
      var hit = [];
      for (var i = 0; i < cand.length; i++) {
        if (pred((cand[i].textContent || '').trim())) { hit.push(cand[i]); if (hit.length >= MAX_TEXT_HITS) { textTruncated = true; break; } }
      }
      return hit.filter(function (e) { return !hit.some(function (o) { return o !== e && e.contains(o); }); });
    };
    matches = deepest(function (t) { return t === want; });
    if (!matches.length) matches = deepest(function (t) { return t.toLowerCase().indexOf(low) >= 0; });
  }
  var el = matches.filter(visible)[0] || matches[0] || null;

  var busySel = '[aria-busy=true], [role=progressbar], [data-test-id*=loader], [data-test-id*=spinner], [class*=skeleton]';
  var out = {
    found: !!el, count: matches.length, frame: frameSel, query: query, visible: false, inViewport: false, disabled: false, rect: null,
    scrollableAncestors: [], virtualized: false, hiddenBy: [], scrollersTruncated: false, textTruncated: textTruncated,
    // the app's own full-page loader (prophecy-frontend frontend/core/src/data/rest/autorizedFetch.ts:27), checked in the top document
    pageBusy: doc.readyState !== 'complete' || !!document.querySelector('[data="prophecy-logo-loader"]') ||
      all.some(function (e) { return e.matches(busySel) && visible(e); })
  };
  if (scrolled) out.scrolled = scrolled;
  if (qerr) out.error = qerr;

  // scrollers: the element's ancestors, or (not found) every scroller on the page
  var anc = [];
  if (el) { for (var a = up(el); a; a = up(a)) { var ax1 = axisOf(a); if (ax1) anc.push([a, ax1]); } }
  else {
    all.forEach(function (e) { var x = axisOf(e); if (x) anc.push([e, x]); });
    if (anc.length > MAX_SCROLLERS) { out.scrollersTruncated = true; anc = anc.slice(0, MAX_SCROLLERS); }
  }
  out.scrollableAncestors = anc.map(function (p) { return ancInfo(p[0], p[1]); });
  out.virtualized = out.scrollableAncestors.some(function (a) { return a.virtualized; });

  if (el) {
    var r = el.getBoundingClientRect();
    out.visible = visible(el);
    out.rect = { x: r.x, y: r.y, width: r.width, height: r.height };
    var inside = function (b) { return r.y < b.bottom && r.y + r.height > b.top && r.x < b.right && r.x + r.width > b.left; };
    out.inViewport = out.visible && inside({ top: 0, left: 0, bottom: win.innerHeight, right: win.innerWidth }) &&
      anc.every(function (p) { return p[0] === doc.documentElement || inside(p[0].getBoundingClientRect()); });
    out.disabled = !!(el.disabled || el.closest('[disabled], [aria-disabled=true]'));
    for (var n = el; n && n.nodeType === 1; n = up(n)) {
      var s = cs(n), sel = selOf(n);
      if (s.display === 'none') out.hiddenBy.push({ kind: 'display_none', selector: sel });
      if (n.getAttribute('aria-expanded') === 'false') out.hiddenBy.push({ kind: 'collapsed', selector: sel });
      else if (n.id && doc.querySelector('[aria-expanded=false][aria-controls="' + esc(n.id) + '"]')) out.hiddenBy.push({ kind: 'collapsed', selector: sel });
      if (n.tagName === 'DETAILS' && !n.open && n !== el) out.hiddenBy.push({ kind: 'collapsed', selector: sel });
      if (n.getAttribute('role') === 'tabpanel' && (n.hidden || n.getAttribute('aria-hidden') === 'true')) out.hiddenBy.push({ kind: 'inactive_tab', selector: sel });
      if (!out.visible && /^(menu|listbox)$/.test(n.getAttribute('role') || '')) out.hiddenBy.push({ kind: 'overflow_menu', selector: sel });
    }
  } else {
    all.forEach(function (e) {
      if (e.tagName === 'IFRAME') out.hiddenBy.push({ kind: 'iframe', selector: selOf(e) });
      else if (e.tagName.indexOf('-') > 0 && !e.shadowRoot && !e.children.length && visible(e)) out.hiddenBy.push({ kind: 'shadow_root', selector: selOf(e) });
    });
  }
  return out;
})
