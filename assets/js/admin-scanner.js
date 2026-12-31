/**
 * Paktolus Accessibility: site scanner (Tools > Accessibility Scan).
 * Loads each page in a hidden same-origin iframe, runs axe-core on the original markup,
 * then starts the DOM enhancement layer and runs axe-core again, and saves both results.
 */
(function () {
	'use strict';

	const C = window.PkA11yScan;
	if (!C) return;
	const t = C.i18n;
	const IMPACTS = ['critical', 'serious', 'moderate', 'minor'];
	const VIEWPORTS = { desktop: [1280, 900], mobile: [390, 844] };
	const SETTLE_MAX = 10000; // Longest time to wait for lazy content, per page.
	// Enhancer findings that describe the same problem as an axe-core rule (prefix match, for the same element).
	const NAME_IDS = ['control-name-missing', 'carousel-control-name', 'img-alt-empty-in-control', 'img-alt-missing'];
	const SAME_PROBLEM = {
		'image-alt': ['img-alt-missing'],
		'role-img-alt': ['role-img-name-missing'],
		'svg-img-alt': ['role-img-name-missing'],
		'area-alt': ['area-alt-missing'],
		'input-image-alt': ['input-image-alt-missing', 'control-name-missing'],
		'button-name': NAME_IDS,
		'link-name': NAME_IDS,
		'input-button-name': NAME_IDS,
		'aria-command-name': NAME_IDS,
		'aria-toggle-field-name': ['control-name-missing', 'field-label-missing'],
		'aria-input-field-name': ['control-name-missing', 'field-label-missing'],
		'label': ['field-label-missing', 'label-not-associated'],
		'select-name': ['field-label-missing', 'label-not-associated'],
		'frame-title': ['frame-title-missing'],
		'html-has-lang': ['html-lang-missing'],
		'aria-hidden-focus': ['aria-hidden-focusable'],
		'scrollable-region-focusable': ['scrollable-region-focusable'],
		'aria-required-attr': ['aria-checked-missing'],
		'aria-valid-attr-value': ['aria-expanded-invalid', 'aria-broken-reference-'],
	};
	const results = Object.assign({}, C.results || {});
	const urls = (C.urls || []).slice();
	let running = false;
	let stopRequested = false;

	const $ = (id) => document.getElementById(id);
	const statusEl = $('pk-scan-status');
	const rowsEl = $('pk-scan-url-rows');
	const resultsEl = $('pk-scan-results');
	const viewportEl = $('pk-scan-viewport');

	function fmt(s) {
		const args = Array.prototype.slice.call(arguments, 1);
		return String(s).replace(/%(\d)\$s/g, (m, i) => String(args[i - 1])).replace(/%s/g, () => String(args[0]));
	}
	function h(tag, attrs, children) {
		const el = document.createElement(tag);
		Object.keys(attrs || {}).forEach((k) => {
			const v = attrs[k];
			if (v === null || v === undefined || v === false) return;
			if (k === 'text') el.textContent = v;
			else if (k === 'class') el.className = v;
			else el.setAttribute(k, v === true ? '' : String(v));
		});
		(children || []).forEach((c) => { if (c) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
		return el;
	}
	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
	const say = (msg) => { statusEl.textContent = msg; };
	const viewport = () => (viewportEl.value === 'mobile' ? 'mobile' : 'desktop');
	const keyOf = (url, vp) => vp + '|' + url;
	const sum = (list) => (list || []).reduce((n, v) => n + v.count, 0);
	const current = (r) => (r.after || r.before || []);

	function isLocal(url) {
		try {
			const u = new URL(url, location.href);
			return u.host === location.host && /^https?:$/.test(u.protocol);
		} catch (e) { return false; }
	}

	/* ---------------- Scanning ---------------- */

	function redact(html) {
		return String(html || '')
			.replace(/\s(value|data-value)="[^"]*"/gi, ' $1="[redacted]"')
			.replace(/\s(href|src|action|srcset)="([^"?#]*)[?#][^"]*"/gi, ' $1="$2"')
			.replace(/(mailto|tel):[^"'\s>]+/gi, '$1:[redacted]')
			.slice(0, 300);
	}
	function compact(violations) {
		return violations.map((v) => ({
			id: v.id,
			impact: v.impact,
			help: v.help,
			helpUrl: v.helpUrl,
			tags: v.tags.filter((x) => /^wcag/.test(x)),
			count: v.nodes.length,
			nodes: v.nodes.slice(0, 10).map((n) => ({
				target: n.target.map((x) => (Array.isArray(x) ? x.join(' >>> ') : x)).join(' '),
				html: redact(n.html),
				why: whyOf(n),
			})),
		}));
	}
	// The reason axe-core gives for an element (most useful for checks it could not decide).
	function whyOf(n) {
		const c = [].concat(n.any || [], n.all || [], n.none || []).find((x) => x && x.message);
		return c ? String(c.message).slice(0, 300) : '';
	}
	// True if axe-core already reports this enhancer finding, so it is not counted twice.
	function inAxe(finding, violations, doc) {
		const el = finding.node || (finding.id === 'html-lang-missing' ? doc.documentElement : null);
		if (!el) return false;
		return violations.some((v) => (SAME_PROBLEM[v.id] || []).some((id) => finding.id.indexOf(id) === 0)
			&& v.nodes.some((n) => n.element && (n.element === el || (el.localName === 'img' && n.element.contains(el)))));
	}

	function loadFrame(url, vp) {
		return new Promise((resolve, reject) => {
			const size = VIEWPORTS[vp];
			const frame = h('iframe', { title: 'scan', 'aria-hidden': 'true', tabindex: '-1', class: 'pk-scan-frame' });
			frame.style.width = size[0] + 'px';
			frame.style.height = size[1] + 'px';
			const src = new URL(url, location.href);
			src.searchParams.set(C.scanParam, '1');
			const timer = setTimeout(() => { frame.remove(); reject(new Error(t.loadError)); }, 45000);
			frame.addEventListener('load', () => {
				clearTimeout(timer);
				try {
					if (!frame.contentDocument || !frame.contentDocument.body) throw new Error('blocked');
					resolve(frame);
				} catch (e) {
					frame.remove();
					reject(new Error(t.loadError));
				}
			}, { once: true });
			frame.src = src.toString();
			document.body.appendChild(frame);
		});
	}

	// HTTP status of the loaded page (browsers without responseStatus: ask the server again).
	async function statusOf(frame) {
		const nav = frame.contentWindow.performance.getEntriesByType('navigation')[0];
		if (nav && nav.responseStatus) return nav.responseStatus;
		const res = await fetch(frame.contentWindow.location.href, { credentials: 'same-origin' });
		return res.status;
	}
	// Address without the scan parameter, hash and trailing slash, to compare requested and loaded pages.
	function normalUrl(url) {
		const u = new URL(url, location.href);
		u.searchParams.delete(C.scanParam);
		u.searchParams.sort();
		let path = u.pathname;
		try { path = decodeURIComponent(path); } catch (e) { /* keep encoded */ }
		return u.origin + (path.replace(/\/+$/, '') || '/') + (u.searchParams.toString() ? '?' + u.searchParams.toString() : '');
	}
	// Never report on a login, error or other page under the name of the requested one.
	async function verifyPage(frame, entry) {
		const loaded = normalUrl(frame.contentWindow.location.href);
		if (loaded !== normalUrl(entry.url)) throw new Error(fmt(t.redirected, loaded));
		const status = await statusOf(frame);
		const expected = entry.type === '404' ? status === 404 : status >= 200 && status < 300;
		if (!expected) throw new Error(fmt(t.badStatus, status));
	}

	// Scroll through the page so lazy content loads, then wait until images, fonts and the DOM are quiet.
	async function settle(frame) {
		const win = frame.contentWindow;
		const doc = frame.contentDocument;
		const end = Date.now() + SETTLE_MAX;
		let lastChange = Date.now();
		const mo = new win.MutationObserver(() => { lastChange = Date.now(); });
		mo.observe(doc.documentElement, { childList: true, subtree: true });
		const go = (y) => win.scrollTo({ top: y, left: 0, behavior: 'instant' });
		// Only the part of the frame inside the admin window counts as visible to lazy loaders.
		const step = Math.max(200, Math.min(win.innerHeight, window.innerHeight) * 0.8);
		try {
			await sleep(500);
			for (let y = 0; y < doc.documentElement.scrollHeight && Date.now() < end - 3000; y += step) {
				go(y);
				await sleep(100);
			}
			// In a short admin window the bottom of the frame is off screen: move it into view for the end of the page.
			const hidden = frame.offsetHeight - window.innerHeight;
			if (hidden > 0) {
				go(doc.documentElement.scrollHeight);
				frame.style.top = -hidden + 'px';
				await sleep(300);
				frame.style.top = '';
			}
			go(0);
			const imagesReady = () => Array.from(doc.images).every((img) => img.complete || img.loading === 'lazy');
			const fontsReady = () => !doc.fonts || doc.fonts.status === 'loaded';
			while (Date.now() < end && !(Date.now() - lastChange >= 700 && imagesReady() && fontsReady())) await sleep(100);
		} finally {
			mo.disconnect();
			go(0);
		}
		await sleep(300);
	}

	function injectAxe(frame) {
		const win = frame.contentWindow;
		if (win.axe) return Promise.resolve(win.axe);
		return new Promise((resolve, reject) => {
			const s = frame.contentDocument.createElement('script');
			s.src = new URL(C.axeUrl, location.href).toString();
			s.onload = () => (win.axe ? resolve(win.axe) : reject(new Error(t.axeError)));
			s.onerror = () => reject(new Error(t.axeError));
			frame.contentDocument.head.appendChild(s);
		});
	}

	async function scanOne(entry, vp) {
		const result = { url: entry.url, label: entry.label, viewport: vp, before: [], after: null, incomplete: [], manual: [], fixed: 0, enhancer: false, mode: 'fix' };
		let frame = null;
		try {
			frame = await loadFrame(entry.url, vp);
			await verifyPage(frame, entry);
			await settle(frame);
			const axe = await injectAxe(frame);
			const doc = frame.contentDocument;
			const opts = { runOnly: { type: 'tag', values: C.tags }, resultTypes: ['violations', 'incomplete'], elementRef: true };
			let run = await axe.run(doc, opts);
			result.before = compact(run.violations);
			const AE = frame.contentWindow.AccessibilityEnhancer;
			if (AE) {
				result.enhancer = true;
				const siteConfig = frame.contentWindow.AccessibilityEnhancerConfig || {};
				result.mode = siteConfig.mode === 'audit' ? 'audit' : 'fix';
				// "Report only": visitors get the original markup, so there is no second measurement.
				if (result.mode === 'fix') {
					if (!AE.active) AE.init({ debug: false });
					await sleep(1000);
					run = await axe.run(doc, opts);
					result.after = compact(run.violations);
				}
				result.fixed = AE.changes().length;
				const pick = (i) => ({ id: i.id, severity: i.severity, message: i.message, element: i.element, snippet: i.snippet, recommendation: i.recommendation, wcag: i.wcag, applied: i.applied || '', review: !!i.review });
				result.fixes = AE.changes().map(pick);
				result.manual = AE.audit({ log: false }).issues.filter((i) => !i.fixed && !inAxe(i, run.violations, doc)).map((i) => ({
					id: i.id, severity: i.severity, message: i.message, element: i.element, snippet: i.snippet, recommendation: i.recommendation, wcag: i.wcag,
				}));
			}
			result.incomplete = compact(run.incomplete);
		} catch (e) {
			result.error = e && e.message ? e.message : t.loadError;
		} finally {
			if (frame) frame.remove();
		}
		return result;
	}

	async function save(result) {
		const body = new FormData();
		body.append('action', 'pk_a11y_scan_save');
		body.append('nonce', C.nonce);
		body.append('result', JSON.stringify(result));
		const res = await fetch(C.ajaxUrl, { method: 'POST', body: body, credentials: 'same-origin' });
		const json = await res.json().catch(() => null);
		if (!json || !json.success) throw new Error(t.saveError);
		results[json.data.key] = json.data.result;
	}

	async function runScan() {
		if (running) return;
		const selected = Array.from(rowsEl.querySelectorAll('input[type="checkbox"]:checked')).map((cb) => urls[Number(cb.value)]).filter(Boolean);
		if (!selected.length) { say(t.nothing); return; }
		running = true;
		stopRequested = false;
		setBusy(true);
		const vp = viewport();
		let done = 0;
		for (let i = 0; i < selected.length; i++) {
			if (stopRequested) break;
			say(fmt(t.scanning, i + 1, selected.length, selected[i].label || selected[i].url));
			const r = await scanOne(selected[i], vp);
			try { await save(r); } catch (e) { say(e.message); }
			done++;
			renderRows();
			renderResults();
		}
		running = false;
		setBusy(false);
		say(stopRequested ? t.stopped : fmt(t.done, done));
	}

	function setBusy(busy) {
		$('pk-scan-start').disabled = busy;
		$('pk-scan-stop').disabled = !busy;
		$('pk-scan-clear').disabled = busy;
		resultsEl.setAttribute('aria-busy', String(busy));
	}

	/* ---------------- Rendering ---------------- */

	function badge(impact, text) {
		return h('span', { class: 'pk-badge pk-' + impact, text: text || t[impact] || impact });
	}
	function wcagOf(tags) {
		return (tags || []).map((x) => {
			const m = /^wcag(\d)(\d)(\d+)$/.exec(x);
			return m ? m[1] + '.' + m[2] + '.' + m[3] : '';
		}).filter(Boolean).join(', ');
	}
	const axeLeft = (r) => (r.axe ? current(r) : []);
	// Remaining problems of a page: axe-core violations (full scan) + enhancer findings, as one list.
	function remaining(r) {
		const list = axeLeft(r).map((v) => ({ key: 'axe:' + v.id, severity: v.impact, title: v.help, wcag: wcagOf(v.tags), count: v.count, helpUrl: v.helpUrl, nodes: v.nodes, rec: '' }));
		(r.manual || []).forEach((m) => list.push({ key: 'pk:' + m.id, severity: m.severity, title: m.message, wcag: (m.wcag || []).join(', '), count: 1, helpUrl: '', nodes: [{ html: m.snippet || m.element, target: m.element }], rec: m.recommendation }));
		return list;
	}
	// Checks axe-core could not decide (for example text over an image). Not counted as problems.
	const undecided = (r) => r.incomplete || [];
	const fmtDate = (ts) => new Date(ts * 1000).toLocaleString();
	const scanDate = (r) => (r.axe && r.axeAt) || r.scannedAt;
	// Last automatic update. Results saved by older versions kept it in scannedAt.
	const browsedDate = (r) => r.browsedAt || (r.axe && r.axeAt && r.scannedAt > r.axeAt ? r.scannedAt : 0);
	function dateText(r) {
		if (!r.axe) return (r.source === 'auto' ? t.sourceAuto : t.sourceScan) + ': ' + fmtDate(r.scannedAt);
		return t.sourceScan + ': ' + fmtDate(scanDate(r)) + (browsedDate(r) ? ' · ' + t.lastBrowsed + ': ' + fmtDate(browsedDate(r)) : '');
	}
	const lastErrorText = (r) => (r.lastError ? fmt(t.lastScanFailed, fmtDate(r.lastErrorAt), r.lastError) : '');
	function countsBy(list) {
		const c = { critical: 0, serious: 0, moderate: 0, minor: 0 };
		list.forEach((v) => { c[v.severity] = (c[v.severity] || 0) + v.count; });
		return c;
	}
	function lastResultCell(url) {
		const r = results[keyOf(url, viewport())];
		if (!r) return h('span', { class: 'pk-muted', text: t.notScanned });
		if (r.error) return h('span', { class: 'pk-error', text: r.error });
		const c = countsBy(remaining(r));
		const parts = [badge('ok', fmt(t.nFixed, (r.fixes || []).length))];
		IMPACTS.filter((i) => c[i]).forEach((i) => parts.push(badge(i, t[i] + ' ' + c[i])));
		if (sum(undecided(r))) parts.push(badge('minor', fmt(t.nCheck, sum(undecided(r)))));
		if (r.lastError) parts.push(h('br'), h('span', { class: 'pk-error', text: lastErrorText(r) }));
		return h('span', {}, parts);
	}

	function renderRows() {
		const checked = new Set(Array.from(rowsEl.querySelectorAll('input:checked')).map((cb) => cb.value));
		const first = !rowsEl.children.length;
		rowsEl.textContent = '';
		urls.forEach((u, i) => {
			const id = 'pk-scan-url-' + i;
			const cb = h('input', { type: 'checkbox', id: id, value: String(i) });
			cb.checked = first || checked.has(String(i));
			rowsEl.appendChild(h('tr', {}, [
				h('th', { scope: 'row', class: 'check-column' }, [cb]),
				h('td', {}, [h('label', { for: id, text: u.label || u.url }), h('br'), h('a', { href: u.url, target: '_blank', rel: 'noopener', class: 'pk-url', text: u.url })]),
				h('td', { text: u.type || '' }),
				h('td', {}, [lastResultCell(u.url)]),
			]));
		});
	}

	function table(caption, head, rows) {
		return h('table', { class: 'widefat striped pk-agg' }, [
			h('caption', { class: 'screen-reader-text', text: caption }),
			h('thead', {}, [h('tr', {}, head.map((x) => h('th', { scope: 'col', text: x })))]),
			h('tbody', {}, rows),
		]);
	}

	function renderResults() {
		resultsEl.textContent = '';
		const vp = viewport();
		const list = Object.keys(results).map((k) => results[k]).filter((r) => r.viewport === vp && !r.error);
		const errors = Object.keys(results).map((k) => results[k]).filter((r) => r.viewport === vp && r.error);
		if (!list.length && !errors.length) { resultsEl.appendChild(h('p', { class: 'pk-muted', text: t.noResults })); return; }

		const fixes = [];
		list.forEach((r) => (r.fixes || []).forEach((f) => fixes.push({ r: r, f: f })));
		const left = [];
		list.forEach((r) => remaining(r).forEach((v) => left.push({ r: r, v: v })));
		const cards = [
			[t.pagesScanned, list.length],
			[t.autoFixed, fixes.length],
			[t.toReview, fixes.filter((x) => x.f.review).length],
			[t.needsWork, left.reduce((n, x) => n + x.v.count, 0)],
			[t.checkTitle, list.reduce((n, r) => n + sum(undecided(r)), 0)],
		];
		resultsEl.appendChild(h('ul', { class: 'pk-cards' }, cards.map((c) => h('li', { class: 'pk-card' }, [h('span', { class: 'pk-card-num', text: String(c[1]) }), h('span', { text: c[0] })]))));

		// 1. Fixed automatically, grouped by type.
		resultsEl.appendChild(h('h2', { text: t.fixedTitle }));
		resultsEl.appendChild(h('p', { class: 'pk-muted', text: t.fixedIntro }));
		const fg = {};
		fixes.forEach((x) => {
			const g = fg[x.f.id] || (fg[x.f.id] = { f: x.f, count: 0, pages: new Set(), review: 0, examples: [] });
			g.count++;
			g.pages.add(x.r.url);
			if (x.f.review) g.review++;
			if (x.f.applied && g.examples.length < 3 && g.examples.indexOf(x.f.applied) === -1) g.examples.push(x.f.applied);
		});
		const fRows = Object.keys(fg).map((k) => fg[k]).sort((a, b) => b.count - a.count).map((g) => h('tr', {}, [
			h('td', {}, [h('strong', { text: g.f.message })].concat(g.examples.length ? [h('br'), h('small', { class: 'pk-muted', text: t.example + ': ' + g.examples.join(' · ') })] : [])),
			h('td', { text: (g.f.wcag || []).join(', ') }),
			h('td', { text: String(g.pages.size) }),
			h('td', { text: String(g.count) }),
			h('td', {}, [g.review ? badge('moderate', fmt(t.nReview, g.review)) : badge('ok', t.applied)]),
		]));
		resultsEl.appendChild(fRows.length ? table(t.fixedTitle, [t.rule, t.wcag, t.pages, t.elements, t.status], fRows) : h('p', { text: '—' }));

		// 2. Still needs a fix in theme or content, grouped by problem.
		resultsEl.appendChild(h('h2', { text: t.manualHead }));
		resultsEl.appendChild(h('p', { class: 'pk-muted', text: t.manualIntro }));
		const mg = {};
		left.forEach((x) => {
			const g = mg[x.v.key] || (mg[x.v.key] = { v: x.v, count: 0, pages: new Set() });
			g.count += x.v.count;
			g.pages.add(x.r.url);
		});
		const mRows = Object.keys(mg).map((k) => mg[k]).sort((a, b) => IMPACTS.indexOf(a.v.severity) - IMPACTS.indexOf(b.v.severity) || b.count - a.count).map((g) => h('tr', {}, [
			h('td', {}, [h('strong', { text: g.v.title }), g.v.rec ? h('span', { class: 'pk-rec', text: t.recommendation + ': ' + g.v.rec }) : null, g.v.helpUrl ? h('a', { href: g.v.helpUrl, target: '_blank', rel: 'noopener', text: t.learnMore }) : null]),
			h('td', {}, [badge(g.v.severity)]),
			h('td', { text: g.v.wcag }),
			h('td', { text: String(g.pages.size) }),
			h('td', { text: String(g.count) }),
		]));
		resultsEl.appendChild(mRows.length ? table(t.manualHead, [t.rule, t.impact, t.wcag, t.pages, t.elements], mRows) : h('p', { text: t.noViolations }));

		// 3. Checks axe-core could not decide.
		const cg = {};
		list.forEach((r) => undecided(r).forEach((v) => {
			const g = cg[v.id] || (cg[v.id] = { v: v, count: 0, pages: new Set() });
			g.count += v.count;
			g.pages.add(r.url);
		}));
		const cRows = Object.keys(cg).map((k) => cg[k]).sort((a, b) => b.count - a.count).map((g) => h('tr', {}, [
			h('td', {}, [h('strong', { text: g.v.help }), ' ', g.v.helpUrl ? h('a', { href: g.v.helpUrl, target: '_blank', rel: 'noopener', text: t.learnMore }) : null]),
			h('td', { text: wcagOf(g.v.tags) }),
			h('td', { text: String(g.pages.size) }),
			h('td', { text: String(g.count) }),
		]));
		if (cRows.length) {
			resultsEl.appendChild(h('h2', { text: t.checkTitle }));
			resultsEl.appendChild(h('p', { class: 'pk-muted', text: t.checkIntro }));
			resultsEl.appendChild(table(t.checkTitle, [t.rule, t.wcag, t.pages, t.elements], cRows));
		}

		resultsEl.appendChild(h('h2', { text: t.byPage }));
		list.concat(errors).sort((a, b) => remaining(b).length - remaining(a).length).forEach((r) => resultsEl.appendChild(pageDetails(r)));
	}

	function pageDetails(r) {
		const left = r.error ? [] : remaining(r);
		const c = countsBy(left);
		const summary = h('summary', {}, [
			h('strong', { text: r.label || r.url }), ' ',
			r.error ? h('span', { class: 'pk-error', text: r.error })
				: h('span', {}, [badge('ok', fmt(t.nFixed, (r.fixes || []).length))].concat(IMPACTS.filter((i) => c[i]).map((i) => badge(i, t[i] + ' ' + c[i])))),
			h('span', { class: 'pk-muted', text: ' · ' + dateText(r) }),
		]);
		const body = h('div', { class: 'pk-detail' }, [h('p', {}, [h('a', { href: r.url, target: '_blank', rel: 'noopener', text: r.url })])]);
		if (!r.error) {
			if (r.lastError) body.appendChild(h('p', { class: 'pk-error', text: lastErrorText(r) }));
			if (r.mode === 'audit') body.appendChild(h('p', { class: 'pk-muted', text: t.reportOnly }));
			if (!r.enhancer) body.appendChild(h('p', { class: 'pk-muted', text: t.enhancerOff }));
			if (!r.axe) body.appendChild(h('p', { class: 'pk-muted', text: t.noAxeYet }));
			if ((r.fixes || []).length) {
				body.appendChild(h('h3', { text: t.fixedTitle }));
				body.appendChild(h('ul', { class: 'pk-manual' }, r.fixes.map((f) => h('li', {}, [
					f.review ? badge('moderate', t.review) : badge('ok', t.applied), ' ', h('span', { text: f.message }),
					f.applied ? h('span', { class: 'pk-rec', text: t.added + ': ' + f.applied }) : null,
					f.snippet || f.element ? h('code', { text: f.snippet || f.element }) : null,
				]))));
			}
			if (left.length) {
				body.appendChild(h('h3', { text: t.manualHead }));
				left.forEach((v) => body.appendChild(h('div', { class: 'pk-violation' }, [
					h('h4', {}, [badge(v.severity), ' ', v.title]),
					h('p', { class: 'pk-muted' }, [(v.wcag ? 'WCAG ' + v.wcag + ' · ' : '') + v.count + ' ', v.helpUrl ? h('a', { href: v.helpUrl, target: '_blank', rel: 'noopener', text: t.learnMore }) : null]),
					v.rec ? h('p', { class: 'pk-rec', text: t.recommendation + ': ' + v.rec }) : null,
					h('details', {}, [
						h('summary', { text: t.affected + ' (' + v.count + ')' }),
						h('ul', {}, (v.nodes || []).map((n) => h('li', {}, [h('code', { text: n.html }), h('br'), h('small', { class: 'pk-muted', text: n.target })]))),
					]),
				])));
			} else {
				body.appendChild(h('p', { text: t.noViolations }));
			}
			if (undecided(r).length) {
				body.appendChild(h('h3', { text: t.checkTitle }));
				undecided(r).forEach((v) => body.appendChild(h('details', {}, [
					h('summary', { text: v.help + ' (' + v.count + ')' }),
					h('ul', { class: 'pk-manual' }, (v.nodes || []).map((n) => h('li', {}, [n.why ? h('span', { class: 'pk-rec', text: n.why }) : null, h('code', { text: n.html }), h('small', { class: 'pk-muted', text: n.target })]))),
				])));
			}
		}
		return h('details', { class: 'pk-page' }, [summary, body]);
	}

	/* ---------------- Export / clear / add ---------------- */

	function exportCsv() {
		const rows = [['url', 'viewport', 'scanned_at', 'rule', 'impact', 'wcag', 'elements_original', 'elements_now', 'status', 'help', 'help_url']];
		Object.keys(results).forEach((k) => {
			const r = results[k];
			if (r.error) { rows.push([r.url, r.viewport, new Date(r.scannedAt * 1000).toISOString(), 'scan-error', '', '', '', '', r.error, '', '']); return; }
			const when = new Date(scanDate(r) * 1000).toISOString();
			const ids = {};
			(r.before || []).concat(current(r)).forEach((v) => { ids[v.id] = v; });
			Object.keys(ids).forEach((id) => {
				const b = (r.before || []).find((v) => v.id === id);
				const n = current(r).find((v) => v.id === id);
				const v = ids[id];
				rows.push([r.url, r.viewport, when, id, v.impact, wcagOf(v.tags), b ? b.count : 0, n ? n.count : 0, n ? 'needs fix' : 'fixed by enhancement layer', v.help, v.helpUrl]);
			});
			undecided(r).forEach((v) => rows.push([r.url, r.viewport, when, v.id, v.impact, wcagOf(v.tags), '', v.count, 'needs manual check', v.help, v.helpUrl]));
			(r.fixes || []).forEach((m) => rows.push([r.url, r.viewport, when, m.id, m.severity, (m.wcag || []).join(' '), '', '', m.review ? 'fixed automatically - review' : 'fixed automatically', m.message + (m.applied ? ' | ' + m.applied : ''), '']));
			(r.manual || []).forEach((m) => rows.push([r.url, r.viewport, when, m.id, m.severity, (m.wcag || []).join(' '), '', '', 'manual', m.message, '']));
		});
		// Prefix cells that spreadsheets would treat as formulas.
		const cell = (v) => { let s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
		const csv = '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
		const a = h('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), download: 'accessibility-scan-' + new Date().toISOString().slice(0, 10) + '.csv' });
		document.body.appendChild(a);
		a.click();
		setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
	}

	async function clearResults() {
		if (!window.confirm(t.confirmClear)) return;
		const body = new FormData();
		body.append('action', 'pk_a11y_scan_clear');
		body.append('nonce', C.nonce);
		const res = await fetch(C.ajaxUrl, { method: 'POST', body: body, credentials: 'same-origin' });
		const json = await res.json().catch(() => null);
		if (!json || !json.success) { say(t.saveError); return; }
		Object.keys(results).forEach((k) => delete results[k]);
		renderRows();
		renderResults();
		say(t.cleared);
	}

	$('pk-scan-add').addEventListener('submit', (e) => {
		e.preventDefault();
		const input = $('pk-scan-url');
		const val = input.value.trim();
		if (!val || !isLocal(val)) { say(t.invalidUrl); input.focus(); return; }
		const url = new URL(val, location.href).toString();
		if (!urls.some((u) => u.url === url)) urls.push({ url: url, label: url, type: '' });
		renderRows();
		const cb = rowsEl.querySelector('input[value="' + urls.findIndex((u) => u.url === url) + '"]');
		if (cb) cb.checked = true;
		input.value = '';
	});
	$('pk-scan-all').addEventListener('change', (e) => {
		rowsEl.querySelectorAll('input[type="checkbox"]').forEach((cb) => { cb.checked = e.target.checked; });
	});
	$('pk-scan-start').addEventListener('click', runScan);
	$('pk-scan-stop').addEventListener('click', () => { stopRequested = true; });
	$('pk-scan-export').addEventListener('click', exportCsv);
	$('pk-scan-clear').addEventListener('click', clearResults);
	viewportEl.addEventListener('change', () => { renderRows(); renderResults(); });

	renderRows();
	renderResults();
})();
