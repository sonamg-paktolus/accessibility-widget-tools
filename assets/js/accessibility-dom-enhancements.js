/*!
 * Accessibility DOM Enhancements v1.0.0 (Paktolus)
 * Universal, theme- and plugin-independent accessibility enhancement and audit layer.
 * License: GPL-2.0-or-later
 *
 * Public API: window.AccessibilityEnhancer
 *   .init(config)       Apply safe fixes and start runtime enhancements. Idempotent.
 *   .audit(options)     Read-only diagnostics. Returns { summary, issues }. Never changes the DOM.
 *   .refresh(root)      Re-process a subtree (for custom loaders that bypass normal DOM insertion).
 *   .destroy()          Undo every DOM change and remove every listener made by this script.
 *   .changes()          Fixes that were applied.
 *   .issues()           Everything found so far (fixed + needs manual work + learned at runtime).
 *
 * Opt-out: add data-a11y-skip to any element (whole subtree) or data-a11y-skip="forms dialogs"
 * to skip specific modules; or pass selectors in config.exclude.
 *
 * Note: running this script does not make a site WCAG-conformant. It removes common barriers
 * and reports what must be fixed in the source HTML/PHP/CSS.
 */
(function (window, document) {
	'use strict';

	if (window.AccessibilityEnhancer && window.AccessibilityEnhancer.version) return;

	const VERSION = '1.0.0';
	const OWN = 'data-a11y-enhancer';   // Marks nodes this script created.
	const SKIP = 'data-a11y-skip';      // Opt-out attribute.

	const DEFAULTS = {
		autoInit: true,
		mode: 'fix',              // 'fix' = apply safe fixes + report; 'audit' = report only, never touch the DOM.
		debug: false,             // Log the audit report and internal warnings to the console.
		modules: {
			names: true, images: true, interactive: true, keyboard: true, navigation: true, forms: true,
			dialogs: true, tabs: true, carousels: true, focus: true, dynamic: true,
		},
		exclude: ['#pk-a11y-root'], // Subtrees never inspected or changed (existing accessibility widget by default).
		skipLink: true,           // Add a "Skip to main content" link when the page has none.
		newWindowWarning: false,  // Append hidden "(opens in a new tab)" to target=_blank links.
		fixPositiveTabindex: false,
		focusIndicator: false,    // Inject a :focus-visible outline (changes design; off by default).
		focusNotObscured: true,   // Scroll focused elements out from under sticky headers/footers.
		focusRecovery: true,      // Move focus to new content when the focused element is removed.
		carouselPauseOnFocus: true,
		carouselFocusManagement: true,
		carouselArrowNames: true,
		announceSlides: true,
		closePattern: '\\b(close|dismiss)\\b|^\\s*[×✕✖✗xX]\\s*$',
		// Derive missing labels from evidence already in the page (icon names, link destinations,
		// field names, nearby headings). Every generated value is marked for review in the report.
		autoLabels: true,
		focusColor: '#1a56db',
		lang: '',                 // Fallback for a missing <html lang>.
		siteName: '',             // Used for logo images linking to the home page.
		report: null,             // { url, nonce } to send findings to the WordPress admin report.
		i18n: {
			skipLink: 'Skip to main content',
			newWindow: '(opens in a new tab)',
			slide: 'Slide %1$s of %2$s',
			prevSlide: 'Previous slide',
			nextSlide: 'Next slide',
			embedded: 'Embedded content',
			embeddedFrom: 'Embedded content from %s',
			navMain: 'Main',
			navFooter: 'Footer',
			navSidebar: 'Sidebar',
			navSecondary: 'Secondary',
			navBreadcrumb: 'Breadcrumb',
			navPagination: 'Pagination',
			labels: {
				search: 'Search', menu: 'Menu', close: 'Close', cart: 'Cart', account: 'Account', wishlist: 'Wishlist', share: 'Share',
				play: 'Play', pause: 'Pause', next: 'Next', previous: 'Previous', top: 'Back to top', phone: 'Call', email: 'Email',
				home: 'Home', print: 'Print', download: 'Download', filter: 'Filter', settings: 'Settings', expand: 'Expand',
				collapse: 'Collapse', edit: 'Edit', delete: 'Delete', info: 'More information', help: 'Help', location: 'Location',
				language: 'Language', mute: 'Mute', volume: 'Volume', fullscreen: 'Full screen', zoom: 'Zoom', login: 'Log in',
				logout: 'Log out', notification: 'Notifications', chat: 'Chat', calendar: 'Calendar', video: 'Video',
				more: 'More options', rss: 'RSS feed', refresh: 'Refresh', sort: 'Sort', grid: 'Grid view', compare: 'Compare',
				submit: 'Submit', youtubeVideo: 'YouTube video', vimeoVideo: 'Vimeo video', map: 'Map',
			},
		},
	};

	const NATIVE_SEL = 'a[href], area[href], button, input, select, textarea, summary, details, option, iframe, audio[controls], video[controls]';
	const FOCUSABLE_SEL = 'a[href], area[href], button, input:not([type="hidden"]), select, textarea, summary, iframe, audio[controls], video[controls], [contenteditable]:not([contenteditable="false"]), [tabindex]';
	const INTERACTIVE_SEL = NATIVE_SEL + ', label, [tabindex], [contenteditable]:not([contenteditable="false"]), [role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="switch"], [role="tab"], [role="menuitem"], [role="option"], [role="slider"], [role="combobox"], [role="textbox"]';
	const FIELD_SEL = 'input:not([type="hidden"]):not([type="submit"]):not([type="reset"]):not([type="button"]):not([type="image"]), select, textarea, [role="textbox"], [role="combobox"], [role="listbox"], [role="spinbutton"], [role="slider"], [role="searchbox"]';
	const SR_ONLY = 'position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;clip-path:inset(50%)!important;white-space:nowrap!important;border:0!important;';
	const NAME_FROM_CONTENT = /^(button|link|tab|menuitem|menuitemcheckbox|menuitemradio|option|treeitem|cell|gridcell|columnheader|rowheader|heading|switch|checkbox|radio|tooltip|row)$/;

	/* =====================================================================
	 * Core: state, config, change journal
	 * ===================================================================== */
	let cfg = null;
	let active = false;
	let runMode = 'audit';
	let excludeSel = '';
	let closeRe = null;
	let journal = [];            // { el, name, prev } for every attribute we touched.
	let owned = new WeakMap();   // el -> Set(attribute names we own).
	let created = [];            // Nodes we inserted.
	let listeners = [];
	let observers = [];
	let timers = new Set();
	let liveIssues = [];
	let runtimeIssues = [];
	let sink = null;
	let reported = new WeakMap();
	let reportedKeys = new Set();
	let uid = 0;

	function isPlain(o) { return o && typeof o === 'object' && !Array.isArray(o); }
	function merge(target) {
		for (let i = 1; i < arguments.length; i++) {
			const src = arguments[i];
			if (!isPlain(src)) continue;
			Object.keys(src).forEach((k) => {
				if (isPlain(src[k]) && isPlain(target[k])) merge(target[k], src[k]);
				else target[k] = Array.isArray(src[k]) ? src[k].slice() : src[k];
			});
		}
		return target;
	}
	const clone = (o) => JSON.parse(JSON.stringify(o));
	const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
	const modOn = (key) => !cfg || !cfg.modules || cfg.modules[key] !== false;

	function warn() {
		if (cfg && cfg.debug && window.console) console.warn.apply(console, ['[A11y Enhancer]'].concat(Array.from(arguments)));
	}
	function safe(fn) {
		return function () { try { return fn.apply(this, arguments); } catch (e) { warn(e); } };
	}
	function later(fn, ms) {
		const id = setTimeout(() => { timers.delete(id); if (active) safe(fn)(); }, ms || 0);
		timers.add(id);
		return id;
	}
	function on(target, type, fn, opts) {
		const wrapped = safe(fn);
		target.addEventListener(type, wrapped, opts);
		listeners.push([target, type, wrapped, opts]);
	}
	function $$(root, sel) {
		const scope = root && root.querySelectorAll ? root : document;
		const list = Array.from(scope.querySelectorAll(sel));
		if (root && root.nodeType === 1 && root.matches(sel)) list.unshift(root);
		return list;
	}

	function excluded(el, mod) {
		if (!el || el.nodeType !== 1) return true;
		if (el.closest('[' + OWN + ']')) return true;
		const skip = el.closest('[' + SKIP + ']');
		if (skip) {
			const v = norm(skip.getAttribute(SKIP)).toLowerCase();
			if (!v || v === 'true' || v === 'all' || (mod && v.split(/[\s,]+/).indexOf(mod) !== -1)) return true;
		}
		if (excludeSel) { try { if (el.closest(excludeSel)) return true; } catch (e) { /* invalid selector filtered at init */ } }
		return false;
	}

	function own(el, name) { let s = owned.get(el); if (!s) owned.set(el, (s = new Set())); s.add(name); }
	function isOwned(el, name) { const s = owned.get(el); return !!s && s.has(name); }
	function setAttr(el, name, value) {
		value = String(value);
		if (el.getAttribute(name) === value) return false;
		if (!isOwned(el, name)) { journal.push({ el: el, name: name, prev: el.getAttribute(name) }); own(el, name); }
		el.setAttribute(name, value);
		return true;
	}
	function addAttr(el, name, value) { return el.hasAttribute(name) ? false : setAttr(el, name, value); }
	function restoreAttr(el, name) {
		if (!isOwned(el, name)) return;
		for (let i = journal.length - 1; i >= 0; i--) {
			const j = journal[i];
			if (j.el === el && j.name === name) {
				journal.splice(i, 1);
				if (j.prev === null) el.removeAttribute(name); else el.setAttribute(name, j.prev);
				break;
			}
		}
		owned.get(el).delete(name);
	}
	function addToken(el, name, token) {
		const list = norm(el.getAttribute(name)).split(' ').filter(Boolean);
		if (list.indexOf(token) !== -1) return false;
		list.push(token);
		return setAttr(el, name, list.join(' '));
	}
	function ensureId(el, prefix) {
		if (el.id) return el.id;
		let id;
		do { id = 'a11y-' + prefix + '-' + (++uid); } while (document.getElementById(id));
		setAttr(el, 'id', id);
		return id;
	}
	function insertNode(node, parent, before) {
		node.setAttribute(OWN, node.getAttribute(OWN) || '');
		parent.insertBefore(node, before || null);
		created.push(node);
		return node;
	}

	/* =====================================================================
	 * DOM helpers: visibility, focusability, roles
	 * ===================================================================== */
	function isVisible(el) {
		if (!el || !el.isConnected) return false;
		if (el.checkVisibility) return el.checkVisibility({ visibilityProperty: true, checkVisibilityCSS: true });
		if (!el.getClientRects().length) return false;
		return getComputedStyle(el).visibility !== 'hidden';
	}
	// Stricter: also treats collapsed (0 height), fully transparent and off-canvas content as hidden.
	function isShown(el) {
		if (!isVisible(el)) return false;
		if (el.closest('[aria-hidden="true"], [inert]')) return false;
		const r = el.getBoundingClientRect();
		if (r.width < 1 || r.height < 1) return false;
		if (r.right <= 0 || r.left >= window.innerWidth) return false;
		return parseFloat(getComputedStyle(el).opacity) > 0.05;
	}
	const hiddenFromAT = (el) => !!el.closest('[aria-hidden="true"], [inert], template');
	const isNative = (el) => el.matches(NATIVE_SEL);
	function tabbables(container) {
		return Array.from(container.querySelectorAll(FOCUSABLE_SEL)).filter((el) =>
			el.tabIndex >= 0 && !el.disabled && !el.closest('[inert]') && isVisible(el));
	}
	function implicitRole(el) {
		const t = el.localName;
		if (t === 'a' || t === 'area') return el.hasAttribute('href') ? 'link' : '';
		if (t === 'button' || t === 'summary') return 'button';
		if (t === 'input') {
			const ty = (el.getAttribute('type') || 'text').toLowerCase();
			return ({ button: 'button', submit: 'button', reset: 'button', image: 'button', checkbox: 'checkbox', radio: 'radio', range: 'slider', number: 'spinbutton', search: 'searchbox' })[ty] || 'textbox';
		}
		if (t === 'select') return (el.multiple || el.size > 1) ? 'listbox' : 'combobox';
		if (t === 'textarea') return 'textbox';
		if (t === 'img') return el.getAttribute('alt') === '' ? 'presentation' : 'img';
		if (/^h[1-6]$/.test(t)) return 'heading';
		return ({ nav: 'navigation', main: 'main', dialog: 'dialog', ul: 'list', ol: 'list', li: 'listitem' })[t] || '';
	}
	function roleOf(el) { return norm(el.getAttribute('role')).split(' ')[0].toLowerCase() || implicitRole(el); }
	function idRefs(el, attr) {
		return norm(el.getAttribute(attr)).split(' ').filter(Boolean).map((id) => document.getElementById(id)).filter(Boolean);
	}

	/* =====================================================================
	 * Module 1: Accessible name detection (simplified accname 1.2)
	 * ===================================================================== */
	function subtreeText(node, skipNode) {
		let out = '';
		node.childNodes.forEach((c) => {
			if (c === skipNode) return;
			if (c.nodeType === 3) { out += c.nodeValue; return; }
			if (c.nodeType !== 1) return;
			if (c.getAttribute('aria-hidden') === 'true' || c.hidden || /^(script|style|template|noscript)$/.test(c.localName)) return;
			if (getComputedStyle(c).display === 'none') return;
			const al = norm(c.getAttribute('aria-label'));
			if (al && c.localName !== 'svg') { out += ' ' + al + ' '; return; }
			if (c.localName === 'img' || c.localName === 'area' || (c.localName === 'input' && c.type === 'image')) { out += ' ' + (c.getAttribute('alt') || '') + ' '; return; }
			if (c.localName === 'svg') {
				const t = c.querySelector('title');
				out += ' ' + (al || (t ? t.textContent : '')) + ' ';
				return;
			}
			if (/^(input|select|textarea)$/.test(c.localName)) return; // Never read field values.
			out += ' ' + subtreeText(c, skipNode) + ' ';
		});
		return out;
	}
	function accessibleName(el) {
		const res = (name, source) => ({ name: norm(name), source: source });
		if (el.hasAttribute('aria-labelledby')) {
			const t = norm(idRefs(el, 'aria-labelledby').map((r) => norm(r.getAttribute('aria-label')) || (r.localName === 'img' ? r.getAttribute('alt') : subtreeText(r))).join(' '));
			if (t) return res(t, 'aria-labelledby');
		}
		const al = norm(el.getAttribute('aria-label'));
		if (al) return res(al, 'aria-label');
		const tag = el.localName;
		if (tag === 'input') {
			const type = (el.getAttribute('type') || 'text').toLowerCase();
			if (type === 'image' && norm(el.getAttribute('alt'))) return res(el.getAttribute('alt'), 'alt');
			if (/^(submit|reset|button)$/.test(type)) {
				const v = norm(el.getAttribute('value')) || (type === 'submit' ? 'Submit' : type === 'reset' ? 'Reset' : '');
				if (v) return res(v, 'value');
			}
		}
		if (/^(input|select|textarea|meter|progress|output)$/.test(tag) && el.labels && el.labels.length) {
			const t = norm(Array.from(el.labels).map((l) => subtreeText(l)).join(' '));
			if (t) return res(t, 'label');
		}
		if ((tag === 'img' || tag === 'area') && norm(el.getAttribute('alt'))) return res(el.getAttribute('alt'), 'alt');
		if (tag === 'fieldset') { const lg = el.querySelector(':scope > legend'); if (lg && norm(lg.textContent)) return res(lg.textContent, 'legend'); }
		if (tag === 'figure') { const fc = el.querySelector(':scope > figcaption'); if (fc && norm(fc.textContent)) return res(fc.textContent, 'figcaption'); }
		if (tag === 'svg') { const t = el.querySelector(':scope > title'); if (t && norm(t.textContent)) return res(t.textContent, 'title-element'); }
		const role = roleOf(el);
		if (NAME_FROM_CONTENT.test(role) || tag === 'a' || tag === 'button' || tag === 'summary') {
			const t = norm(subtreeText(el));
			if (t) return res(t, 'content');
		}
		if (norm(el.getAttribute('title'))) return res(el.getAttribute('title'), 'title');
		if ((tag === 'input' || tag === 'textarea') && norm(el.getAttribute('placeholder'))) return res(el.getAttribute('placeholder'), 'placeholder');
		return res('', '');
	}

	/* =====================================================================
	 * Diagnostics core: issue records, selectors, redacted snippets
	 * ===================================================================== */
	function redactUrl(v) {
		if (/^(mailto|tel|sms):/i.test(v)) return v.split(':')[0] + ':[redacted]';
		return v.replace(/[?#].*$/, '');
	}
	function selectorOf(el) {
		const parts = [];
		let n = el;
		for (let depth = 0; n && n.nodeType === 1 && depth < 5; depth++) {
			let s = n.localName;
			if (n.id && !isOwned(n, 'id') && /^[A-Za-z][\w-]*$/.test(n.id)) { parts.unshift(s + '#' + n.id); break; }
			const p = n.parentElement;
			if (p) {
				const same = Array.from(p.children).filter((c) => c.localName === n.localName);
				if (same.length > 1) s += ':nth-of-type(' + (same.indexOf(n) + 1) + ')';
			}
			parts.unshift(s);
			n = p;
		}
		return parts.join(' > ');
	}
	// Start tag only, built from attributes (no clone, so no network requests). Values and URL queries are redacted.
	function snippetOf(el) {
		let html = '<' + el.localName;
		Array.from(el.attributes).forEach((a) => {
			if (/^(value|data-value|autocomplete-value)$/i.test(a.name) || a.name === OWN) return;
			let v = a.value;
			if (/^(href|src|action|srcset|data-src|poster|formaction)$/i.test(a.name)) v = redactUrl(v);
			if (v.length > 60) v = v.slice(0, 57) + '...';
			html += ' ' + a.name + (v === '' ? '' : '="' + v.replace(/"/g, '&quot;') + '"');
		});
		html += '>';
		return html.length > 220 ? html.slice(0, 217) + '...' : html;
	}
	function issue(mod, el, id, severity, wcag, message, fix, recommendation) {
		const isEl = !!(el && el.nodeType === 1);
		if (isEl) {
			let s = reported.get(el);
			if (!s) reported.set(el, (s = new Set()));
			if (s.has(id)) return null;
			s.add(id);
		} else {
			const key = id + '|' + String(el);
			if (reportedKeys.has(key)) return null;
			reportedKeys.add(key);
		}
		const rec = {
			id: id, module: mod, severity: severity, wcag: wcag || [], message: message,
			element: isEl ? selectorOf(el) : String(el || ''), snippet: isEl ? snippetOf(el) : '',
			autoFixable: typeof fix === 'function', fixed: false, recommendation: recommendation || '',
		};
		Object.defineProperty(rec, 'node', { value: isEl ? el : null, enumerable: false });
		if (rec.autoFixable && runMode === 'fix') {
			try {
				const r = fix();
				rec.fixed = r !== false;
				// Fixes may describe what they did: { applied: 'aria-label="Search"', review: true }.
				if (r && typeof r === 'object') { rec.applied = r.applied || ''; rec.review = !!r.review; }
				if (rec.fixed && isEl) addMark(el, rec.applied ? rec.applied.split('=')[0] : id);
			} catch (e) { warn(e); }
		}
		(sink || liveIssues).push(rec);
		return rec;
	}
	// Issues discovered from behaviour at runtime (e.g. a toggle that never updates aria-expanded).
	function learned() {
		const prev = sink;
		sink = runtimeIssues;
		const r = issue.apply(null, arguments);
		sink = prev;
		return r;
	}

	/* =====================================================================
	 * Live announcer (status messages, WCAG 4.1.3)
	 * ===================================================================== */
	const live = { polite: null, assertive: null };
	function ensureLive() {
		['polite', 'assertive'].forEach((k) => {
			if (live[k] && live[k].isConnected) return;
			const r = document.createElement('div');
			r.setAttribute(OWN, 'live');
			r.setAttribute('aria-live', k);
			r.setAttribute('aria-atomic', 'true');
			r.style.cssText = SR_ONLY;
			live[k] = insertNode(r, document.body);
		});
	}
	function announce(text, urgent) {
		text = norm(text);
		if (!active || !text) return;
		ensureLive();
		const r = live[urgent ? 'assertive' : 'polite'];
		r.textContent = '';
		later(() => { r.textContent = text; }, 100);
	}
	function fmt(s) { const args = Array.prototype.slice.call(arguments, 1); return String(s).replace(/%(\d)\$s/g, (m, i) => String(args[i - 1])).replace(/%s/g, () => String(args[0])); }

	/* =====================================================================
	 * Module 2: Interactive element detection (roles, ARIA validity)
	 * ===================================================================== */
	let activation = new WeakSet(); // Elements whose keyboard support we added (we added their tabindex).
	let spaceDown = null;
	const COMPOSITE = '[role="menu"], [role="menubar"], [role="toolbar"], [role="listbox"], [role="tree"], [role="grid"], [role="radiogroup"], [role="tablist"], [aria-activedescendant]';

	const interactive = {
		scan(root, isDoc) {
			$$(root, '[role]').forEach((el) => {
				if (excluded(el, 'interactive') || hiddenFromAT(el)) return;
				const role = roleOf(el);
				if (/^(button|link|checkbox|switch)$/.test(role) && !isNative(el)) {
					if (!el.hasAttribute('tabindex') && el.getAttribute('aria-disabled') !== 'true' && !el.closest(COMPOSITE) && isVisible(el)) {
						issue('interactive', el, 'role-not-focusable', 'serious', ['2.1.1', '4.1.2'],
							'Element has role="' + role + '" but cannot be reached with the keyboard.',
							() => { setAttr(el, 'tabindex', '0'); activation.add(el); },
							'Use a native <button> or <a href> instead of a ' + el.localName + ' with role="' + role + '".');
					}
					if ((role === 'checkbox' || role === 'switch') && !el.hasAttribute('aria-checked')) {
						issue('interactive', el, 'aria-checked-missing', 'serious', ['4.1.2'], 'Custom ' + role + ' does not expose its checked state.', null,
							'Add aria-checked="true|false" and update it when the state changes, or use <input type="checkbox">.');
					}
				}
				if (isNative(el) && norm(el.getAttribute('role')) === implicitRole(el) && role) {
					issue('interactive', el, 'redundant-role', 'minor', ['4.1.2'], 'Redundant role="' + role + '" on a native element.', null, 'Remove the role attribute.');
				}
				if ((role === 'presentation' || role === 'none') && el.matches(FOCUSABLE_SEL) && el.tabIndex >= 0) {
					issue('interactive', el, 'presentational-focusable', 'serious', ['4.1.2'], 'Focusable element has role="' + role + '", so its role is lost.', null, 'Remove the role or make the element non-focusable.');
				}
			});
			$$(root, '[onclick]').forEach((el) => {
				if (excluded(el, 'interactive') || isNative(el) || el.hasAttribute('role') || el.matches('label, body, html')) return;
				issue('interactive', el, 'clickable-not-semantic', 'serious', ['2.1.1', '4.1.2'],
					'Element has a click handler but is not a button or link, so keyboard and screen reader users cannot operate it.', null,
					'Replace with <button type="button"> (actions) or <a href> (navigation).');
			});
			$$(root, '[aria-expanded]').forEach((el) => {
				if (excluded(el, 'interactive')) return;
				const v = el.getAttribute('aria-expanded');
				if (['true', 'false', 'undefined'].indexOf(v) === -1) {
					issue('interactive', el, 'aria-expanded-invalid', 'serious', ['4.1.2'], 'aria-expanded has invalid value "' + v + '".', null, 'Use "true" or "false".');
				} else if (!isNative(el) && !el.hasAttribute('role')) {
					issue('interactive', el, 'aria-expanded-no-role', 'moderate', ['4.1.2'], 'aria-expanded is used on an element with no interactive role.', null, 'Put aria-expanded on the <button> that toggles the content.');
				}
			});
			$$(root, '[aria-labelledby], [aria-describedby], [aria-controls], [aria-owns], [aria-activedescendant]').forEach((el) => {
				if (excluded(el, 'interactive')) return;
				['aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-owns', 'aria-activedescendant'].forEach((attr) => {
					const ids = norm(el.getAttribute(attr)).split(' ').filter(Boolean);
					const missing = ids.filter((id) => !document.getElementById(id));
					if (missing.length) {
						issue('interactive', el, 'aria-broken-reference-' + attr, attr === 'aria-controls' ? 'minor' : 'moderate', ['1.3.1', '4.1.2'],
							attr + ' points to missing id(s): ' + missing.join(', ') + '.', null, 'Point ' + attr + ' at an element id that exists on the page.');
					}
				});
			});
			$$(root, '[aria-hidden="true"]').forEach((el) => {
				if (excluded(el, 'interactive')) return;
				const f = (el.matches(FOCUSABLE_SEL) ? [el] : []).concat(Array.from(el.querySelectorAll(FOCUSABLE_SEL)))
					.find((x) => x.tabIndex >= 0 && !x.disabled && !x.closest('[inert]') && isVisible(x));
				if (f) {
					issue('interactive', el, 'aria-hidden-focusable', 'serious', ['4.1.2', '1.3.1'],
						'Content hidden from screen readers (aria-hidden="true") contains focusable elements, so keyboard focus lands on "nothing".', null,
						'Remove aria-hidden, or also remove the content from the tab order (inert, or tabindex="-1" on its focusable elements).');
				}
			});
			if (isDoc && runMode === 'audit') this.pointerScan(root);
		},
		// Audit-only heuristic: something styled as clickable that keyboard users cannot reach.
		pointerScan(root) {
			const els = (root.nodeType === 1 ? root : document.body).querySelectorAll('div, span, li, img, svg, i, p, td, h1, h2, h3, h4, h5, h6');
			for (let i = 0; i < els.length && i < 4000; i++) {
				const el = els[i];
				if (el.hasAttribute('role') || el.tabIndex >= 0 || el.closest(INTERACTIVE_SEL) || el.querySelector(INTERACTIVE_SEL) || excluded(el, 'interactive')) continue;
				if (getComputedStyle(el).cursor !== 'pointer') continue;
				const p = el.parentElement;
				if (p && getComputedStyle(p).cursor === 'pointer') continue;
				if (!isVisible(el)) continue;
				issue('interactive', el, 'pointer-not-focusable', 'minor', ['2.1.1'],
					'Element looks clickable (pointer cursor) but cannot be reached with the keyboard. Verify whether it has a click action.', null,
					'If it does something on click, use a <button> or <a href>.');
			}
		},
		start() {
			on(document, 'keydown', this.onKeyDown);
			on(document, 'keyup', this.onKeyUp);
		},
		onKeyDown(e) {
			const el = e.target;
			if (!activation.has(el) || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
			const role = el.getAttribute('role');
			if (e.key === 'Enter' && (role === 'button' || role === 'link' || role === 'tab')) { e.preventDefault(); el.click(); }
			else if ((e.key === ' ' || e.key === 'Spacebar') && role !== 'link') { e.preventDefault(); spaceDown = el; }
		},
		onKeyUp(e) {
			if ((e.key === ' ' || e.key === 'Spacebar') && spaceDown && spaceDown === e.target) {
				const el = spaceDown;
				spaceDown = null;
				e.preventDefault();
				el.click();
			}
		},
	};

	/* =====================================================================
	 * Module 1b: Accessible names of controls (buttons, links, icons)
	 * ===================================================================== */
	/* ---------------------------------------------------------------------
	 * Label derivation (autoLabels). Used only when an element has no name at all.
	 * Sources, strongest first: link destination (social sites, email, phone, page slug),
	 * icon names in class/id/SVG <use>, the element it controls, nearby visible text, field name.
	 * --------------------------------------------------------------------- */
	const ICON_TOKENS = {
		search: 'search', magnify: 'search', magnifier: 'search', loupe: 'search', find: 'search',
		menu: 'menu', hamburger: 'menu', burger: 'menu', bars: 'menu', navicon: 'menu', offcanvas: 'menu',
		close: 'close', dismiss: 'close', times: 'close', xmark: 'close', cross: 'close',
		cart: 'cart', basket: 'cart', bag: 'cart', minicart: 'cart', shopping: 'cart',
		user: 'account', account: 'account', profile: 'account', avatar: 'account', myaccount: 'account',
		heart: 'wishlist', wishlist: 'wishlist', favorite: 'wishlist', favourite: 'wishlist',
		share: 'share', play: 'play', pause: 'pause', next: 'next', forward: 'next', prev: 'previous', previous: 'previous',
		totop: 'top', backtotop: 'top', scrolltop: 'top', gotop: 'top',
		phone: 'phone', mail: 'email', envelope: 'email', email: 'email', home: 'home', house: 'home',
		print: 'print', download: 'download', filter: 'filter', funnel: 'filter', settings: 'settings', cog: 'settings', gear: 'settings',
		plus: 'expand', expand: 'expand', minus: 'collapse', collapse: 'collapse', edit: 'edit', pencil: 'edit',
		trash: 'delete', delete: 'delete', info: 'info', help: 'help', question: 'help',
		location: 'location', marker: 'location', pin: 'location', globe: 'language', language: 'language', translate: 'language',
		mute: 'mute', volume: 'volume', fullscreen: 'fullscreen', zoom: 'zoom', login: 'login', signin: 'login', logout: 'logout', signout: 'logout',
		bell: 'notification', notification: 'notification', notifications: 'notification', chat: 'chat', comment: 'chat', comments: 'chat',
		calendar: 'calendar', video: 'video', ellipsis: 'more', kebab: 'more', rss: 'rss', feed: 'rss', refresh: 'refresh', sort: 'sort', grid: 'grid', compare: 'compare',
	};
	const SOCIAL = {
		'facebook.com': 'Facebook', 'fb.com': 'Facebook', 'twitter.com': 'Twitter', 'x.com': 'X', 'instagram.com': 'Instagram',
		'linkedin.com': 'LinkedIn', 'youtube.com': 'YouTube', 'youtu.be': 'YouTube', 'tiktok.com': 'TikTok', 'pinterest.com': 'Pinterest',
		'wa.me': 'WhatsApp', 'whatsapp.com': 'WhatsApp', 'github.com': 'GitHub', 'vimeo.com': 'Vimeo', 'threads.net': 'Threads',
		't.me': 'Telegram', 'telegram.me': 'Telegram', 'reddit.com': 'Reddit', 'tumblr.com': 'Tumblr', 'snapchat.com': 'Snapchat',
		'discord.gg': 'Discord', 'discord.com': 'Discord', 'medium.com': 'Medium', 'spotify.com': 'Spotify', 'flickr.com': 'Flickr',
		'behance.net': 'Behance', 'dribbble.com': 'Dribbble', 'yelp.com': 'Yelp', 'tripadvisor.com': 'Tripadvisor', 'bsky.app': 'Bluesky',
	};
	const lbl = (k) => (cfg && cfg.i18n && cfg.i18n.labels && cfg.i18n.labels[k]) || DEFAULTS.i18n.labels[k] || k;
	function humanize(s) {
		s = String(s || '').replace(/\[\]$/, '').replace(/[[\]]+/g, ' ').replace(/[-_+.]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
		return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : '';
	}
	function hostOf(url) {
		try { return new URL(url, location.href).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { return ''; }
	}
	function socialName(host) {
		for (const k in SOCIAL) { if (host === k || host.slice(-(k.length + 1)) === '.' + k) return SOCIAL[k]; }
		return '';
	}
	function nameFromHref(el, forImage) {
		const raw = el.getAttribute('href') || '';
		if (/^mailto:/i.test(raw)) return lbl('email');
		if (/^tel:/i.test(raw)) return lbl('phone') + ' ' + decodeURIComponent(raw.slice(4)).replace(/[^\d+()\s-]/g, '').trim();
		if (!raw || raw.charAt(0) === '#' || /^javascript:/i.test(raw)) return '';
		let u;
		try { u = new URL(raw, location.href); } catch (e) { return ''; }
		const host = u.hostname.replace(/^www\./, '').toLowerCase();
		const social = socialName(host);
		if (social) return social;
		if (u.origin === location.origin) {
			const segs = u.pathname.split('/').filter(Boolean);
			const homePath = (cfg.homePath || '/').replace(/\/+$/, '');
			if (!segs.length || u.pathname.replace(/\/+$/, '') === homePath) return forImage && cfg.siteName ? cfg.siteName : lbl('home');
			const last = decodeURIComponent(segs[segs.length - 1]).replace(/\.[a-z0-9]{2,5}$/i, '');
			if (/^\d+$/.test(last) || last.length < 3 || /^(index|page|p|amp)$/i.test(last)) return '';
			return humanize(last);
		}
		return host;
	}
	function iconKey(el) {
		const nodes = [el].concat(Array.from(el.querySelectorAll('*')).slice(0, 15));
		const toks = [];
		nodes.forEach((n) => {
			[n.getAttribute('class'), n.id, n.getAttribute('data-icon'), n.getAttribute('data-action'), n.getAttribute('name')].forEach((v) => {
				if (v) toks.push.apply(toks, String(v).toLowerCase().split(/[^a-z0-9]+/));
			});
			if (n.localName === 'use') toks.push.apply(toks, String(n.getAttribute('href') || n.getAttribute('xlink:href') || '').toLowerCase().split(/[^a-z0-9]+/));
		});
		const set = new Set(toks.filter(Boolean));
		if (['arrow', 'chevron', 'angle', 'caret'].some((w) => set.has(w))) {
			if (set.has('right')) return 'next';
			if (set.has('left')) return 'previous';
			if (set.has('up') && (set.has('top') || set.has('scroll'))) return 'top';
		}
		for (let i = 0; i < toks.length; i++) { if (ICON_TOKENS[toks[i]]) return ICON_TOKENS[toks[i]]; }
		return '';
	}
	// Returns { name, how } or null.
	function deriveControlName(el, forImage) {
		if (el.matches('a[href], area[href]')) {
			const raw = el.getAttribute('href') || '';
			if (/^(mailto|tel):/i.test(raw) || socialName(hostOf(raw))) return { name: nameFromHref(el, forImage), how: 'link destination' };
		}
		const key = iconKey(el);
		if (key) return { name: lbl(key), how: 'icon name' };
		const target = idRefs(el, 'aria-controls')[0];
		if (target) { const tn = accessibleName(target).name; if (tn) return { name: tn, how: 'controlled element' }; }
		if (el.matches('a[href], area[href]')) { const n = nameFromHref(el, forImage); if (n) return { name: n, how: 'link destination' }; }
		if (el.matches('button[type="submit"], input[type="submit"], button:not([type])') && el.form) {
			const search = el.form.matches('[role="search"]') || el.form.querySelector('input[type="search"], input[name="s"]');
			return { name: lbl(search ? 'search' : 'submit'), how: 'form' };
		}
		return null;
	}
	function deriveFieldName(f) {
		const ph = norm(f.getAttribute('placeholder'));
		if (ph) return { name: ph, how: 'placeholder' };
		const title = norm(f.getAttribute('title'));
		if (title) return { name: title, how: 'title' };
		let p = f.previousSibling;
		for (let i = 0; p && i < 4; i++, p = p.previousSibling) {
			if (p.nodeType === 1 && (p.matches(FIELD_SEL) || p.querySelector(FIELD_SEL))) break;
			const txt = norm(p.nodeType === 3 ? p.nodeValue : p.nodeType === 1 && getComputedStyle(p).display !== 'none' ? subtreeText(p) : '');
			if (txt && txt.length <= 80) return { name: txt.replace(/[:*]\s*$/, '').trim(), how: 'nearby text' };
			if (txt) break;
		}
		const parent = f.parentElement;
		if (parent && parent.querySelectorAll(FIELD_SEL).length === 1) {
			const txt = norm(subtreeText(parent, f));
			if (txt && txt.length <= 80) return { name: txt.replace(/[:*]\s*$/, '').trim(), how: 'nearby text' };
		}
		if (f.type === 'search' || f.getAttribute('name') === 's' || f.closest('[role="search"]')) return { name: lbl('search'), how: 'search field' };
		const nm = f.getAttribute('name') || f.id;
		if (nm && !/^\d+$/.test(nm) && !/^(input|field|text|textfield|form[-_]?field)[-_]?\d*$/i.test(nm) && !/^[a-f0-9]{8,}$/i.test(nm)) {
			const h = humanize(nm.replace(/^(wpforms|gform|nf|ff|input|field|form)[-_]/i, ''));
			if (h && /[a-z]{2}/i.test(h)) return { name: h, how: 'field name' };
		}
		return null;
	}
	const GENERIC_LINK = /^(read more|learn more|more|click here|here|continue reading|continue|details|view|view more|view details|see more|more info|more information|find out more|discover more|discover|explore|shop now|buy now|order now|get started|read|link|go|download|watch|listen)(\s*[»›→>….]*)?$/i;
	function contextHeading(a) {
		let c = a;
		for (let depth = 0; depth < 6 && c && c !== document.body; depth++) {
			c = c.parentElement;
			if (!c || c === document.body) break;
			const hs = Array.from(c.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]'))
				.filter((h) => !h.contains(a) && (h.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING) && norm(h.textContent));
			if (hs.length) return norm(hs[hs.length - 1].textContent).slice(0, 100);
		}
		return '';
	}
	function addMark(el, what) {
		if (el && el.nodeType === 1 && !el.hasAttribute(OWN)) addToken(el, 'data-a11y-fixed', String(what || 'fixed').replace(/\s+/g, '-'));
	}
	const autoOn = () => !!(cfg && cfg.autoLabels);

	const CONTROL_SEL = 'a[href], area[href], button, summary, input[type="image"], input[type="submit"], input[type="button"], input[type="reset"], [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="switch"], [role="checkbox"], [role="radio"], [role="option"], [role="treeitem"]';
	function reportedHas(el, id) { const s = reported.get(el); return !!s && s.has(id); }

	const names = {
		scan(root) {
			$$(root, CONTROL_SEL).forEach((el) => {
				if (excluded(el, 'names') || hiddenFromAT(el) || el.matches(FIELD_SEL)) return;
				if (reportedHas(el, 'carousel-control-name')) return;
				const res = accessibleName(el);
				const role = roleOf(el) || el.localName;
				if (!res.name) {
					const iconOnly = !norm(el.textContent) && el.querySelector('svg, img, i, span');
					// Images inside the control are named by the images module (alt), which also names the control.
					const img = el.querySelector('img:not([alt])');
					const derived = autoOn() && !img ? deriveControlName(el) : null;
					issue('names', el, 'control-name-missing', 'critical', ['4.1.2', '2.4.4'],
						'This ' + role + ' has no accessible name, so screen readers announce only "' + role + '".',
						derived && derived.name ? () => {
							setAttr(el, 'aria-label', derived.name);
							el.querySelectorAll('svg:not([aria-hidden])').forEach((svg) => setAttr(svg, 'aria-hidden', 'true'));
							return { applied: 'aria-label="' + derived.name + '" (from ' + derived.how + ')', review: true };
						} : null,
						iconOnly ? 'Icon-only control: add aria-label describing the action/destination (e.g. aria-label="Search"), or visually hidden text.'
							: 'Add visible text or an aria-label that describes its purpose.');
					return;
				}
				if (autoOn() && el.localName === 'a' && res.source === 'content' && GENERIC_LINK.test(res.name)) {
					const ctx = contextHeading(el);
					if (ctx && ctx.toLowerCase() !== res.name.toLowerCase()) {
						issue('names', el, 'link-purpose-generic', 'moderate', ['2.4.4'], 'Link text "' + res.name + '" does not say where it goes.',
							() => { const v = res.name.replace(/[\s»›→>….]+$/, '') + ': ' + ctx; setAttr(el, 'aria-label', v); return { applied: 'aria-label="' + v + '" (from nearby heading)', review: true }; },
							'Use descriptive link text, or add visually hidden text with the article/product name.');
					}
				}
				if (res.source === 'title') {
					issue('names', el, 'control-name-title-only', 'moderate', ['4.1.2'], 'Name comes only from the title attribute, which is unreliable for touch and keyboard users.', null, 'Use visible text or aria-label.');
				}
				if (res.source !== 'title') {
					el.querySelectorAll('svg').forEach((svg) => {
						if (svg.hasAttribute('aria-hidden') || svg.hasAttribute('role') || svg.hasAttribute('aria-label') || svg.hasAttribute('aria-labelledby') || svg.querySelector('title')) return;
						issue('names', svg, 'decorative-svg-exposed', 'minor', ['1.1.1'], 'Decorative SVG inside a named control is exposed to assistive technology.',
							() => { setAttr(svg, 'aria-hidden', 'true'); if (!svg.hasAttribute('focusable')) setAttr(svg, 'focusable', 'false'); },
							'Add aria-hidden="true" focusable="false" to decorative SVG icons.');
					});
				}
				if (res.source === 'aria-label' || res.source === 'aria-labelledby') {
					const words = (x) => norm(String(x).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' '));
					const visible = norm(subtreeText(el)).toLowerCase();
					if (visible.length > 1 && /[a-z0-9]/i.test(visible) && words(res.name).indexOf(words(visible)) === -1) {
						issue('names', el, 'label-in-name', 'moderate', ['2.5.3'],
							'Accessible name "' + res.name.slice(0, 60) + '" does not contain the visible label "' + visible.slice(0, 60) + '". Voice-control users say what they see.', null,
							'Start the aria-label with the visible text, or remove aria-label.');
					}
				}
				if (cfg && cfg.newWindowWarning && el.localName === 'a' && (el.getAttribute('target') || '').toLowerCase() === '_blank' && !/new (tab|window)/i.test(res.name)) {
					const canFix = res.source === 'content';
					issue('names', el, 'new-window-warning', 'minor', ['3.2.5'], 'Link opens a new tab without warning.',
						canFix ? () => {
							const s = document.createElement('span');
							s.style.cssText = SR_ONLY;
							s.textContent = ' ' + cfg.i18n.newWindow;
							insertNode(s, el);
						} : null,
						'Add "(opens in a new tab)" to the link text or aria-label.');
				}
			});
			$$(root, 'iframe').forEach((fr) => {
				if (excluded(fr, 'names') || hiddenFromAT(fr) || accessibleName(fr).name || fr.getAttribute('tabindex') === '-1') return;
				const src = fr.getAttribute('src') || fr.getAttribute('data-src') || '';
				const host = hostOf(src);
				let title = cfg.i18n.embedded;
				if (/(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/.test(host)) title = lbl('youtubeVideo');
				else if (/(^|\.)vimeo\.com$/.test(host)) title = lbl('vimeoVideo');
				else if (/google\.[a-z.]+$/.test(host) && /\/maps/.test(src)) title = lbl('map');
				else if (socialName(host)) title = socialName(host);
				else if (host && host !== location.hostname.replace(/^www\./, '')) title = fmt(cfg.i18n.embeddedFrom, host);
				issue('names', fr, 'frame-title-missing', 'serious', ['4.1.2', '2.4.1'], 'Embedded frame has no title.',
					autoOn() ? () => { setAttr(fr, 'title', title); return { applied: 'title="' + title + '"', review: true }; } : null,
					'Add a title attribute describing the embedded content.');
			});
			if (root === document.body && !norm(document.documentElement.getAttribute('lang'))) {
				issue('names', 'html', 'html-lang-missing', 'serious', ['3.1.1'], 'The page language is not set.',
					cfg.lang ? () => { setAttr(document.documentElement, 'lang', cfg.lang); return { applied: 'lang="' + cfg.lang + '"' }; } : null,
					'Add lang to the <html> element (WordPress: language_attributes() in header.php).');
			}
		},
	};

	/* =====================================================================
	 * Module 1c: Images (WCAG 1.1.1)
	 * ===================================================================== */
	const GENERIC_ALT = /^(image|img|photo|picture|pic|graphic|icon|logo|banner|thumbnail|thumb|placeholder|spacer|default|untitled|null|undefined|alt|image of|picture of)$/i;
	function looksLikeFilename(a) {
		return /\.(jpe?g|png|gif|webp|avif|svg|bmp|tiff?|heic)$/i.test(a)
			|| /^(img|image|dsc|dscn|dscf|pxl|screenshot|screen shot|photo|wp-image|untitled|unnamed)[\s_-]*\d+/i.test(a)
			|| (/^[\w-]+$/.test(a) && /[_-]/.test(a) && /\d{2,}/.test(a));
	}
	const images = {
		// Alt from evidence only: the destination of the link it is in, its title, or its figure caption.
		deriveAlt(img, ctl) {
			if (ctl) { const d = deriveControlName(ctl, true); if (d && d.name) return d; }
			const title = norm(img.getAttribute('title'));
			if (title && !looksLikeFilename(title)) return { name: title, how: 'title' };
			const fig = img.closest('figure');
			const cap = fig && fig.querySelector('figcaption');
			if (cap && norm(cap.textContent)) return { name: norm(cap.textContent).slice(0, 150), how: 'caption' };
			return null;
		},
		scan(root) {
			$$(root, 'img').forEach((img) => {
				if (excluded(img, 'images')) return;
				const alt = img.getAttribute('alt');
				const ctl = img.parentElement && img.parentElement.closest('a[href], button, [role="button"], [role="link"]');
				const ctlText = ctl ? norm(subtreeText(ctl, img)) : '';
				if (alt === null) {
					const role = (img.getAttribute('role') || '').toLowerCase();
					const tracker = (img.getAttribute('width') === '1' && img.getAttribute('height') === '1') || (img.complete && img.naturalWidth === 1 && img.naturalHeight === 1);
					if (hiddenFromAT(img) || role === 'presentation' || role === 'none' || tracker) {
						issue('images', img, 'img-alt-missing-decorative', 'minor', ['1.1.1'], 'Image already marked decorative/hidden but has no alt attribute.',
							() => setAttr(img, 'alt', ''), 'Add alt="".');
					} else if (ctl && (ctlText || norm(ctl.getAttribute('aria-label')))) {
						issue('images', img, 'img-alt-missing-redundant', 'moderate', ['1.1.1'], 'Image inside a link/button that already has text has no alt attribute (screen readers may read the file name).',
							() => setAttr(img, 'alt', ''), 'Add alt="" because the surrounding text already names the link/button.');
					} else {
						const derived = autoOn() ? this.deriveAlt(img, ctl) : null;
						issue('images', img, 'img-alt-missing', ctl ? 'critical' : 'serious', ['1.1.1'],
							ctl ? 'Linked image has no alt attribute, so the link has no name.' : 'Image has no alt attribute. Screen readers may announce the file name.',
							derived ? () => { setAttr(img, 'alt', derived.name); return { applied: 'alt="' + derived.name + '" (from ' + derived.how + ')', review: true }; } : null,
							ctl ? 'Add alt describing the link destination (e.g. alt="Home").' : 'Add meaningful alt text in the Media Library, or alt="" if purely decorative.');
					}
					return;
				}
				const a = norm(alt);
				if (!a) {
					if (ctl && !ctlText && !norm(ctl.getAttribute('aria-label')) && !ctl.hasAttribute('aria-labelledby')) {
						const derived = autoOn() ? this.deriveAlt(img, ctl) : null;
						issue('images', img, 'img-alt-empty-in-control', 'critical', ['1.1.1', '2.4.4'], 'The only content of this link/button is an image with empty alt, so it has no name.',
							derived ? () => { setAttr(img, 'alt', derived.name); return { applied: 'alt="' + derived.name + '" (from ' + derived.how + ')', review: true }; } : null,
							'Give the image alt text describing the destination/action.');
					}
					return;
				}
				if (looksLikeFilename(a)) {
					issue('images', img, 'img-alt-filename', 'moderate', ['1.1.1'], 'Alt text looks like a file name: "' + a.slice(0, 60) + '".', null, 'Describe the image content or purpose, or use alt="" if decorative.');
				} else if (GENERIC_ALT.test(a)) {
					// Next to text that already names the link (e.g. product card title), the image is redundant.
					const redundant = ctl && ctlText;
					// Image is the only content of a link: name it after the link destination instead (e.g. product page).
					const derived = !redundant && ctl && autoOn() ? deriveControlName(ctl, true) : null;
					issue('images', img, 'img-alt-generic', 'moderate', ['1.1.1'], 'Alt text is generic: "' + a + '".',
						redundant ? () => { setAttr(img, 'alt', ''); return { applied: 'alt="" (link text already describes it)' }; }
							: derived && derived.name ? () => { setAttr(img, 'alt', derived.name); return { applied: 'alt="' + derived.name + '" (from ' + derived.how + ')', review: true }; } : null,
						'Describe what the image shows or does.');
				} else if (ctl && ctlText && ctlText.toLowerCase() === a.toLowerCase()) {
					issue('images', img, 'img-alt-redundant', 'minor', ['1.1.1'], 'Alt text repeats the adjacent link text, so it is announced twice.',
						() => setAttr(img, 'alt', ''), 'Use alt="" when the image is next to text that says the same thing.');
				}
			});
			$$(root, '[role="img"]').forEach((el) => {
				if (excluded(el, 'images') || hiddenFromAT(el) || accessibleName(el).name) return;
				issue('images', el, 'role-img-name-missing', 'serious', ['1.1.1'], 'Element with role="img" has no accessible name.', null, 'Add aria-label, or aria-hidden="true" if decorative.');
			});
			$$(root, 'area[href]').forEach((el) => {
				if (excluded(el, 'images') || norm(el.getAttribute('alt')) || norm(el.getAttribute('aria-label'))) return;
				issue('images', el, 'area-alt-missing', 'serious', ['1.1.1', '2.4.4'], 'Image map area has no alt text.', null, 'Add alt text describing the link.');
			});
			$$(root, 'input[type="image"]').forEach((el) => {
				if (excluded(el, 'images') || accessibleName(el).name) return;
				issue('images', el, 'input-image-alt-missing', 'critical', ['1.1.1', '4.1.2'], 'Image button has no alt text.', null, 'Add alt describing the action (e.g. alt="Search").');
			});
		},
	};

	/* =====================================================================
	 * Module 3: Keyboard accessibility
	 * ===================================================================== */
	const keyboard = {
		scan(root, isDoc) {
			$$(root, '[tabindex]').forEach((el) => {
				if (excluded(el, 'keyboard') || isOwned(el, 'tabindex')) return;
				const v = parseInt(el.getAttribute('tabindex'), 10);
				if (v > 0) {
					issue('keyboard', el, 'tabindex-positive', 'serious', ['2.4.3'], 'Positive tabindex="' + v + '" changes the natural focus order.',
						cfg && cfg.fixPositiveTabindex ? () => setAttr(el, 'tabindex', '0') : null, 'Use tabindex="0" and order the HTML in reading order.');
				}
			});
			this.scrollables(root);
			if (isDoc) this.skipLink();
		},
		scrollables(root) {
			const els = (root.nodeType === 1 ? [root].concat(Array.from(root.querySelectorAll('*'))) : Array.from(document.body.querySelectorAll('*')));
			for (let i = 0; i < els.length && i < 6000; i++) {
				const el = els[i];
				if (el === document.body || el === document.documentElement || el === document.scrollingElement) continue;
				const v = el.scrollHeight > el.clientHeight + 8 && el.clientHeight > 0;
				const h = el.scrollWidth > el.clientWidth + 8 && el.clientWidth > 0;
				if (!v && !h) continue;
				if (el.tabIndex >= 0 || excluded(el, 'keyboard') || hiddenFromAT(el)) continue;
				const st = getComputedStyle(el);
				if (!((v && /(auto|scroll)/.test(st.overflowY)) || (h && /(auto|scroll)/.test(st.overflowX)))) continue;
				if (tabbables(el).length || !norm(el.textContent) || !isVisible(el)) continue;
				issue('keyboard', el, 'scrollable-region-focusable', 'serious', ['2.1.1'], 'Scrollable area cannot be scrolled with the keyboard.',
					() => setAttr(el, 'tabindex', '0'), 'Add tabindex="0" and an accessible name (role="region" + aria-label) to the scroll container.');
			}
		},
		skipLink() {
			const main = document.querySelector('main, [role="main"]');
			if (!main) {
				issue('keyboard', 'document', 'landmark-main-missing', 'moderate', ['1.3.1', '2.4.1'], 'Page has no <main> landmark, so users cannot jump to the content.', null, 'Wrap the primary content in <main id="main">.');
				return;
			}
			if (this.hasSkipLink()) return;
			issue('keyboard', 'document', 'skip-link-missing', 'moderate', ['2.4.1'], 'No "skip to content" link before the navigation.',
				cfg && cfg.skipLink ? () => this.insertSkipLink(main) : null, 'Add <a class="skip-link" href="#main">Skip to content</a> as the first element of <body>.');
		},
		hasSkipLink() {
			const first = tabbables(document.body).filter((el) => !excluded(el)).slice(0, 6);
			// Skip links are usually visually hidden until focused, so check the DOM's first links too.
			const early = Array.from(document.body.querySelectorAll('a[href^="#"]')).slice(0, 6);
			return first.concat(early).some((a) => {
				const href = a.getAttribute && a.getAttribute('href');
				if (!href || href.length < 2 || href.charAt(0) !== '#') return false;
				try { return !!document.getElementById(decodeURIComponent(href.slice(1))); } catch (e) { return false; }
			});
		},
		insertSkipLink(main) {
			const id = ensureId(main, 'main');
			const a = document.createElement('a');
			a.href = '#' + id;
			a.textContent = cfg.i18n.skipLink;
			a.setAttribute(OWN, 'skip-link');
			const hidden = SR_ONLY;
			const shown = 'position:fixed!important;left:8px!important;top:8px!important;z-index:2147483646!important;padding:12px 16px!important;background:#000!important;color:#fff!important;font:600 16px/1.2 system-ui,sans-serif!important;text-decoration:underline!important;outline:3px solid #ffbf47!important;outline-offset:2px!important;border-radius:4px!important;width:auto!important;height:auto!important;clip:auto!important;clip-path:none!important;';
			a.style.cssText = hidden;
			a.addEventListener('focus', () => { a.style.cssText = shown; });
			a.addEventListener('blur', () => { a.style.cssText = hidden; });
			a.addEventListener('click', (e) => {
				e.preventDefault();
				if (main.tabIndex < 0 && !main.hasAttribute('tabindex')) {
					main.setAttribute('tabindex', '-1');
					main.addEventListener('blur', () => main.removeAttribute('tabindex'), { once: true });
				}
				main.focus();
				main.scrollIntoView({ block: 'start' });
			});
			insertNode(a, document.body, document.body.firstChild);
		},
	};

	/* =====================================================================
	 * Disclosure engine (shared by navigation dropdowns and accordions)
	 * Static: trigger with aria-controls -> hidden target gets aria-expanded.
	 * Learned: a button whose click shows/hides nearby content is a disclosure.
	 * ===================================================================== */
	const disclosures = new Map(); // trigger -> target
	const discMod = (el) => (el.closest('nav, [role="navigation"], header, [role="banner"]') ? 'navigation' : 'tabs');
	const isDialogLike = (t) => t.localName === 'dialog' || /^(dialog|alertdialog)$/.test(t.getAttribute('role') || '') || t.getAttribute('aria-modal') === 'true';
	function hasContent(n) { return !!n.querySelector('a[href], button, input, select, textarea, [tabindex], p, li') || norm(n.textContent).length > 15; }
	function disclosureCandidates(trig) {
		const set = [];
		const add = (n) => {
			if (n && n.nodeType === 1 && n !== trig && !n.contains(trig) && set.indexOf(n) === -1 && !n.matches(INTERACTIVE_SEL) && !n.hasAttribute(OWN) && !/^(script|style|template)$/.test(n.localName)) set.push(n);
		};
		idRefs(trig, 'aria-controls').forEach(add);
		const href = trig.getAttribute('href');
		if (href && /^#[^#\s]+$/.test(href)) { try { add(document.getElementById(decodeURIComponent(href.slice(1)))); } catch (e) { /* ignore */ } }
		add(trig.nextElementSibling);
		const p = trig.parentElement;
		if (p && p !== document.body) {
			Array.from(p.children).forEach(add);
			if (!norm(subtreeText(p, trig)) || p.children.length <= 2) add(p.nextElementSibling);
		}
		const li = trig.closest('li');
		if (li) li.querySelectorAll(':scope > ul, :scope > ol, :scope > div').forEach(add);
		return set.slice(0, 8);
	}
	const disclosure = {
		scan(root) {
			$$(root, '[aria-controls]').forEach((trig) => {
				const mod = discMod(trig);
				if (!modOn(mod) || excluded(trig, mod) || !trig.matches('button, [role="button"], a[href]')) return;
				if (trig.closest('[role="tablist"]') || /^(tab|option|menuitem|treeitem|combobox|switch|checkbox)$/.test(roleOf(trig))) return;
				const target = idRefs(trig, 'aria-controls')[0];
				if (!target || isDialogLike(target)) return;
				if (trig.hasAttribute('aria-expanded')) { disclosures.set(trig, target); return; }
				if (isShown(target)) return; // Could be a carousel/track; wait for behaviour.
				issue(mod, trig, 'disclosure-state-missing', 'serious', ['4.1.2'], 'Toggle controls hidden content but does not expose aria-expanded.',
					() => { setAttr(trig, 'aria-expanded', 'false'); disclosures.set(trig, target); },
					'Add aria-expanded="false" and update it to "true" when the content opens.');
			});
		},
		start() {
			on(document, 'click', this.onClickCapture, true);
			on(document, 'keydown', this.onKeyDown);
		},
		onClickCapture(e) {
			const trig = e.target && e.target.closest && e.target.closest('button, [role="button"], a[href], [role="link"]');
			if (!trig) return;
			const mod = discMod(trig);
			if (!modOn(mod) || excluded(trig, mod) || trig.closest('[role="tablist"]')) return;
			if (trig.matches('a[href]')) {
				const href = trig.getAttribute('href') || '';
				if (!(href === '' || href.charAt(0) === '#' || /^javascript:/i.test(href))) return; // Real navigation.
			}
			if ((trig.localName === 'button' && trig.form && (trig.type || 'submit') === 'submit') || trig.localName === 'input') return;
			const siteManaged = trig.hasAttribute('aria-expanded') && !isOwned(trig, 'aria-expanded');
			const known = disclosures.get(trig);
			const cands = known ? [known] : disclosureCandidates(trig);
			if (!cands.length) return;
			const before = cands.map(isShown);
			const expandedBefore = trig.getAttribute('aria-expanded');
			const check = (final) => {
				const idx = cands.findIndex((c, i) => c.isConnected && isShown(c) !== before[i] && !isDialogLike(c) && hasContent(c));
				if (idx < 0) {
					if (final && known && isOwned(trig, 'aria-expanded')) setAttr(trig, 'aria-expanded', String(isShown(known)));
					return;
				}
				const target = cands[idx];
				const open = isShown(target);
				if (!siteManaged) {
					const isNew = !disclosures.has(trig);
					disclosures.set(trig, target);
					setAttr(trig, 'aria-expanded', String(open));
					if (isNew) {
						learned(mod, trig, 'disclosure-learned', 'serious', ['4.1.2'], 'Toggle did not expose its expanded/collapsed state (aria-expanded added after observing its behaviour).',
							() => true, 'Add aria-expanded to this button in the theme/plugin markup and update it on toggle.');
					}
				} else if (final && trig.getAttribute('aria-expanded') === expandedBefore) {
					learned(mod, trig, 'disclosure-state-stale', 'serious', ['4.1.2'], 'Toggle shows/hides content but its aria-expanded value does not change.', null,
						'Update aria-expanded in the script that toggles the content.');
				}
				if (trig.tabIndex < 0) {
					learned(mod, trig, 'disclosure-not-focusable', 'serious', ['2.1.1'], 'Toggle cannot be reached with the keyboard.', null, 'Use a <button type="button">.');
				}
			};
			later(() => check(false), 60);
			later(() => check(true), 450);
		},
		// Escape closes an open popup-style disclosure (dropdown/mega menu/off-canvas) and returns focus to its toggle.
		onKeyDown(e) {
			if (e.key !== 'Escape' && e.key !== 'Esc') return;
			if (e.defaultPrevented || excluded(e.target)) return;
			const ae = document.activeElement;
			if (!ae || ae === document.body) return;
			let found = null;
			disclosures.forEach((target, trig) => {
				if (found || !trig.isConnected || trig.getAttribute('aria-expanded') !== 'true') return;
				if (target.contains(ae) || trig === ae) found = [trig, target];
			});
			if (!found) {
				for (let n = ae; n && n !== document.body; n = n.parentElement) {
					if (!n.id) continue;
					const t = document.querySelector('[aria-controls~="' + CSS.escape(n.id) + '"][aria-expanded="true"]');
					if (t) { found = [t, n]; break; }
				}
			}
			if (!found || !modOn(discMod(found[0])) || excluded(found[0], discMod(found[0]))) return;
			const trig = found[0];
			const target = found[1];
			const pos = getComputedStyle(target).position;
			if (pos !== 'absolute' && pos !== 'fixed') return; // Accordions (in-flow content) don't close on Escape.
			later(() => {
				if (trig.getAttribute('aria-expanded') === 'true' && isShown(target)) trig.click();
				if (target.contains(document.activeElement) || document.activeElement === document.body) trig.focus();
			}, 80);
		},
	};

	/* =====================================================================
	 * Module 4: Navigation and menus
	 * ===================================================================== */
	function samePage(a) {
		const raw = a.getAttribute('href') || '';
		if (!raw || raw.charAt(0) === '#' || /^(javascript|mailto|tel):/i.test(raw)) return false;
		try {
			const u = new URL(a.href, location.href);
			const trim = (p) => p.replace(/\/+$/, '') || '/';
			return u.origin === location.origin && trim(u.pathname) === trim(location.pathname) && u.search === location.search;
		} catch (e) { return false; }
	}
	const navigation = {
		scan(root, isDoc) {
			if (isDoc || (root.nodeType === 1 && root.querySelector('nav, [role="navigation"]'))) {
				const navs = Array.from(document.querySelectorAll('nav, [role="navigation"]')).filter((n) => !excluded(n, 'navigation') && !hiddenFromAT(n));
				if (navs.length > 1) {
					const seen = {};
					navs.forEach((nav) => {
						const nm = accessibleName(nav).name;
						if (nm) {
							if (seen[nm.toLowerCase()]) issue('navigation', nav, 'nav-name-duplicate', 'minor', ['1.3.1'], 'Two navigation regions share the name "' + nm + '".', null, 'Give each <nav> a distinct aria-label.');
							seen[nm.toLowerCase()] = true;
							return;
						}
						const h = nav.querySelector('h1, h2, h3, h4, h5, h6, [role="heading"]');
						let fix = null;
						if (h && norm(h.textContent)) {
							fix = () => { setAttr(nav, 'aria-labelledby', ensureId(h, 'nav-heading')); return { applied: 'aria-labelledby (its heading "' + norm(h.textContent).slice(0, 40) + '")' }; };
						} else if (autoOn()) {
							// Name from where the navigation sits on the page.
							const toks = ((nav.getAttribute('class') || '') + ' ' + nav.id).toLowerCase();
							let nm = /breadcrumb/.test(toks) ? cfg.i18n.navBreadcrumb
								: /paginat|pager/.test(toks) ? cfg.i18n.navPagination
									: nav.closest('footer, [role="contentinfo"]') ? cfg.i18n.navFooter
										: nav.closest('aside, [role="complementary"]') ? cfg.i18n.navSidebar
											: nav.closest('header, [role="banner"]') && !seen[cfg.i18n.navMain.toLowerCase()] ? cfg.i18n.navMain : cfg.i18n.navSecondary;
							let n = 2;
							const base = nm;
							while (seen[nm.toLowerCase()]) nm = base + ' ' + (n++);
							seen[nm.toLowerCase()] = true;
							fix = () => { setAttr(nav, 'aria-label', nm); return { applied: 'aria-label="' + nm + '" (from its position on the page)', review: true }; };
						}
						issue('navigation', nav, 'nav-name-missing', 'moderate', ['1.3.1', '2.4.1'], 'Page has several navigation regions but this one has no name.', fix,
							'Add aria-label to the <nav> (e.g. "Primary", "Footer").');
					});
				}
			}
			$$(root, 'nav a[href], [role="navigation"] a[href]').forEach((a) => {
				if (excluded(a, 'navigation') || a.hasAttribute('aria-current') || !samePage(a)) return;
				issue('navigation', a, 'nav-current-missing', 'minor', ['1.3.1'], 'Link to the current page is not marked as current.',
					() => setAttr(a, 'aria-current', 'page'), 'Add aria-current="page" to the active menu link.');
			});
			$$(root, 'nav li, [role="navigation"] li').forEach((li) => {
				if (excluded(li, 'navigation')) return;
				const sub = li.querySelector(':scope > ul, :scope > ol, :scope > div');
				if (!sub || !sub.querySelector('a[href]') || isShown(sub)) return;
				if (li.querySelector(':scope > button, :scope > [aria-expanded], :scope > * > button, :scope > * > [aria-expanded]')) return;
				issue('navigation', li, 'submenu-hover-only', 'moderate', ['2.1.1', '4.1.2'],
					'Sub-menu is hidden and has no toggle button. Verify it opens with the keyboard (Tab / :focus-within), not only on mouse hover.', null,
					'Add a <button aria-expanded="false"> next to the parent link that opens the sub-menu.');
			});
		},
	};

	/* =====================================================================
	 * Module 5: Forms
	 * ===================================================================== */
	const NATIVE_FIELD = 'input:not([type="hidden"]):not([type="submit"]):not([type="reset"]):not([type="button"]):not([type="image"]), select, textarea';
	let invalidOwned = new WeakSet();
	const errorLinks = new Map(); // field -> [message elements]
	let pendingForm = null;
	function unlabeled(f) { return !(f.labels && f.labels.length) && !norm(f.getAttribute('aria-label')) && !f.hasAttribute('aria-labelledby'); }
	function onlyField(container) {
		const fs = Array.from(container.querySelectorAll(NATIVE_FIELD));
		return fs.length === 1 ? fs[0] : null;
	}
	function labelTarget(label) {
		if (label.control || label.querySelector(NATIVE_FIELD)) return null;
		const forId = label.getAttribute('for');
		if (forId && document.getElementById(forId)) return null;
		let c = null;
		const next = label.nextElementSibling;
		const prev = label.previousElementSibling;
		if (next && next.matches(NATIVE_FIELD)) c = next;
		else if (prev && prev.matches('input[type="checkbox"], input[type="radio"]')) c = prev;
		else if (next && !next.querySelector('label')) c = onlyField(next);
		if (!c && label.parentElement && label.parentElement.querySelectorAll('label').length === 1) c = onlyField(label.parentElement);
		return c && unlabeled(c) ? c : null;
	}
	function fieldFor(node, form) {
		for (let n = node.parentElement; n && n !== form && n !== document.body; n = n.parentElement) {
			const fs = Array.from(n.querySelectorAll(FIELD_SEL));
			if (!fs.length) continue;
			const keys = new Set(fs.map((f) => (f.type === 'radio' || f.type === 'checkbox') && f.name ? 'g:' + f.name : f));
			return keys.size === 1 ? fs[0] : null;
		}
		return null;
	}
	const forms = {
		scan(root) {
			$$(root, 'label').forEach((label) => {
				if (excluded(label, 'forms')) return;
				const forId = label.getAttribute('for');
				const ctl = labelTarget(label);
				if (ctl) {
					issue('forms', ctl, 'label-not-associated', 'serious', ['1.3.1', '4.1.2', '3.3.2'], 'Field has a visible <label> that is not programmatically associated with it.',
						() => setAttr(label, 'for', ensureId(ctl, 'field')), 'Set the label\'s for attribute to the field id (or wrap the field in the label).');
				} else if (forId && !document.getElementById(forId)) {
					issue('forms', label, 'label-for-broken', 'moderate', ['1.3.1'], 'Label for="' + forId + '" points to an element that does not exist.', null, 'Match the for attribute to the field id.');
				}
			});
			const groups = {};
			$$(root, FIELD_SEL).forEach((f) => {
				if (excluded(f, 'forms') || hiddenFromAT(f)) return;
				if (f.localName === 'input' && (f.type === 'radio' || f.type === 'checkbox') && f.name) {
					const k = (f.form ? 'f' + Array.from(document.forms).indexOf(f.form) : 'x') + ':' + f.name;
					(groups[k] = groups[k] || []).push(f);
				}
				// Never touch the label of a field whose fix is pending in this same scan (label-not-associated).
				const res = accessibleName(f);
				const labelFix = (d) => (d && d.name ? () => { setAttr(f, 'aria-label', d.name); return { applied: 'aria-label="' + d.name + '" (from ' + d.how + ')', review: d.how !== 'placeholder' && d.how !== 'title' }; } : null);
				if (!res.name && !reportedHas(f, 'label-not-associated')) {
					issue('forms', f, 'field-label-missing', 'critical', ['1.3.1', '4.1.2', '3.3.2'], 'Form field has no label.',
						autoOn() ? labelFix(deriveFieldName(f)) : null,
						'Add a visible <label for="id">; if a visible label is impossible, use aria-label.');
				} else if (res.source === 'placeholder') {
					// The placeholder is the only label: make it a real accessible name too (still report: it disappears while typing).
					issue('forms', f, 'field-label-placeholder', 'serious', ['3.3.2', '1.3.1'], 'Field is labelled only by its placeholder, which disappears while typing.',
						autoOn() ? labelFix({ name: res.name, how: 'placeholder' }) : null, 'Add a persistent visible <label>.');
				} else if (res.source === 'title') {
					issue('forms', f, 'field-label-title', 'moderate', ['3.3.2'], 'Field is labelled only by its title attribute.',
						autoOn() ? labelFix({ name: res.name, how: 'title' }) : null, 'Add a visible <label>.');
				}
				const labelText = Array.from(f.labels || []).map((l) => l.textContent).join(' ') + ' ' + idRefs(f, 'aria-labelledby').map((r) => r.textContent).join(' ');
				if (!f.required && f.getAttribute('aria-required') !== 'true' && /\*/.test(labelText)) {
					issue('forms', f, 'field-required-not-exposed', 'serious', ['3.3.2', '1.3.1'], 'Field is visually marked required (*) but screen readers are not told.',
						() => setAttr(f, 'aria-required', 'true'), 'Add the required attribute (or aria-required="true").');
				}
				if ((f.type === 'email' || f.type === 'tel') && !f.hasAttribute('autocomplete')) {
					issue('forms', f, 'field-autocomplete-missing', 'minor', ['1.3.5'], 'Personal-data field (' + f.type + ') has no autocomplete attribute.', null,
						'If it collects the user\'s own data add autocomplete="' + (f.type === 'email' ? 'email' : 'tel') + '".');
				}
			});
			Object.keys(groups).forEach((k) => {
				const g = groups[k];
				if (g.length < 2 || g[0].type !== 'radio') return;
				if (g[0].closest('fieldset, [role="radiogroup"], [role="group"]')) return;
				issue('forms', g[0], 'radio-group-missing', 'moderate', ['1.3.1'], 'Radio buttons "' + g[0].name + '" are not grouped with a group label.', null,
					'Wrap them in <fieldset> with a <legend> describing the question.');
			});
		},
		start() {
			on(document, 'invalid', (e) => {
				const f = e.target;
				if (!f || f.nodeType !== 1 || excluded(f, 'forms')) return;
				if (!f.hasAttribute('aria-invalid') || isOwned(f, 'aria-invalid')) { setAttr(f, 'aria-invalid', 'true'); invalidOwned.add(f); }
			}, true);
			const revalidate = (e) => {
				const f = e.target;
				if (!f || !invalidOwned.has(f) || !f.validity || !f.validity.valid) return;
				if ((errorLinks.get(f) || []).some((m) => m.isConnected && isShown(m))) return;
				restoreAttr(f, 'aria-invalid');
				invalidOwned.delete(f);
			};
			on(document, 'input', revalidate, true);
			on(document, 'change', revalidate, true);
			const mark = (e) => {
				const form = e.target && e.target.closest && e.target.closest('form');
				if (form && !excluded(form, 'forms')) pendingForm = { form: form, parent: form.parentElement, time: Date.now() };
			};
			on(document, 'submit', mark, true);
			on(document, 'click', (e) => { if (e.target.closest && e.target.closest('button, input[type="submit"], input[type="image"]')) mark(e); }, true);
			on(document, 'focusout', mark, true);
		},
		// Called by the dynamic module with roots of newly inserted content.
		onAdded(roots) {
			this.cleanup();
			if (!pendingForm || Date.now() - pendingForm.time > 12000) return;
			const form = pendingForm.form;
			const errors = [];
			const status = [];
			roots.forEach((node) => {
				const inForm = form.isConnected && form.contains(node);
				const near = !form.isConnected && pendingForm.parent && pendingForm.parent.isConnected && pendingForm.parent.contains(node);
				if (!inForm && !near) return;
				if (node.matches(FIELD_SEL) || node.querySelector(FIELD_SEL) || excluded(node, 'forms')) return;
				const text = norm(node.textContent);
				if (!text || text.length > 300 || !isShown(node)) return;
				const field = inForm ? fieldFor(node, form) : null;
				if (field) {
					const id = ensureId(node, 'msg');
					if (norm(field.getAttribute('aria-describedby')).split(' ').indexOf(id) === -1) addToken(field, 'aria-describedby', id);
					if (!field.hasAttribute('aria-invalid') || isOwned(field, 'aria-invalid')) { setAttr(field, 'aria-invalid', 'true'); invalidOwned.add(field); }
					const list = errorLinks.get(field) || [];
					list.push(node);
					errorLinks.set(field, list);
					if (!node.closest('[role="alert"], [aria-live="assertive"]')) errors.push(text);
					return;
				}
				const liveAnc = node.closest('[aria-live]:not([aria-live="off"]), [role="alert"], [role="status"], [role="log"]');
				if (liveAnc && (liveAnc !== node || node.getAttribute('role') === 'alert')) return; // Already announced by the page.
				status.push(text);
			});
			if (errors.length) announce(errors.slice(0, 3).join('. '), true);
			else if (status.length) announce(status.slice(0, 2).join('. '), false);
		},
		// Remove our error links/aria-invalid when the page removes or hides the message.
		cleanup() {
			errorLinks.forEach((msgs, field) => {
				const alive = msgs.filter((m) => m.isConnected && isShown(m));
				if (alive.length) { errorLinks.set(field, alive); return; }
				errorLinks.delete(field);
				if (field.isConnected) { restoreAttr(field, 'aria-describedby'); if (invalidOwned.has(field)) { restoreAttr(field, 'aria-invalid'); invalidOwned.delete(field); } }
			});
		},
	};

	/* =====================================================================
	 * Module 6: Modals and dialogs
	 * Only elements that declare themselves dialogs (dialog, role=dialog/alertdialog) are managed.
	 * ===================================================================== */
	const DIALOG_SEL = 'dialog, [role="dialog"], [role="alertdialog"]';
	let watched = new WeakMap(); // dialog -> last open state
	let modalStack = [];
	let lastFocusOutside = null;
	function dialogOpen(d) { return d.localName === 'dialog' ? d.open && isVisible(d) : isShown(d); }
	function dialogIsModal(d) {
		if (d.localName === 'dialog') return false; // Native showModal() is handled by the browser.
		if (d.getAttribute('aria-modal') === 'true' || d.getAttribute('role') === 'alertdialog') return true;
		for (let n = d; n && n !== document.body; n = n.parentElement) {
			if (getComputedStyle(n).position === 'fixed') {
				const r = n.getBoundingClientRect();
				return r.width * r.height >= 0.5 * window.innerWidth * window.innerHeight;
			}
		}
		return false;
	}
	const dialogs = {
		scan(root, isDoc) {
			$$(root, DIALOG_SEL).forEach((d) => {
				if (excluded(d, 'dialogs')) return;
				if (!accessibleName(d).name) {
					const h = d.querySelector('h1, h2, h3, h4, h5, h6, [role="heading"]');
					issue('dialogs', d, 'dialog-name-missing', 'serious', ['4.1.2'], 'Dialog has no accessible name.',
						h && norm(h.textContent) ? () => setAttr(d, 'aria-labelledby', ensureId(h, 'dialog-title')) : null,
						'Add aria-labelledby pointing at the dialog heading, or aria-label.');
				}
				if (runMode === 'fix') this.watch(d);
			});
			$$(root, '[aria-modal]').forEach((el) => {
				if (excluded(el, 'dialogs') || el.matches(DIALOG_SEL)) return;
				issue('dialogs', el, 'aria-modal-no-dialog', 'moderate', ['4.1.2'], 'aria-modal is set on an element that is not a dialog.', null, 'Add role="dialog" (and a name) to the modal container.');
			});
			if (isDoc && runMode === 'audit') {
				document.querySelectorAll('body > *, body > * > *').forEach((el) => {
					if (excluded(el, 'dialogs') || el.matches(DIALOG_SEL) || el.querySelector(DIALOG_SEL) || el.closest(DIALOG_SEL) || !isShown(el)) return;
					const st = getComputedStyle(el);
					if (st.position !== 'fixed') return;
					const r = el.getBoundingClientRect();
					if (r.width * r.height < 0.5 * window.innerWidth * window.innerHeight || !tabbables(el).length) return;
					issue('dialogs', el, 'modal-without-semantics', 'serious', ['4.1.2', '2.4.3'], 'A full-screen overlay with interactive content is open but is not marked up as a dialog.', null,
						'Add role="dialog" aria-modal="true" and aria-labelledby to the popup container.');
				});
			}
		},
		watch(d) {
			if (watched.has(d)) return;
			watched.set(d, false);
			const mo = new MutationObserver(() => later(() => this.check(d), 30));
			// Only presentation attributes on the dialog and a few ancestors. We never write these attributes, so no loops.
			for (let n = d, i = 0; n && n !== document.body && i < 4; n = n.parentElement, i++) {
				mo.observe(n, { attributes: true, attributeFilter: ['class', 'style', 'hidden', 'open', 'aria-hidden'] });
			}
			observers.push(mo);
			this.check(d);
		},
		check(d) {
			const open = d.isConnected && dialogOpen(d);
			if (open === watched.get(d)) return;
			watched.set(d, open);
			if (open) this.onOpen(d); else this.onClose(d);
		},
		onOpen(d) {
			if (!dialogIsModal(d) || excluded(d, 'dialogs')) return;
			const ae = document.activeElement;
			const entry = { d: d, opener: ae && ae !== document.body && !d.contains(ae) ? ae : lastFocusOutside, inerted: [] };
			modalStack.push(entry);
			for (let n = d; n && n.parentElement && n !== document.body; n = n.parentElement) {
				Array.from(n.parentElement.children).forEach((sib) => {
					if (sib === n || sib.inert || sib.hasAttribute(OWN) || sib.getAttribute('aria-hidden') === 'true' || /^(script|style|link|template|noscript|meta)$/.test(sib.localName)) return;
					if (excludeSel && sib.matches(excludeSel)) return; // Keep the accessibility widget usable.
					if (sib.contains(d)) return;
					setAttr(sib, 'inert', '');
					entry.inerted.push(sib);
				});
			}
			later(() => {
				if (modalStack.indexOf(entry) === -1 || d.contains(document.activeElement)) return;
				const auto = d.querySelector('[autofocus]');
				const f = auto && isVisible(auto) ? auto : tabbables(d)[0];
				if (f) f.focus();
				else { if (!d.hasAttribute('tabindex')) setAttr(d, 'tabindex', '-1'); d.focus(); }
			}, 60);
		},
		onClose(d) {
			const i = modalStack.findIndex((m) => m.d === d);
			if (i === -1) return;
			const entry = modalStack.splice(i, 1)[0];
			entry.inerted.forEach((el) => restoreAttr(el, 'inert'));
			later(() => {
				const ae = document.activeElement;
				const lost = !ae || ae === document.body || d.contains(ae) || !isVisible(ae);
				if (lost && entry.opener && entry.opener.isConnected && isVisible(entry.opener)) entry.opener.focus();
			}, 40);
		},
		onMutations() {
			modalStack.slice().forEach((m) => { if (!m.d.isConnected) { watched.set(m.d, false); this.onClose(m.d); } });
		},
		start() {
			on(document, 'focusin', (e) => {
				if (!modalStack.length || !modalStack.some((m) => m.d.contains(e.target))) lastFocusOutside = e.target;
			}, true);
			on(document, 'keydown', this.onKeyDown);
		},
		onKeyDown(e) {
			const top = modalStack[modalStack.length - 1];
			if (!top || e.defaultPrevented || excluded(e.target, 'dialogs') && !top.d.contains(e.target)) return;
			const d = top.d;
			if (e.key === 'Tab') {
				const list = tabbables(d);
				const ae = document.activeElement;
				if (!list.length) { e.preventDefault(); d.focus(); return; }
				const first = list[0];
				const last = list[list.length - 1];
				if (e.shiftKey && (ae === first || !d.contains(ae))) { e.preventDefault(); last.focus(); }
				else if (!e.shiftKey && (ae === last || !d.contains(ae))) { e.preventDefault(); first.focus(); }
			} else if (e.key === 'Escape' || e.key === 'Esc') {
				later(() => {
					if (!dialogOpen(d)) return;
					const btn = Array.from(d.querySelectorAll('button, [role="button"], a[href], input[type="button"]'))
						.find((b) => isVisible(b) && closeRe.test(accessibleName(b).name));
					if (btn) btn.click();
					else learned('dialogs', d, 'dialog-escape', 'moderate', ['2.1.2'], 'Escape does not close this dialog and no close button could be identified.', null,
						'Close the dialog on Escape and provide a labelled close button.');
				}, 100);
			}
		},
	};

	/* =====================================================================
	 * Module 7: Tabs (role=tablist) and accordions (via disclosure engine)
	 * ===================================================================== */
	function panelOf(tab) {
		const c = idRefs(tab, 'aria-controls')[0];
		if (c) return c;
		const href = tab.getAttribute('href');
		if (href && /^#[^#\s]+$/.test(href)) { try { return document.getElementById(decodeURIComponent(href.slice(1))); } catch (e) { return null; } }
		return null;
	}
	function tabsOf(list) { return Array.from(list.querySelectorAll('[role="tab"]')).filter((t) => t.closest('[role="tablist"]') === list); }
	function selectedIndex(tabs, panels) {
		const byAttr = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
		if (byAttr !== -1 && !tabs.some((t) => isOwned(t, 'aria-selected'))) return byAttr;
		if (panels.every(Boolean)) {
			const shown = panels.map(isShown);
			if (shown.filter(Boolean).length === 1) return shown.indexOf(true);
		}
		if (byAttr !== -1) return byAttr;
		const z = tabs.filter((t) => t.getAttribute('tabindex') === '0');
		return z.length === 1 && tabs.some((t) => t.getAttribute('tabindex') === '-1') ? tabs.indexOf(z[0]) : -1;
	}
	let roving = new WeakSet();
	function syncTabs(list) {
		const tabs = tabsOf(list);
		const panels = tabs.map(panelOf);
		const idx = selectedIndex(tabs, panels);
		if (idx < 0) return false;
		tabs.forEach((t, i) => {
			if (!t.hasAttribute('aria-selected') || isOwned(t, 'aria-selected')) setAttr(t, 'aria-selected', String(i === idx));
			if (roving.has(list)) setAttr(t, 'tabindex', i === idx ? '0' : '-1');
		});
		return true;
	}
	const tabs = {
		scan(root) {
			$$(root, '[role="tablist"]').forEach((list) => {
				if (excluded(list, 'tabs')) return;
				const ts = tabsOf(list);
				if (!ts.length) {
					issue('tabs', list, 'tablist-empty', 'moderate', ['4.1.2'], 'role="tablist" contains no role="tab" elements.', null, 'Add role="tab" to each tab control.');
					return;
				}
				const panels = ts.map(panelOf);
				ts.forEach((t, i) => {
					const p = panels[i];
					if (!p) {
						issue('tabs', t, 'tab-panel-unknown', 'moderate', ['1.3.1'], 'Tab is not linked to its panel.', null, 'Add aria-controls="panel-id" to the tab.');
						return;
					}
					if (!p.hasAttribute('role')) {
						issue('tabs', p, 'tabpanel-role-missing', 'moderate', ['1.3.1', '4.1.2'], 'Tab panel has no role="tabpanel".', () => setAttr(p, 'role', 'tabpanel'), 'Add role="tabpanel".');
					}
					if (!p.hasAttribute('aria-labelledby') && !p.hasAttribute('aria-label')) {
						issue('tabs', p, 'tabpanel-name-missing', 'minor', ['1.3.1'], 'Tab panel is not labelled by its tab.', () => setAttr(p, 'aria-labelledby', ensureId(t, 'tab')), 'Add aria-labelledby="tab-id".');
					}
				});
				if (!ts.some((t) => t.tabIndex >= 0)) {
					issue('tabs', list, 'tabs-not-focusable', 'serious', ['2.1.1'], 'No tab in this tab list can receive keyboard focus.',
						() => { roving.add(list); ts.forEach((t) => activation.add(t)); return syncTabs(list) || (setAttr(ts[0], 'tabindex', '0'), true); },
						'Give the selected tab tabindex="0" and the others tabindex="-1", with arrow-key navigation.');
				}
				if (ts.some((t) => !t.hasAttribute('aria-selected'))) {
					const can = selectedIndex(ts, panels) >= 0;
					issue('tabs', list, 'tab-selected-missing', 'serious', ['4.1.2'], 'Tabs do not expose which one is selected (aria-selected).',
						can ? () => syncTabs(list) : null, 'Set aria-selected="true" on the active tab and "false" on the others.');
				}
			});
			$$(root, '[role="tab"]').forEach((t) => {
				if (excluded(t, 'tabs') || t.closest('[role="tablist"]')) return;
				issue('tabs', t, 'tab-outside-tablist', 'moderate', ['1.3.1'], 'role="tab" is not inside a role="tablist".', null, 'Wrap the tabs in an element with role="tablist".');
			});
		},
		start() {
			on(document, 'keydown', this.onKeyDown);
			on(document, 'click', (e) => {
				const t = e.target.closest && e.target.closest('[role="tab"]');
				const list = t && t.closest('[role="tablist"]');
				if (!list || excluded(list, 'tabs')) return;
				later(() => syncTabs(list), 0);
				later(() => syncTabs(list), 350);
			});
		},
		onKeyDown(e) {
			const t = e.target.closest && e.target.closest('[role="tab"]');
			if (!t || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
			if (document.activeElement !== t) return; // The site already moved focus.
			const list = t.closest('[role="tablist"]');
			if (!list || excluded(list, 'tabs')) return;
			const vertical = list.getAttribute('aria-orientation') === 'vertical';
			const ts = tabsOf(list).filter((x) => isVisible(x) && x.getAttribute('aria-disabled') !== 'true' && !x.disabled);
			const i = ts.indexOf(t);
			let j = -1;
			if (e.key === (vertical ? 'ArrowDown' : 'ArrowRight')) j = (i + 1) % ts.length;
			else if (e.key === (vertical ? 'ArrowUp' : 'ArrowLeft')) j = (i - 1 + ts.length) % ts.length;
			else if (e.key === 'Home') j = 0;
			else if (e.key === 'End') j = ts.length - 1;
			if (j < 0 || i < 0) return;
			e.preventDefault();
			ts[j].focus();
			ts[j].click(); // Let the component's own code switch the panel.
			later(() => syncTabs(list), 0);
			later(() => syncTabs(list), 350);
		},
	};

	/* =====================================================================
	 * Module 8: Carousels and sliders
	 * Detected by declared semantics (aria-roledescription) or by layout: a row of same-type
	 * items inside a clipping container where some items are outside the visible area.
	 * ===================================================================== */
	const carousels = new Map(); // root -> { track, clip, controls, authored, lastIndex }
	const PREV_GLYPH = /^(‹|«|<|←|⟨|❮|❰|◀|◄|⇐|⬅|<<|〈)$/;
	const NEXT_GLYPH = /^(›|»|>|→|⟩|❯|❱|▶|►|⇒|➡|>>|〉)$/;
	function clipBox(el) {
		for (let n = el, i = 0; n && n !== document.body && i < 4; n = n.parentElement, i++) {
			if (/(hidden|clip|auto|scroll)/.test(getComputedStyle(n).overflowX)) return n;
		}
		return null;
	}
	function slideVisible(kid, cr) {
		const r = kid.getBoundingClientRect();
		if (!r.width) return false;
		const overlap = Math.min(r.right, cr.right) - Math.max(r.left, cr.left);
		return overlap >= Math.min(r.width, cr.width) * 0.5;
	}
	const sig = (k) => { const img = k.querySelector('img'); return norm(k.textContent).slice(0, 80) + '|' + (img ? img.getAttribute('src') || img.getAttribute('data-src') || '' : ''); };
	const carouselMod = {
		detect(root) {
			const found = [];
			$$(root, '[aria-roledescription]').forEach((el) => {
				if (/carousel|slider|slideshow/i.test(el.getAttribute('aria-roledescription'))) found.push({ root: el, track: null, clip: null, authored: true });
			});
			const els = root.nodeType === 1 ? [root].concat(Array.from(root.querySelectorAll('*'))) : Array.from(document.body.querySelectorAll('*'));
			for (let i = 0; i < els.length && i < 8000; i++) {
				const el = els[i];
				if (el.childElementCount < 2 || /^(table|tbody|thead|tfoot|tr|select|svg|g|pre|code|picture|video|head|datalist|optgroup)$/.test(el.localName)) continue;
				const a = el.firstElementChild;
				if (a.localName !== a.nextElementSibling.localName) continue;
				const parent = el.parentElement;
				const wide = el.scrollWidth > el.clientWidth + 10 || (parent && el.offsetWidth > parent.clientWidth * 1.3);
				if (!wide || el.closest('nav, [role="navigation"], [role="menubar"], [role="tablist"], table')) continue;
				if (found.some((f) => f.root.contains(el))) continue;
				const clip = clipBox(el);
				if (!clip) continue;
				const cr = clip.getBoundingClientRect();
				if (cr.width < 120 || cr.height < 40) continue;
				let inside = 0;
				let outside = 0;
				Array.from(el.children).forEach((k) => {
					const r = k.getBoundingClientRect();
					if (!r.width) return;
					if (r.right <= cr.left + 1 || r.left >= cr.right - 1) outside++; else inside++;
				});
				if (!inside || !outside) continue;
				let r0 = clip;
				for (let n = clip, d = 0; n && n.parentElement && n.parentElement !== document.body && d < 4; d++) {
					n = n.parentElement;
					if (this.controls(n, el).length) { r0 = n; break; }
				}
				found.push({ root: r0, track: el, clip: clip, authored: false });
			}
			return found;
		},
		controls(root, track) {
			return Array.from(root.querySelectorAll('button, [role="button"], a[href^="#"], [tabindex="0"]')).filter((b) => !track || !track.contains(b));
		},
		scan(root) {
			this.detect(root).forEach((c) => {
				if (excluded(c.root, 'carousels')) return;
				const controls = this.controls(c.root, c.track);
				controls.forEach((b) => {
					if (hiddenFromAT(b)) return;
					const nm = accessibleName(b);
					const t = norm(b.textContent);
					const dir = PREV_GLYPH.test(t) ? 'prevSlide' : NEXT_GLYPH.test(t) ? 'nextSlide' : '';
					// A bare arrow glyph ("‹", ">") is announced as "less than" etc., which is not a usable name.
					if (nm.name && !(dir && nm.source === 'content')) return;
					issue('carousels', b, 'carousel-control-name', 'critical', ['4.1.2', '1.1.1'], nm.name ? 'Carousel control is named only by an arrow symbol ("' + nm.name + '").' : 'Carousel control has no accessible name.',
						dir && cfg && cfg.carouselArrowNames ? () => setAttr(b, 'aria-label', cfg.i18n[dir]) : null,
						'Add aria-label (e.g. "Previous slide", "Next slide", "Go to slide 2").');
				});
				if (!controls.some((b) => /\b(pause|stop|play)\b/i.test(accessibleName(b).name))) {
					issue('carousels', c.root, 'carousel-pause-verify', 'minor', ['2.2.2'], 'Carousel detected. If it moves automatically for more than 5 seconds it needs a visible pause/stop control.', null,
						'Add a pause button, or disable autoplay.');
				}
				if (runMode !== 'fix' || carousels.has(c.root)) return;
				const data = { track: c.track, clip: c.clip, controls: controls, authored: c.authored, lastIndex: -1, inside: false };
				carousels.set(c.root, data);
				this.wire(c.root, data);
			});
		},
		wire(root, data) {
			if (cfg.carouselPauseOnFocus) {
				// Reuse the carousel's own hover-pause by emitting the same mouse events it already listens to.
				const fire = (types) => {
					const chain = [];
					for (let n = data.track || root; n && n !== root.parentElement; n = n.parentElement) chain.push(n);
					types.forEach((type) => chain.forEach((n) => n.dispatchEvent(new MouseEvent(type, { bubbles: type === 'mouseover' || type === 'mouseout', cancelable: true, view: window }))));
				};
				on(root, 'focusin', () => { if (!data.inside) { data.inside = true; fire(['mouseenter', 'mouseover']); } });
				on(root, 'focusout', (e) => { if (!e.relatedTarget || !root.contains(e.relatedTarget)) { data.inside = false; fire(['mouseleave', 'mouseout']); } });
			}
			if (data.track && data.controls.length && cfg.carouselFocusManagement) {
				const sync = () => this.syncFocus(data);
				sync();
				on(root, 'transitionend', () => later(sync, 0));
				on(data.clip, 'scroll', () => later(sync, 120), { passive: true });
				on(root, 'click', () => later(sync, 500));
				on(root, 'focusin', (e) => { if (data.track.contains(e.target)) later(sync, 300); });
			}
			if (data.track && cfg.announceSlides && !root.closest('[aria-live]') && !root.querySelector('[aria-live]')) {
				on(root, 'click', (e) => {
					if (!e.target.closest || !e.target.closest('button, [role="button"], a[href^="#"]') || data.track.contains(e.target)) return;
					later(() => this.announceSlide(data), 500);
				});
			}
		},
		// Off-screen slides: remove their links/buttons from the Tab order while hidden (restored when shown).
		syncFocus(data) {
			if (!data.track.isConnected) return;
			const cr = data.clip.getBoundingClientRect();
			Array.from(data.track.children).forEach((kid) => {
				const vis = slideVisible(kid, cr);
				kid.querySelectorAll('a[href], button, input, select, textarea, [tabindex]').forEach((f) => {
					if (!vis && (!f.hasAttribute('tabindex') || isOwned(f, 'tabindex')) && f !== document.activeElement) setAttr(f, 'tabindex', '-1');
					else if (vis && isOwned(f, 'tabindex')) restoreAttr(f, 'tabindex');
				});
			});
		},
		announceSlide(data) {
			if (!data.track.isConnected) return;
			const cr = data.clip.getBoundingClientRect();
			const kids = Array.from(data.track.children);
			const uniq = [];
			kids.forEach((k) => { const s = sig(k); if (uniq.indexOf(s) === -1) uniq.push(s); });
			const vis = kids.find((k) => slideVisible(k, cr));
			if (!vis || uniq.length < 2) return;
			const idx = uniq.indexOf(sig(vis));
			if (idx === data.lastIndex) return;
			data.lastIndex = idx;
			announce(fmt(cfg.i18n.slide, idx + 1, uniq.length));
		},
	};

	/* =====================================================================
	 * Module 9: Focus management (visible, not obscured, recovery)
	 * ===================================================================== */
	let modality = 'pointer';
	let lastFocused = null;
	function fixedAncestor(n) {
		for (; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
			const p = getComputedStyle(n).position;
			if (p === 'fixed' || p === 'sticky') return n;
		}
		return null;
	}
	const focusMod = {
		scan(root, isDoc) {
			if (!isDoc) return;
			// Once the keyboard focus outline is injected, removed outlines are covered: don't report them again.
			if (runMode === 'audit' && cfg.focusIndicator && document.querySelector('style[' + OWN + '="focus"]')) return;
			const scanRules = (rules, where) => {
				Array.from(rules).forEach((rule) => {
					if (rule.cssRules && !rule.selectorText) { scanRules(rule.cssRules, where); return; }
					if (!rule.selectorText || !/:focus(?!-within)/.test(rule.selectorText) || !rule.style) return;
					const s = rule.style;
					const outline = s.getPropertyValue('outline') + ' ' + s.getPropertyValue('outline-style') + ' ' + s.getPropertyValue('outline-width');
					if (!/(^|\s)(none|0|0px)(\s|$)/.test(outline)) return;
					if (s.getPropertyValue('box-shadow') || s.getPropertyValue('border-color') || s.getPropertyValue('border') || s.getPropertyValue('border-bottom') || s.getPropertyValue('background-color') || s.getPropertyValue('background') || s.getPropertyValue('text-decoration') || s.getPropertyValue('color')) return;
					issue('focus', rule.selectorText.slice(0, 120) + ' (' + where + ')', 'focus-outline-removed', 'serious', ['2.4.7'],
						'CSS removes the focus outline without a replacement style.', cfg.focusIndicator ? () => ({ applied: 'visible keyboard focus outline added' }) : null, 'Replace outline:none with a visible :focus-visible style (outline or box-shadow).');
				});
			};
			Array.from(document.styleSheets).forEach((sheet) => {
				if (sheet.ownerNode && sheet.ownerNode.hasAttribute && sheet.ownerNode.hasAttribute(OWN)) return;
				let rules;
				try { rules = sheet.cssRules; } catch (e) { return; } // Cross-origin stylesheet.
				if (rules) scanRules(rules, sheet.href ? redactUrl(sheet.href).split('/').slice(-2).join('/') : 'inline <style>');
			});
			if (runMode === 'fix' && cfg.focusIndicator && !document.querySelector('style[' + OWN + '="focus"]')) {
				const st = document.createElement('style');
				st.setAttribute(OWN, 'focus');
				const color = /^#[0-9a-f]{3,8}$/i.test(cfg.focusColor || '') ? cfg.focusColor : '#1a56db';
				// Keyboard focus only (:focus-visible), so mouse users see no design change. The widget is excluded.
				st.textContent = ':focus-visible:not(#pk-a11y-root){outline:3px solid ' + color + '!important;outline-offset:2px!important;box-shadow:0 0 0 5px #fff!important}';
				insertNode(st, document.head);
			}
		},
		start() {
			on(document, 'keydown', (e) => { if (!e.altKey && !e.ctrlKey && !e.metaKey) modality = 'keyboard'; }, true);
			on(document, 'pointerdown', () => { modality = 'pointer'; }, true);
			on(document, 'mousedown', () => { modality = 'pointer'; }, true);
			on(document, 'focusin', (e) => {
				const el = e.target;
				if (!el || el.nodeType !== 1 || excluded(el, 'focus')) return;
				const anc = [];
				for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) anc.push(n);
				lastFocused = { el: el, anc: anc, time: Date.now() };
				// After the browser's own focus scroll has happened.
				if (cfg.focusNotObscured && modality === 'keyboard') later(() => this.unobscure(el), 30);
			}, true);
		},
		// WCAG 2.4.11: keep the focused element from being hidden under sticky headers, cookie bars, etc.
		unobscure(el) {
			if (!active || document.activeElement !== el) return;
			const r = el.getBoundingClientRect();
			if (!r.width && !r.height) return;
			if (r.bottom < 0 || r.top > window.innerHeight) return;
			const x = Math.min(Math.max(r.left + r.width / 2, 1), window.innerWidth - 1);
			const y = Math.min(Math.max(r.top + Math.min(r.height / 2, 16), 1), window.innerHeight - 1);
			const hit = document.elementFromPoint(x, y);
			if (!hit || hit === el || el.contains(hit) || hit.contains(el) || excluded(hit)) return;
			const cover = fixedAncestor(hit);
			if (!cover || cover.contains(el)) return;
			const cr = cover.getBoundingClientRect();
			let dy = 0;
			if (cr.top <= r.top + 1 && cr.bottom < window.innerHeight * 0.6) dy = -(cr.bottom - r.top + 12);
			else if (cr.bottom >= r.bottom - 1 && cr.top > window.innerHeight * 0.4) dy = r.bottom - cr.top + 12;
			if (dy) window.scrollBy(0, dy);
		},
		// When the focused element is removed (e.g. "Load more" replaced by new items), move focus to the new content.
		checkLost(roots) {
			if (!cfg.focusRecovery || modality !== 'keyboard' || !lastFocused || lastFocused.el.isConnected) return;
			const ae = document.activeElement;
			if (ae && ae !== document.body) return;
			if (Date.now() - lastFocused.time > 30000) return;
			const anc = lastFocused.anc.find((a) => a.isConnected);
			lastFocused = null;
			if (!anc) return;
			let target = null;
			roots.some((r) => anc.contains(r) && (target = tabbables(r)[0] || (r.matches(FOCUSABLE_SEL) && r.tabIndex >= 0 ? r : null)));
			if (!target) target = tabbables(anc)[0];
			if (target) target.focus();
		},
	};

	/* =====================================================================
	 * Module 10: Dynamic content (MutationObserver, childList only, batched)
	 * ===================================================================== */
	let mo = null;
	let pending = new Set();
	let flushTimer = 0;
	let firstQueued = 0;
	function isOwnNode(n) { return n.nodeType === 1 && !!n.closest('[' + OWN + ']'); }
	const dynamic = {
		start() {
			mo = new MutationObserver(this.onMutations.bind(this));
			mo.observe(document.body, { childList: true, subtree: true });
		},
		onMutations(records) {
			let removed = false;
			records.forEach((r) => {
				if (r.target.nodeType === 1 && isOwnNode(r.target)) return;
				r.addedNodes.forEach((n) => {
					const el = n.nodeType === 1 ? n : n.nodeType === 3 ? n.parentElement : null;
					if (el && !isOwnNode(el)) pending.add(el);
				});
				if (r.removedNodes.length) removed = true;
			});
			if (pending.size || removed) this.schedule();
		},
		schedule() {
			const now = Date.now();
			if (!firstQueued) firstQueued = now;
			clearTimeout(flushTimer);
			timers.delete(flushTimer);
			flushTimer = later(() => this.flush(), now - firstQueued > 800 ? 0 : 120);
		},
		flush() {
			firstQueued = 0;
			let roots = Array.from(pending).filter((el) => el.isConnected);
			pending.clear();
			if (roots.length > 300) roots = [document.body];
			roots = roots.filter((el) => !roots.some((o) => o !== el && o.contains(el)));
			if (roots.length) runScan(roots, 'fix');
			if (modOn('forms')) safe(() => forms.onAdded(roots))();
			if (modOn('focus')) safe(() => focusMod.checkLost(roots))();
			if (modOn('dialogs')) safe(() => dialogs.onMutations())();
		},
		stop() {
			if (mo) mo.disconnect();
			mo = null;
			pending.clear();
		},
	};

	/* =====================================================================
	 * Orchestration and public API (Module 11: diagnostics)
	 * ===================================================================== */
	const SCANNERS = [
		['images', images], ['carousels', carouselMod], ['names', names], ['interactive', interactive], ['keyboard', keyboard],
		['navigation', navigation], ['forms', forms], ['dialogs', dialogs], ['tabs', tabs], ['focus', focusMod],
	];
	function runScan(roots, mode) {
		const prev = runMode;
		runMode = mode;
		try {
			roots.forEach((root) => {
				const isDoc = root === document || root === document.body;
				const r = root === document ? document.body : root;
				SCANNERS.forEach((pair) => { if (modOn(pair[0])) safe(() => pair[1].scan(r, isDoc))(); });
				if (modOn('navigation') || modOn('tabs')) safe(() => disclosure.scan(r))();
			});
		} finally {
			runMode = prev;
		}
	}
	function configure(user) {
		cfg = merge(clone(DEFAULTS), window.AccessibilityEnhancerConfig || {}, user || {});
		const sels = [].concat(cfg.exclude || []).map(norm).filter((s) => {
			if (!s) return false;
			try { document.querySelector(s); return true; } catch (e) { warn('Invalid exclude selector ignored:', s); return false; }
		});
		excludeSel = sels.join(', ');
		try { closeRe = new RegExp(cfg.closePattern, 'i'); } catch (e) { closeRe = new RegExp(DEFAULTS.closePattern, 'i'); }
		try { if (/[?&]a11y-audit(=|&|$)/.test(location.search)) { cfg.mode = 'audit'; cfg.debug = true; } } catch (e) { /* ignore */ }
	}
	const SEV = { critical: 0, serious: 1, moderate: 2, minor: 3 };
	function summarize(list) {
		const s = { total: list.length, critical: 0, serious: 0, moderate: 0, minor: 0, autoFixable: 0, fixed: 0, manual: 0 };
		list.forEach((i) => { s[i.severity]++; if (i.autoFixable) s.autoFixable++; if (i.fixed) s.fixed++; else s.manual++; });
		return s;
	}
	function printReport(title, list) {
		if (!window.console) return;
		const s = summarize(list);
		const head = '[A11y Enhancer] ' + title + ': ' + s.total + ' issue(s): ' + s.critical + ' critical, ' + s.serious + ' serious, ' + s.moderate + ' moderate, ' + s.minor + ' minor.';
		(console.groupCollapsed || console.log).call(console, head);
		if (console.table) {
			console.table(list.map((i) => ({ severity: i.severity, issue: i.id, wcag: i.wcag.join(' '), element: i.element, message: i.message, fix: i.fixed ? 'fixed' : i.autoFixable ? 'auto-fixable' : 'manual' })));
		}
		list.filter((i) => i.node && SEV[i.severity] <= 1 && !i.fixed).slice(0, 50).forEach((i) => console.log(i.severity.toUpperCase() + ' ' + i.id + ':', i.node, '->', i.recommendation));
		console.log('Automated checks find only part of WCAG issues. Manual keyboard and screen reader testing is still required.');
		if (console.groupEnd) console.groupEnd();
	}

	const api = {
		version: VERSION,
		get active() { return active; },
		init(user) {
			if (active) return api;
			configure(user);
			if (cfg.mode === 'audit') { api.audit({ log: true }); return api; }
			active = true;
			runMode = 'fix';
			liveIssues = [];
			reported = new WeakMap();
			reportedKeys = new Set();
			ensureLive();
			runScan([document], 'fix');
			[['interactive', interactive], ['forms', forms], ['dialogs', dialogs], ['tabs', tabs], ['focus', focusMod], ['dynamic', dynamic]].forEach((p) => {
				if (modOn(p[0])) safe(() => p[1].start())();
			});
			if (modOn('navigation') || modOn('tabs')) disclosure.start();
			if (cfg.debug) api.audit({ log: true });
			if (cfg.report && cfg.report.url && cfg.report.nonce) later(() => api.sendReport(), 4000);
			try { document.dispatchEvent(new CustomEvent('a11y-enhancer:ready', { detail: { changes: api.changes().length } })); } catch (e) { /* ignore */ }
			return api;
		},
		// Send what was fixed and what still needs work to the WordPress admin report (no console output).
		// Throttled per page and tab; never sends form values (snippets are redacted).
		sendReport(force) {
			if (!active || !cfg.report || !cfg.report.url) return false;
			const page = location.origin + location.pathname + location.search.replace(/([?&])(pk_a11y_scan|a11y-audit)(=[^&]*)?/g, '$1').replace(/[?&]+$/, '');
			const tKey = 'pkA11yReport:' + page;
			try {
				if (!force && Date.now() - Number(sessionStorage.getItem(tKey) || 0) < 10 * 60 * 1000) return false;
				sessionStorage.setItem(tKey, String(Date.now()));
			} catch (e) { /* storage blocked: send anyway */ }
			const pick = (i) => ({ id: i.id, severity: i.severity, message: i.message, element: i.element, snippet: i.snippet, recommendation: i.recommendation, wcag: i.wcag, applied: i.applied || '', review: !!i.review });
			const remaining = api.audit({ log: false }).issues.filter((i) => !i.fixed);
			const payload = {
				url: page,
				label: document.title,
				viewport: window.innerWidth < 768 ? 'mobile' : 'desktop',
				source: 'auto',
				enhancer: true,
				fixes: api.changes().slice(0, 150).map(pick),
				manual: remaining.slice(0, 150).map(pick),
				fixed: api.changes().length,
			};
			const body = new FormData();
			body.append('action', 'pk_a11y_report');
			body.append('nonce', cfg.report.nonce);
			body.append('result', JSON.stringify(payload));
			try { fetch(cfg.report.url, { method: 'POST', body: body, credentials: 'same-origin', keepalive: true }).catch(() => {}); } catch (e) { /* ignore */ }
			return true;
		},
		audit(options) {
			options = options || {};
			if (!cfg) configure();
			const prevSink = sink;
			const prevReported = reported;
			const prevKeys = reportedKeys;
			sink = [];
			reported = new WeakMap();
			reportedKeys = new Set();
			let list;
			try {
				runScan([options.root || document], 'audit');
				list = sink.concat(runtimeIssues.filter((i) => !i.fixed));
			} finally {
				sink = prevSink;
				reported = prevReported;
				reportedKeys = prevKeys;
			}
			list.sort((a, b) => SEV[a.severity] - SEV[b.severity]);
			const result = { summary: summarize(list), issues: list };
			if (options.log !== false && (options.log || cfg.debug)) printReport(active ? 'Remaining after fixes' : 'Audit', list);
			return result;
		},
		refresh(root) {
			if (!active) return api;
			runScan([root && root.nodeType === 1 ? root : document], 'fix');
			return api;
		},
		changes() { return liveIssues.concat(runtimeIssues).filter((i) => i.fixed); },
		issues() { return liveIssues.concat(runtimeIssues); },
		report() { printReport('All findings this session', api.issues()); return api.issues(); },
		destroy() {
			if (!active) return api;
			active = false;
			dynamic.stop();
			observers.forEach((o) => o.disconnect());
			listeners.forEach((l) => l[0].removeEventListener(l[1], l[2], l[3]));
			timers.forEach((t) => clearTimeout(t));
			for (let i = journal.length - 1; i >= 0; i--) {
				const j = journal[i];
				if (j.prev === null) j.el.removeAttribute(j.name); else j.el.setAttribute(j.name, j.prev);
			}
			created.forEach((n) => { if (n.parentNode) n.parentNode.removeChild(n); });
			journal = []; created = []; listeners = []; observers = []; timers = new Set();
			owned = new WeakMap(); reported = new WeakMap(); reportedKeys = new Set(); liveIssues = []; runtimeIssues = [];
			activation = new WeakSet(); invalidOwned = new WeakSet(); watched = new WeakMap(); roving = new WeakSet();
			modalStack = []; disclosures.clear(); carousels.clear(); errorLinks.clear(); pendingForm = null; lastFocused = null;
			live.polite = live.assertive = null;
			runMode = 'audit';
			return api;
		},
	};

	window.AccessibilityEnhancer = api;

	configure();
	if (cfg.autoInit !== false) {
		if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => api.init(), { once: true });
		else api.init();
	}
})(window, document);
