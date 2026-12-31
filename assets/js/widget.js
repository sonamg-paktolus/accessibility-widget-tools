/**
 * Paktolus Accessibility Widget – accessibility preferences widget.
 * Vanilla JS, no dependencies. Rendered inside a Shadow DOM so theme CSS cannot break it.
 */
(function () {
	'use strict';

	const cfg = window.PaktolusA11yConfig;
	if (!cfg || !document.body || document.getElementById('pk-a11y-root')) {
		return;
	}

	const t = cfg.i18n || {};
	const features = cfg.features || {};
	const STORAGE_KEY = cfg.storageKey || 'pkA11y:v1';
	const HOST_ID = 'pk-a11y-root';
	const CLASS_PREFIX = 'pk-a11y-';
	const docEl = document.documentElement;

	const TTS_SUPPORTED = !!(window.speechSynthesis && window.SpeechSynthesisUtterance);
	const TTS_RATES = [0.75, 1, 1.25, 1.5, 1.75];

	const FONT_SCALES = [1, 1.1, 1.2, 1.35, 1.5];
	const CONTRAST_MODES = ['dark', 'light', 'high', 'invert', 'mono', 'lowsat', 'highsat'];

	const DEFAULTS = {
		fontSize: 0,
		lineHeight: 0,
		letterSpacing: 0,
		wordSpacing: 0,
		readableFont: false,
		alignLeft: false,
		highlightLinks: false,
		highlightHeadings: false,
		contrast: '',
		bigCursor: false,
		readingGuide: false,
		readingMask: false,
		stopAnimations: false,
		hideImages: false,
		highlightFocus: false,
		readOnClick: false,
		ttsRate: 1,
		dyslexiaFont: false,
		tooltips: false,
		oversized: false,
		widgetSide: '', // '' = admin default, or 'left' / 'right' when the visitor moved it.
		profile: '',
	};

	/** State key -> admin feature switch. */
	const FEATURE_OF = {
		fontSize: 'font_size',
		lineHeight: 'line_height',
		letterSpacing: 'letter_spacing',
		wordSpacing: 'word_spacing',
		readableFont: 'readable_font',
		alignLeft: 'align_left',
		highlightLinks: 'highlight_links',
		highlightHeadings: 'highlight_headings',
		contrast: 'contrast',
		bigCursor: 'big_cursor',
		readingGuide: 'reading_guide',
		readingMask: 'reading_mask',
		stopAnimations: 'stop_animations',
		hideImages: 'hide_images',
		highlightFocus: 'highlight_focus',
		readOnClick: 'text_to_speech',
		dyslexiaFont: 'dyslexia_font',
		tooltips: 'tooltips',
		oversized: 'oversized_widget',
		widgetSide: 'move_hide',
		ttsRate: 'text_to_speech',
	};

	const MAX = { fontSize: FONT_SCALES.length - 1, lineHeight: 3, letterSpacing: 3, wordSpacing: 3, ttsRate: TTS_RATES.length - 1 };

	const PROFILES = [
		{ id: 'vision', label: t.profileVision, icon: 'eye', set: { fontSize: 2, readableFont: true, contrast: 'high', highlightLinks: true, highlightHeadings: true, bigCursor: true } },
		{ id: 'dyslexia', label: t.profileDyslexia, icon: 'book', set: { dyslexiaFont: true, readableFont: true, lineHeight: 2, letterSpacing: 2, wordSpacing: 2, alignLeft: true, highlightLinks: true } },
		{ id: 'adhd', label: t.profileAdhd, icon: 'target', set: { readingMask: true, stopAnimations: true, contrast: 'lowsat' } },
		{ id: 'seizure', label: t.profileSeizure, icon: 'bolt', set: { stopAnimations: true, contrast: 'lowsat' } },
		{ id: 'keyboard', label: t.profileKeyboard, icon: 'keyboard', set: { highlightFocus: true, highlightLinks: true, highlightHeadings: true } },
	];

	const STEPPERS = [
		{ key: 'fontSize', label: t.fontSize, format: (v) => Math.round(FONT_SCALES[v] * 100) + '%' },
		{ key: 'lineHeight', label: t.lineHeight, format: levelLabel },
		{ key: 'letterSpacing', label: t.letterSpacing, format: levelLabel },
		{ key: 'wordSpacing', label: t.wordSpacing, format: levelLabel },
	];
	const RATE_STEPPER = { key: 'ttsRate', label: t.readingSpeed, format: (v) => TTS_RATES[v] + '×' };
	const ALL_STEPPERS = STEPPERS.concat([RATE_STEPPER]);

	/** Elements that are links or controls: read-on-click leaves these alone so they keep working. */
	const INTERACTIVE = 'a[href], button, input, select, textarea, summary, label, [role="button"], [role="link"], [role="menuitem"], [role="tab"], [contenteditable="true"]';

	const CONTENT_TOGGLES = [
		{ key: 'readableFont', label: t.readableFont, icon: 'font' },
		{ key: 'dyslexiaFont', label: t.dyslexiaFont, icon: 'dyslexia' },
		{ key: 'alignLeft', label: t.alignLeft, icon: 'alignLeft' },
		{ key: 'highlightLinks', label: t.highlightLinks, icon: 'link' },
		{ key: 'highlightHeadings', label: t.highlightHeadings, icon: 'heading' },
	];

	const CONTRASTS = [
		{ id: 'dark', label: t.contrastDark, icon: 'moon' },
		{ id: 'light', label: t.contrastLight, icon: 'sun' },
		{ id: 'high', label: t.contrastHigh, icon: 'contrast' },
		{ id: 'invert', label: t.contrastInvert, icon: 'invert' },
		{ id: 'mono', label: t.contrastMono, icon: 'dropOutline' },
		{ id: 'lowsat', label: t.contrastLowsat, icon: 'dropHalf' },
		{ id: 'highsat', label: t.contrastHighsat, icon: 'drop' },
	];

	const ORIENTATION_TOGGLES = [
		{ key: 'bigCursor', label: t.bigCursor, icon: 'cursor' },
		{ key: 'readingGuide', label: t.readingGuide, icon: 'guide' },
		{ key: 'readingMask', label: t.readingMask, icon: 'mask' },
		{ key: 'stopAnimations', label: t.stopAnimations, icon: 'pause' },
		{ key: 'hideImages', label: t.hideImages, icon: 'noImage' },
		{ key: 'highlightFocus', label: t.highlightFocus, icon: 'focus' },
		{ key: 'tooltips', label: t.tooltips, icon: 'tooltip' },
	];

	/* ------------------------------------------------------------------ */
	/* Icons (static markup, 24×24, stroke = currentColor)                 */
	/* ------------------------------------------------------------------ */

	const ICONS = {
		person: '<circle cx="12" cy="4.5" r="2" fill="currentColor" stroke="none"/><path d="M5 9l7 1.5L19 9M12 10.5V15m0 0l-3 6m3-6l3 6"/>',
		close: '<path d="M6 6l12 12M18 6L6 18"/>',
		reset: '<path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4"/>',
		check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
		font: '<path d="M4 19l5-14 5 14M6 14h6M16 19v-6.5a2.5 2.5 0 0 1 5 0V19m0-3.5h-5"/>',
		alignLeft: '<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>',
		link: '<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/>',
		heading: '<path d="M6 5v14M18 5v14M6 12h12"/>',
		moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
		sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
		contrast: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/>',
		invert: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 21L21 3v15a3 3 0 0 1-3 3z" fill="currentColor"/>',
		dropOutline: '<path d="M12 3l5.5 6.5a7 7 0 1 1-11 0z"/>',
		dropHalf: '<path d="M12 3l5.5 6.5a7 7 0 1 1-11 0z"/><path d="M12 3v18a7 7 0 0 1-5.5-11.5z" fill="currentColor"/>',
		drop: '<path d="M12 3l5.5 6.5a7 7 0 1 1-11 0z" fill="currentColor"/>',
		cursor: '<path d="M6 3v15l4-3.8 3 6.8 3-1.4-3-6.6h6z"/>',
		guide: '<path d="M3 6h18M3 18h18" opacity=".45"/><rect x="2" y="10" width="20" height="4" rx="1" fill="currentColor" stroke="none"/>',
		mask: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18"/><path d="M3 3h18v6H3zM3 15h18v6H3z" fill="currentColor" opacity=".35" stroke="none"/>',
		pause: '<circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/>',
		noImage: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 16l5-5 4 4M3 3l18 18"/>',
		focus: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/><rect x="9" y="9" width="6" height="6" rx="1"/>',
		eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
		book: '<path d="M3 5h6a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H3zM21 5h-6a3 3 0 0 0-3 3v12a2 2 0 0 1 2-2h7z"/>',
		target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
		bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
		keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
		play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>',
		pauseSolid: '<rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none"/>',
		stopSolid: '<rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" stroke="none"/>',
		speaker: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
		dyslexia: '<text x="2" y="18" font-size="15" font-family="Verdana, sans-serif" font-weight="700" fill="currentColor" stroke="none">Df</text>',
		tooltip: '<path d="M4 4h16v12H9l-5 4z"/><path d="M12 8v.01M12 11v3"/>',
		structure: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
		back: '<path d="M15 5l-7 7 7 7"/>',
		move: '<path d="M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4"/>',
		hide: '<path d="M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3.2 3.8M6.6 7.6A17 17 0 0 0 2 12s4 6 10 6a9.6 9.6 0 0 0 4.4-1.1"/>',
	};

	function icon(name, cls) {
		const span = document.createElement('span');
		span.className = cls || 'ico';
		span.setAttribute('aria-hidden', 'true');
		span.innerHTML =
			'<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false">' +
			(ICONS[name] || '') +
			'</svg>';
		return span;
	}

	/* ------------------------------------------------------------------ */
	/* Helpers                                                             */
	/* ------------------------------------------------------------------ */

	function levelLabel(v) {
		return [t.levelDefault, t.levelMedium, t.levelLarge, t.levelXLarge][v] || '';
	}

	function clamp(n, min, max) {
		return Math.min(max, Math.max(min, n));
	}

	function enabled(key) {
		const f = FEATURE_OF[key];
		if (f === 'text_to_speech' && !TTS_SUPPORTED) return false;
		return !f || features[f] !== false;
	}

	function truncate(str, n) {
		str = String(str || '').replace(/\s+/g, ' ').trim();
		return str.length > n ? str.slice(0, n - 1) + '…' : str;
	}

	function prefersReducedMotion() {
		return state.stopAnimations || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
	}

	function isVisible(el) {
		if (el.closest('[aria-hidden="true"], [hidden], [inert]')) return false;
		if (typeof el.checkVisibility === 'function') {
			return el.checkVisibility({ visibilityProperty: true, checkVisibilityCSS: true });
		}
		return el.getClientRects().length > 0;
	}

	function textOf(id) {
		const el = id && document.getElementById(id);
		return el ? el.textContent : '';
	}

	/** Best-effort accessible name, read aloud when a control gets keyboard focus. */
	function accessibleName(el) {
		const labelledby = (el.getAttribute('aria-labelledby') || '').split(/\s+/).map(textOf).join(' ');
		let name = el.getAttribute('aria-label') || labelledby || el.getAttribute('alt') || '';
		if (!name && el.labels && el.labels.length) name = el.labels[0].textContent;
		if (!name) name = el.innerText || el.value || el.getAttribute('placeholder') || el.getAttribute('title') || '';
		return truncate(name, 120);
	}

	function h(tag, attrs, children) {
		const el = document.createElement(tag);
		Object.keys(attrs || {}).forEach((k) => {
			const v = attrs[k];
			if (v === false || v == null) return;
			if (k === 'class') el.className = v;
			else if (k === 'text') el.textContent = v;
			else el.setAttribute(k, v === true ? '' : String(v));
		});
		(children || []).forEach((c) => c && el.append(c));
		return el;
	}

	function format(str, value) {
		return String(str || '').replace('%s', value);
	}

	/** Pick black or white text for a given background hex color. */
	function onColor(hex) {
		const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
		if (!m) return '#fff';
		const n = parseInt(m[1], 16);
		const lin = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
			c /= 255;
			return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
		});
		const L = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
		return L > 0.179 ? '#000' : '#fff';
	}

	/* ------------------------------------------------------------------ */
	/* State + persistence                                                 */
	/* ------------------------------------------------------------------ */

	function sanitize(raw) {
		const s = Object.assign({}, DEFAULTS);
		if (raw && typeof raw === 'object') {
			Object.keys(DEFAULTS).forEach((k) => {
				const v = raw[k];
				const d = DEFAULTS[k];
				if (typeof d === 'number' && typeof v === 'number' && isFinite(v)) {
					s[k] = clamp(Math.round(v), 0, MAX[k]);
				} else if (typeof d === 'boolean' && typeof v === 'boolean') {
					s[k] = v;
				} else if (k === 'widgetSide' && (v === 'left' || v === 'right')) {
					s[k] = v;
				} else if (k === 'contrast' && CONTRAST_MODES.indexOf(v) !== -1) {
					s[k] = v;
				} else if (k === 'profile' && PROFILES.some((p) => p.id === v)) {
					s[k] = v;
				}
			});
		}
		Object.keys(FEATURE_OF).forEach((k) => {
			if (!enabled(k)) s[k] = DEFAULTS[k];
		});
		if (features.profiles === false) s.profile = '';
		return s;
	}

	function isDefault(s) {
		return Object.keys(DEFAULTS).every((k) => s[k] === DEFAULTS[k]);
	}

	function computeClasses(s) {
		const c = [];
		if (s.lineHeight) c.push('lh-' + s.lineHeight);
		if (s.letterSpacing) c.push('ls-' + s.letterSpacing);
		if (s.wordSpacing) c.push('ws-' + s.wordSpacing);
		if (s.readableFont) c.push('readable-font');
		if (s.alignLeft) c.push('align-left');
		if (s.highlightLinks) c.push('highlight-links');
		if (s.highlightHeadings) c.push('highlight-headings');
		if (s.contrast) c.push('contrast-' + s.contrast);
		if (s.bigCursor) c.push('big-cursor');
		if (s.stopAnimations) c.push('stop-animations');
		if (s.hideImages) c.push('hide-images');
		if (s.highlightFocus) c.push('highlight-focus');
		if (s.readOnClick) c.push('read-on-click');
		if (s.dyslexiaFont) c.push('dyslexia-font');
		return c.map((n) => CLASS_PREFIX + n);
	}

	function load() {
		try {
			const data = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
			return sanitize(data && data.state);
		} catch (e) {
			return sanitize(null);
		}
	}

	function save() {
		try {
			if (isDefault(state)) {
				window.localStorage.removeItem(STORAGE_KEY);
			} else {
				window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: state, classes: computeClasses(state) }));
			}
		} catch (e) {
			/* Storage unavailable (private mode, blocked): settings last for this page view only. */
		}
	}

	let state = load();

	/* ------------------------------------------------------------------ */
	/* Font scaling                                                        */
	/* Scales each element's own computed size, so px, em and rem themes   */
	/* all respond. Inline originals are restored on reset.                */
	/* ------------------------------------------------------------------ */

	const fontScaler = (function () {
		const originals = new Map(); // el -> { value, priority }
		let current = 1;
		let observer = null;

		function skip(el) {
			return (
				el.id === HOST_ID ||
				el instanceof SVGElement ||
				/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|BR|IFRAME|LINK|META)$/.test(el.tagName)
			);
		}

		function targets() {
			const list = [];
			Array.prototype.forEach.call(document.body.children, (child) => {
				if (child.id === HOST_ID || child.id === 'wpadminbar' || skip(child)) return;
				list.push(child);
				Array.prototype.forEach.call(child.getElementsByTagName('*'), (el) => {
					if (!skip(el)) list.push(el);
				});
			});
			return list;
		}

		function restore() {
			originals.forEach((o, el) => {
				if (o.value) el.style.setProperty('font-size', o.value, o.priority);
				else el.style.removeProperty('font-size');
			});
			originals.clear();
		}

		function scaleEl(el, px, scale) {
			originals.set(el, {
				value: el.style.getPropertyValue('font-size'),
				priority: el.style.getPropertyPriority('font-size'),
			});
			el.style.setProperty('font-size', (px * scale).toFixed(2) + 'px', 'important');
		}

		/** Content added later (menus, AJAX): scale only elements that set their own size. */
		function onMutations(mutations) {
			mutations.forEach((m) => {
				m.addedNodes.forEach((node) => {
					if (node.nodeType !== 1 || skip(node) || node.closest('#wpadminbar')) return;
					const all = [node].concat(Array.prototype.slice.call(node.getElementsByTagName('*')));
					all.forEach((el) => {
						if (skip(el) || originals.has(el) || !el.parentElement) return;
						const own = parseFloat(getComputedStyle(el).fontSize);
						const parent = parseFloat(getComputedStyle(el.parentElement).fontSize);
						if (own && Math.abs(own - parent) > 0.01) scaleEl(el, own, current);
					});
				});
			});
		}

		function set(scale) {
			if (scale === current && (scale === 1 || originals.size)) return;
			restore();
			current = scale;
			if (observer) {
				observer.disconnect();
				observer = null;
			}
			if (scale === 1) return;

			// Read every size first, then write, to avoid layout thrashing.
			const els = targets();
			const sizes = els.map((el) => parseFloat(getComputedStyle(el).fontSize));
			els.forEach((el, i) => {
				if (sizes[i]) scaleEl(el, sizes[i], scale);
			});

			observer = new MutationObserver(onMutations);
			observer.observe(document.body, { childList: true, subtree: true });
		}

		return { set: set };
	})();

	/* ------------------------------------------------------------------ */
	/* Build the widget                                                    */
	/* ------------------------------------------------------------------ */

	const host = h('div', { id: HOST_ID });
	const shadow = host.attachShadow({ mode: 'open' });

	const POSITIONS = ['bottom-right', 'bottom-left', 'middle-right', 'middle-left'];
	const basePosition = POSITIONS.indexOf(cfg.position) !== -1 ? cfg.position : 'bottom-right';
	const SHORTCUT = 'Alt+A';
	const wrap = h('div', { class: 'wrap pos-' + basePosition });

	/** Admin position, with the side swapped if the visitor moved the widget. */
	function currentPosition() {
		const vertical = basePosition.split('-')[0];
		return state.widgetSide ? vertical + '-' + state.widgetSide : basePosition;
	}

	function currentSide() {
		return currentPosition().split('-')[1];
	}

	function applyPosition() {
		POSITIONS.forEach((p) => wrap.classList.remove('pos-' + p));
		wrap.classList.add('pos-' + currentPosition());
		wrap.classList.toggle('xl', !!state.oversized);
	}
	wrap.style.setProperty('--a11y-primary', cfg.color || '#1a56db');
	wrap.style.setProperty('--a11y-on-primary', onColor(cfg.color || '#1a56db'));
	wrap.style.setProperty('--a11y-offset', clamp(parseInt(cfg.offset, 10) || 0, 0, 200) + 'px');
	wrap.style.visibility = 'hidden'; // Shown once the stylesheet loads (no unstyled flash).

	const stylesheet = h('link', { rel: 'stylesheet', href: cfg.cssUrl });
	stylesheet.addEventListener('load', () => (wrap.style.visibility = ''));
	stylesheet.addEventListener('error', () => (wrap.style.visibility = ''));

	const trigger = h('button', {
		type: 'button',
		class: 'trigger',
		'aria-label': t.openMenu,
		title: features.shortcut !== false ? t.openMenu + ' (' + SHORTCUT + ')' : t.openMenu,
		'aria-expanded': 'false',
		'aria-controls': 'pk-a11y-panel',
		'aria-keyshortcuts': features.shortcut !== false ? SHORTCUT : false,
	}, [icon('person', 'trigger-ico'), h('span', { class: 'badge', 'aria-hidden': 'true' })]);

	const closeBtn = h('button', { type: 'button', class: 'icon-btn', 'data-action': 'close', 'aria-label': t.closeMenu, title: t.closeMenu }, [icon('close')]);

	function card(attrs, label, iconName) {
		return h('button', Object.assign({ type: 'button', class: 'card', 'aria-pressed': 'false' }, attrs), [
			icon(iconName),
			h('span', { class: 'card-label', text: label }),
			icon('check', 'check'),
		]);
	}

	function section(id, title, children) {
		return h('section', { class: 'section', 'aria-labelledby': id }, [h('h3', { id: id, class: 'section-title', text: title })].concat(children));
	}

	const sections = [];

	if (features.profiles !== false) {
		const profileCards = PROFILES.filter((p) => Object.keys(p.set).some(enabled)).map((p) => card({ 'data-profile': p.id }, p.label, p.icon));
		if (profileCards.length) sections.push(section('pk-a11y-sec-profiles', t.profiles, [h('div', { class: 'grid' }, profileCards)]));
	}

	// Text to speech.
	if (enabled('readOnClick')) {
		const rateLabelId = 'pk-a11y-lbl-ttsRate';
		sections.push(
			section('pk-a11y-sec-audio', t.audio, [
				h('div', { class: 'tts-controls' }, [
					h('button', { type: 'button', class: 'tts-btn tts-main', 'data-tts': 'toggle', 'data-labelled': '1' }),
					h('button', { type: 'button', class: 'tts-btn', 'data-tts': 'stop', 'aria-label': t.stopReading, title: t.stopReading }, [icon('stopSolid'), h('span', { text: t.stop })]),
				]),
				h('div', { class: 'stepper', role: 'group', 'aria-labelledby': rateLabelId }, [
					h('span', { id: rateLabelId, class: 'stepper-label', text: RATE_STEPPER.label }),
					h('div', { class: 'stepper-ctrl' }, [
						h('button', { type: 'button', class: 'step-btn', 'data-step': 'ttsRate', 'data-dir': '-1', 'aria-label': t.decrease + ': ' + RATE_STEPPER.label, text: '−' }),
						h('output', { class: 'step-value', 'data-value': 'ttsRate', 'aria-live': 'polite' }),
						h('button', { type: 'button', class: 'step-btn', 'data-step': 'ttsRate', 'data-dir': '1', 'aria-label': t.increase + ': ' + RATE_STEPPER.label, text: '+' }),
					]),
				]),
				h('div', { class: 'grid' }, [card({ 'data-toggle': 'readOnClick' }, t.readOnClick, 'speaker')]),
			])
		);
	}

	const contentChildren = [];
	STEPPERS.filter((s) => enabled(s.key)).forEach((s) => {
		const labelId = 'pk-a11y-lbl-' + s.key;
		contentChildren.push(
			h('div', { class: 'stepper', role: 'group', 'aria-labelledby': labelId }, [
				h('span', { id: labelId, class: 'stepper-label', text: s.label }),
				h('div', { class: 'stepper-ctrl' }, [
					h('button', { type: 'button', class: 'step-btn', 'data-step': s.key, 'data-dir': '-1', 'aria-label': t.decrease + ': ' + s.label, text: '−' }),
					h('output', { class: 'step-value', 'data-value': s.key, 'aria-live': 'polite' }),
					h('button', { type: 'button', class: 'step-btn', 'data-step': s.key, 'data-dir': '1', 'aria-label': t.increase + ': ' + s.label, text: '+' }),
				]),
			])
		);
	});
	const contentCards = CONTENT_TOGGLES.filter((c) => enabled(c.key)).map((c) => card({ 'data-toggle': c.key }, c.label, c.icon));
	if (contentCards.length) contentChildren.push(h('div', { class: 'grid' }, contentCards));
	if (contentChildren.length) sections.push(section('pk-a11y-sec-content', t.content, contentChildren));

	if (enabled('contrast')) {
		sections.push(
			section('pk-a11y-sec-color', t.color, [
				h('div', { class: 'grid' }, CONTRASTS.map((c) => card({ 'data-contrast': c.id }, c.label, c.icon))),
			])
		);
	}

	const orientationCards = ORIENTATION_TOGGLES.filter((c) => enabled(c.key)).map((c) => card({ 'data-toggle': c.key }, c.label, c.icon));
	let structureCard = null;
	if (features.page_structure !== false) {
		// Opens a view rather than toggling a setting, so no aria-pressed.
		structureCard = card({ 'data-action': 'structure', 'aria-pressed': false, 'aria-haspopup': 'true' }, t.pageStructure, 'structure');
		orientationCards.push(structureCard);
	}
	if (orientationCards.length) sections.push(section('pk-a11y-sec-orientation', t.orientation, [h('div', { class: 'grid' }, orientationCards)]));

	// Oversized widget switch (top of the panel, like a display preference).
	if (enabled('oversized')) {
		sections.unshift(
			h('div', { class: 'switch-row' }, [
				h('span', { id: 'pk-a11y-lbl-xl', class: 'switch-label' }, [h('span', { class: 'xl-badge', 'aria-hidden': 'true', text: 'XL' }), h('span', { text: t.oversized })]),
				h('button', { type: 'button', class: 'switch', role: 'switch', 'aria-checked': 'false', 'aria-labelledby': 'pk-a11y-lbl-xl', 'data-toggle': 'oversized' }, [h('span', { class: 'switch-knob', 'aria-hidden': 'true' })]),
			])
		);
	}

	const footChildren = [
		h('button', { type: 'button', class: 'reset-btn', 'data-action': 'reset' }, [icon('reset'), h('span', { text: t.reset })]),
	];
	if (cfg.statementUrl && /^https?:\/\//i.test(cfg.statementUrl)) {
		footChildren.push(h('a', { href: cfg.statementUrl, text: t.statement }));
	}
	let moveBtn = null;
	if (enabled('widgetSide')) {
		moveBtn = h('button', { type: 'button', class: 'link-btn', 'data-action': 'move' });
		footChildren.push(
			h('div', { class: 'foot-row' }, [
				moveBtn,
				h('button', { type: 'button', class: 'link-btn', 'data-action': 'hide' }, [icon('hide'), h('span', { text: t.hideWidget })]),
			])
		);
	}

	const headChildren = [h('h2', { id: 'pk-a11y-title', text: t.title })];
	if (features.shortcut !== false) headChildren.push(h('span', { class: 'kbd-hint', 'aria-hidden': 'true', text: SHORTCUT }));

	const panelBody = h('div', { class: 'body' }, sections);

	// Page structure view (replaces the body while open).
	const structureList = h('div', { class: 'structure-list' });
	const structureTabs = h('div', { class: 'structure-tabs', role: 'group', 'aria-label': t.pageStructure }, [
		h('button', { type: 'button', class: 'tab-btn', 'data-structure': 'headings', 'aria-pressed': 'true', text: t.headings }),
		h('button', { type: 'button', class: 'tab-btn', 'data-structure': 'landmarks', 'aria-pressed': 'false', text: t.landmarks }),
		h('button', { type: 'button', class: 'tab-btn', 'data-structure': 'links', 'aria-pressed': 'false', text: t.links }),
	]);
	const structureBack = h('button', { type: 'button', class: 'link-btn', 'data-action': 'structure-back' }, [icon('back'), h('span', { text: t.back })]);
	const structureView = h('div', { class: 'body structure', hidden: true }, [
		structureBack,
		h('h3', { class: 'section-title', id: 'pk-a11y-structure-title', text: t.pageStructure }),
		structureTabs,
		structureList,
	]);

	const panel = h('div', { id: 'pk-a11y-panel', class: 'panel', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'pk-a11y-title', hidden: true }, [
		h('div', { class: 'head' }, [h('div', { class: 'head-title' }, headChildren), closeBtn]),
		panelBody,
		structureView,
		h('div', { class: 'foot' }, footChildren),
	]);

	const guide = h('div', { class: 'guide', hidden: true, 'aria-hidden': 'true' });
	const maskTop = h('div', { class: 'mask mask-top', hidden: true, 'aria-hidden': 'true' });
	const maskBottom = h('div', { class: 'mask mask-bottom', hidden: true, 'aria-hidden': 'true' });
	const live = h('div', { class: 'sr-only', 'aria-live': 'polite', 'aria-atomic': 'true' });

	// Floating player, visible while reading so it can be controlled with the panel closed.
	const playerStatus = h('span', { class: 'player-status' });
	const player = h('div', { class: 'player', role: 'group', 'aria-label': t.ttsPlayer, hidden: true }, [
		icon('speaker'),
		playerStatus,
		h('button', { type: 'button', class: 'player-btn', 'data-tts': 'toggle' }),
		h('button', { type: 'button', class: 'player-btn', 'data-tts': 'stop', 'aria-label': t.stopReading, title: t.stopReading }, [icon('stopSolid')]),
	]);
	const toast = h('div', { class: 'toast', hidden: true, 'aria-hidden': 'true' });

	// Visual only: screen readers already get these labels from the page itself.
	const tooltipEl = h('div', { class: 'tooltip', hidden: true, 'aria-hidden': 'true' });

	wrap.append(trigger, panel, player, toast, tooltipEl, guide, maskTop, maskBottom, live);
	shadow.append(stylesheet, wrap);
	document.body.appendChild(host);

	let toastTimer = 0;
	/** Short visual message (screen readers get the same text through `announce`). */
	function showToast(msg) {
		toast.textContent = msg;
		toast.hidden = false;
		window.clearTimeout(toastTimer);
		toastTimer = window.setTimeout(() => (toast.hidden = true), 3500);
	}

	/* ------------------------------------------------------------------ */
	/* Text to speech (Web Speech API – free, runs in the browser)         */
	/* ------------------------------------------------------------------ */

	const tts = (function () {
		const synth = window.speechSynthesis;
		const BLOCKS = 'h1, h2, h3, h4, h5, h6, p, li, blockquote, figcaption, dt, dd, th, td, pre, img[alt]';
		const canHighlightWords = !!(window.CSS && CSS.highlights && typeof window.Highlight === 'function');
		const lang = (docEl.getAttribute('lang') || navigator.language || 'en').trim();

		let queue = [];
		let idx = 0;
		let current = null; // Utterance currently speaking; events from cancelled ones are ignored.
		let status = 'idle'; // idle | playing | paused
		let activeEl = null;

		if (!TTS_SUPPORTED) {
			return { BLOCKS: BLOCKS, status: () => 'idle', collect: () => [], toggle() {}, stop() {}, restart() {}, readElement() {}, readText() {} };
		}

		synth.getVoices(); // Chrome loads voices lazily.

		function pickVoice() {
			const voices = synth.getVoices();
			const l = lang.toLowerCase();
			const base = l.split('-')[0];
			return (
				voices.find((v) => v.lang.toLowerCase() === l && v.localService) ||
				voices.find((v) => v.lang.toLowerCase() === l) ||
				voices.find((v) => v.lang.toLowerCase().split(/[-_]/)[0] === base) ||
				null
			);
		}

		/** Split text into sentence-based chunks (≤ ~260 chars): long utterances get cut off in Chrome. */
		function chunk(el, text) {
			const out = [];
			const add = (a, b) => {
				if (text.slice(a, b).trim()) out.push({ el: el, text: text.slice(a, b), start: a });
			};
			const push = (a, b) => {
				while (b - a > 260) {
					let cut = text.lastIndexOf(' ', a + 240);
					if (cut <= a) cut = a + 240;
					add(a, cut);
					a = cut;
				}
				add(a, b);
			};
			const ends = [];
			const re = /[.!?;:]+\s+|\n+/g;
			let m;
			while ((m = re.exec(text))) ends.push(m.index + m[0].length);
			ends.push(text.length);
			let segStart = 0;
			ends.forEach((end) => {
				if (end - segStart < 160 && end !== text.length) return;
				push(segStart, end);
				segStart = end;
			});
			return out;
		}

		/** Readable blocks inside root, outermost only (an <li> wrapping a <p> is read once). */
		function collect(root) {
			const els = Array.prototype.filter.call(root.querySelectorAll(BLOCKS), isVisible);
			const set = new Set(els);
			return els.filter((el) => {
				for (let p = el.parentElement; p && p !== root; p = p.parentElement) {
					if (set.has(p)) return false;
				}
				return true;
			});
		}

		function buildQueue(els) {
			const q = [];
			els.forEach((el) => {
				if (el.tagName === 'IMG') {
					const alt = (el.getAttribute('alt') || '').trim();
					if (alt) q.push({ el: el, text: format(t.imageLabel, alt), start: 0, noWords: true });
				} else {
					q.push.apply(q, chunk(el, el.textContent || ''));
				}
			});
			return q;
		}

		function setActive(el) {
			if (activeEl === el) return;
			if (activeEl) activeEl.classList.remove('pk-a11y-reading');
			activeEl = el;
			if (!el) return;
			el.classList.add('pk-a11y-reading');
			const r = el.getBoundingClientRect();
			if (r.top < 0 || r.bottom > window.innerHeight) {
				el.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
			}
		}

		function clearWord() {
			if (canHighlightWords) CSS.highlights.delete('pk-a11y-word');
		}

		function rangeFor(el, start, end) {
			const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
			const range = document.createRange();
			let pos = 0;
			let started = false;
			let node;
			while ((node = walker.nextNode())) {
				const len = node.nodeValue.length;
				if (!started && start < pos + len) {
					range.setStart(node, start - pos);
					started = true;
				}
				if (started && end <= pos + len) {
					range.setEnd(node, end - pos);
					return range;
				}
				pos += len;
			}
			return null;
		}

		/** Highlight the word being spoken (CSS Custom Highlight API; skipped where unsupported). */
		function highlightWord(item, charIndex, charLength) {
			if (!canHighlightWords || !item.el || item.noWords) return;
			let len = charLength;
			if (!len) {
				const m = /^\S+/.exec(item.text.slice(charIndex));
				len = m ? m[0].length : 0;
			}
			if (!len) return;
			const range = rangeFor(item.el, item.start + charIndex, item.start + charIndex + len);
			if (range) CSS.highlights.set('pk-a11y-word', new Highlight(range));
		}

		function speakNext() {
			if (status !== 'playing') return;
			if (idx >= queue.length) {
				stop();
				return;
			}
			const item = queue[idx];
			setActive(item.el);
			clearWord();
			const u = new SpeechSynthesisUtterance(item.text);
			u.lang = lang;
			const voice = pickVoice();
			if (voice) u.voice = voice;
			u.rate = TTS_RATES[state.ttsRate];
			u.onboundary = (e) => {
				if (current === u && (!e.name || e.name === 'word')) highlightWord(item, e.charIndex, e.charLength);
			};
			u.onend = () => {
				if (current !== u) return;
				idx++;
				speakNext();
			};
			u.onerror = (e) => {
				if (current !== u || e.error === 'interrupted' || e.error === 'canceled') return;
				if (e.error === 'text-too-long') {
					idx++;
					speakNext();
					return;
				}
				// No voices, blocked, no audio device…: stop and say so instead of skipping silently.
				stop();
				announce(t.ttsUnavailable);
				showToast(t.ttsUnavailable);
			};
			current = u;
			synth.speak(u);
		}

		function silence() {
			current = null;
			synth.cancel();
		}

		function start(q) {
			silence();
			setActive(null);
			clearWord();
			queue = q;
			idx = 0;
			status = q.length ? 'playing' : 'idle';
			updateTtsUI();
			if (q.length) window.setTimeout(speakNext, 60); // Let cancel() settle (Chrome).
		}

		function stop() {
			silence();
			queue = [];
			idx = 0;
			status = 'idle';
			setActive(null);
			clearWord();
			updateTtsUI();
		}

		/* Pause = cancel and remember position; resume replays the current sentence.
		   More reliable than speechSynthesis.pause(), which is buggy in several browsers. */
		function pause() {
			if (status !== 'playing') return;
			silence();
			clearWord();
			status = 'paused';
			updateTtsUI();
		}

		function resume() {
			if (status !== 'paused') return;
			status = 'playing';
			updateTtsUI();
			speakNext();
		}

		/** Apply a new speed immediately by replaying the current sentence. */
		function restart() {
			if (status !== 'playing') return;
			silence();
			window.setTimeout(speakNext, 60);
		}

		function readPage() {
			const main = document.querySelector('main, [role="main"]');
			let q = main ? buildQueue(collect(main)) : [];
			if (!q.length) q = buildQueue(collect(document.body));
			start(q);
		}

		function toggle() {
			if (status === 'playing') pause();
			else if (status === 'paused') resume();
			else readPage();
		}

		window.addEventListener('pagehide', () => synth.cancel());

		return {
			BLOCKS: BLOCKS,
			status: () => status,
			toggle: toggle,
			stop: stop,
			restart: restart,
			collect: collect,
			readElement: (el) => start(buildQueue([el])),
			readText: (text) => start(chunk(null, text)),
		};
	})();

	function updateTtsUI() {
		const status = tts.status();
		wrap.querySelectorAll('[data-tts="toggle"]').forEach((btn) => {
			const mode = status === 'playing' ? 'pause' : status === 'paused' ? 'resume' : 'play';
			const labels = {
				play: [t.readPage, t.readPage, 'play'],
				pause: [t.pause, t.pauseReading, 'pauseSolid'],
				resume: [t.resume, t.resumeReading, 'play'],
			}[mode];
			btn.replaceChildren(icon(labels[2]));
			if (btn.dataset.labelled) {
				btn.append(h('span', { text: labels[0] }));
			} else {
				btn.setAttribute('aria-label', labels[1]);
				btn.title = labels[1];
			}
		});
		wrap.querySelectorAll('[data-tts="stop"]').forEach((btn) => btn.setAttribute('aria-disabled', String(status === 'idle')));
		player.hidden = status === 'idle';
		playerStatus.textContent = status === 'paused' ? t.paused : t.reading;
	}

	/* Read on click: click a block of text to hear it; selected text is read; keyboard focus reads a control's name. */
	function hasOwnText(el) {
		return Array.prototype.some.call(el.childNodes, (n) => n.nodeType === 3 && n.nodeValue.trim());
	}

	document.addEventListener('click', (e) => {
		if (!state.readOnClick || e.composedPath().indexOf(host) !== -1) return;
		const selected = String(window.getSelection ? window.getSelection() : '').trim();
		if (selected) {
			tts.readText(selected);
			return;
		}
		const target = e.target;
		if (!(target instanceof Element) || target.closest(INTERACTIVE)) return;
		const block = target.closest(tts.BLOCKS) || (hasOwnText(target) ? target : null);
		if (block && block !== document.body && block !== docEl) tts.readElement(block);
	});

	/* Screen reader mode: Tab normally stops only on links and controls. While the mode is on,
	   text blocks (paragraphs, headings, list items, images…) get a temporary tab stop so keyboard
	   users can reach and hear them. Removed again when the mode is turned off. */
	const TAB_MARK = 'data-pk-a11y-tab';

	function normText(s) {
		return String(s || '').replace(/\s+/g, ' ').trim();
	}

	function syncTabStops() {
		document.querySelectorAll('[' + TAB_MARK + ']').forEach((el) => {
			el.removeAttribute('tabindex');
			el.removeAttribute(TAB_MARK);
		});
		if (!state.readOnClick) return;
		tts.collect(document.body).forEach((el) => {
			if (el.hasAttribute('tabindex') || el.matches(INTERACTIVE) || el.closest(INTERACTIVE)) return;
			if (el.tagName !== 'IMG') {
				const text = normText(el.innerText);
				if (!text) return;
				// Skip blocks that are only a link/button (e.g. menu items): Tab already reaches those.
				const controls = Array.prototype.map.call(el.querySelectorAll(INTERACTIVE), (c) => c.innerText).join(' ');
				if (controls && normText(controls) === text) return;
			}
			el.setAttribute('tabindex', '0');
			el.setAttribute(TAB_MARK, '');
		});
	}

	document.addEventListener('focusin', (e) => {
		if (!state.readOnClick) return;
		const el = e.target;
		if (!(el instanceof Element) || el === host || !el.matches(':focus-visible')) return;
		// Text blocks and headings: read the whole block, with highlighting.
		if (el.hasAttribute(TAB_MARK) || el.matches('h1, h2, h3, h4, h5, h6')) {
			tts.readElement(el);
			return;
		}
		if (!el.matches(INTERACTIVE)) return;
		const name = accessibleName(el);
		if (name) tts.readText(name);
	});

	// Content loaded after the widget (sliders, lazy sections) gets tab stops too.
	window.addEventListener('load', () => state.readOnClick && syncTabStops());

	// Esc anywhere on the page stops reading (inside the widget, Esc closes the panel).
	document.addEventListener('keydown', (e) => {
		if (e.key === 'Escape' && tts.status() !== 'idle' && e.composedPath().indexOf(host) === -1) tts.stop();
	});

	/* ------------------------------------------------------------------ */
	/* Reading guide + mask                                                */
	/* ------------------------------------------------------------------ */

	const reading = (function () {
		const MASK_HALF = 60;
		let y = null;
		let raf = 0;
		let listening = false;

		function render() {
			raf = 0;
			if (y === null) y = window.innerHeight / 2;
			if (state.readingGuide) guide.style.transform = 'translateY(' + Math.round(y - 8) + 'px)';
			if (state.readingMask) {
				maskTop.style.height = Math.max(0, y - MASK_HALF) + 'px';
				maskBottom.style.top = Math.round(y + MASK_HALF) + 'px';
			}
		}

		function schedule() {
			if (!raf) raf = window.requestAnimationFrame(render);
		}

		function onPointer(e) {
			y = e.clientY;
			schedule();
		}

		/** Keyboard users: follow the focused element. */
		function onFocus(e) {
			const target = e.composedPath ? e.composedPath()[0] : e.target;
			if (!target || !target.getBoundingClientRect || target === host) return;
			const r = target.getBoundingClientRect();
			y = r.top + r.height / 2;
			schedule();
		}

		function update() {
			guide.hidden = !state.readingGuide;
			maskTop.hidden = maskBottom.hidden = !state.readingMask;
			const need = state.readingGuide || state.readingMask;
			if (need && !listening) {
				document.addEventListener('pointermove', onPointer, { passive: true });
				document.addEventListener('focusin', onFocus);
				listening = true;
			} else if (!need && listening) {
				document.removeEventListener('pointermove', onPointer);
				document.removeEventListener('focusin', onFocus);
				listening = false;
			}
			if (need) render();
		}

		return { update: update };
	})();

	/* ------------------------------------------------------------------ */
	/* Apply state                                                         */
	/* ------------------------------------------------------------------ */

	/* ------------------------------------------------------------------ */
	/* Tooltips: show hidden labels (alt, aria-label, title) on hover/focus */
	/* ------------------------------------------------------------------ */

	const tooltips = (function () {
		const SEL = 'img[alt], [aria-label], [title], [role="img"]';
		let currentEl = null;

		function labelFor(el) {
			const raw = el.getAttribute('aria-label') || (el.tagName === 'IMG' ? el.getAttribute('alt') : '') || el.getAttribute('title') || '';
			const text = normText(raw);
			if (!text) return '';
			if (el.tagName !== 'IMG' && normText(el.innerText) === text) return ''; // Already visible on screen.
			return truncate(text, 160);
		}

		function hide() {
			currentEl = null;
			tooltipEl.hidden = true;
		}

		function show(el) {
			const text = labelFor(el);
			if (!text) {
				hide();
				return;
			}
			currentEl = el;
			tooltipEl.textContent = text;
			tooltipEl.hidden = false;
			const r = el.getBoundingClientRect();
			const tw = tooltipEl.offsetWidth;
			const th = tooltipEl.offsetHeight;
			let top = r.bottom + 8;
			if (top + th > window.innerHeight - 8) top = Math.max(8, r.top - th - 8);
			const left = clamp(r.left + r.width / 2 - tw / 2, 8, Math.max(8, window.innerWidth - tw - 8));
			tooltipEl.style.top = Math.round(top) + 'px';
			tooltipEl.style.left = Math.round(left) + 'px';
		}

		function targetOf(e) {
			const el = e.target;
			if (!(el instanceof Element) || el === host) return null;
			return el.closest(SEL);
		}

		document.addEventListener('mouseover', (e) => {
			if (!state.tooltips) return;
			const el = targetOf(e);
			if (!el) hide();
			else if (el !== currentEl) show(el);
		});
		document.addEventListener('focusin', (e) => {
			if (!state.tooltips) return;
			const el = targetOf(e);
			if (el) show(el);
			else hide();
		});
		document.addEventListener('focusout', hide);
		window.addEventListener('scroll', hide, { passive: true });
		// WCAG 1.4.13: extra content shown on hover/focus must be dismissible.
		document.addEventListener('keydown', (e) => {
			if (e.key === 'Escape') hide();
		});

		return { hide: hide };
	})();

	/* ------------------------------------------------------------------ */
	/* Page structure: headings, page regions and links, click to jump     */
	/* ------------------------------------------------------------------ */

	const LANDMARK_SEL = 'header, nav, main, aside, footer, [role="banner"], [role="navigation"], [role="main"], [role="complementary"], [role="contentinfo"], [role="search"], form[aria-label], form[aria-labelledby], section[aria-label], section[aria-labelledby], [role="region"][aria-label], [role="region"][aria-labelledby]';
	const LANDMARK_ROLE = { HEADER: 'banner', NAV: 'navigation', MAIN: 'main', ASIDE: 'complementary', FOOTER: 'contentinfo', FORM: 'form', SECTION: 'region' };
	const LANDMARK_LABEL = {
		banner: t.lmBanner,
		navigation: t.lmNavigation,
		main: t.lmMain,
		complementary: t.lmComplementary,
		contentinfo: t.lmContentinfo,
		search: t.lmSearch,
		form: t.lmForm,
		region: t.lmRegion,
	};

	let structureTab = 'headings';
	let structureItems = [];

	function landmarkName(el) {
		const role = el.getAttribute('role') || LANDMARK_ROLE[el.tagName] || 'region';
		const label = el.getAttribute('aria-label') || (el.getAttribute('aria-labelledby') || '').split(/\s+/).map(textOf).join(' ');
		return (LANDMARK_LABEL[role] || role) + (normText(label) ? ': ' + truncate(label, 60) : '');
	}

	function collectStructure(kind) {
		const sel = kind === 'headings' ? 'h1, h2, h3, h4, h5, h6, [role="heading"]' : kind === 'landmarks' ? LANDMARK_SEL : 'a[href]';
		return Array.prototype.filter.call(document.querySelectorAll(sel), isVisible)
			.map((el) => {
				if (kind === 'headings') {
					const level = Number(el.getAttribute('aria-level') || (/^H(\d)$/.exec(el.tagName) || [])[1] || 2);
					return { el: el, level: level, text: accessibleName(el) };
				}
				return { el: el, level: 1, text: kind === 'landmarks' ? landmarkName(el) : accessibleName(el) };
			})
			.filter((item) => item.text);
	}

	function renderStructure() {
		structureTabs.querySelectorAll('[data-structure]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.structure === structureTab)));
		structureItems = collectStructure(structureTab);
		structureList.replaceChildren();
		if (!structureItems.length) {
			structureList.append(h('p', { class: 'empty', text: t.noneFound }));
			return;
		}
		structureList.append(
			h('ul', {}, structureItems.map((item, i) => {
				const li = h('li', {}, [
					h('button', { type: 'button', class: 'structure-item', 'data-jump': String(i) }, [
						structureTab === 'headings' ? h('span', { class: 'lvl', text: 'H' + item.level }) : null,
						h('span', { text: item.text }),
					]),
				]);
				li.style.paddingLeft = (clamp(item.level, 1, 6) - 1) * 14 + 'px';
				return li;
			}))
		);
	}

	function openStructure() {
		panelBody.hidden = true;
		structureView.hidden = false;
		renderStructure();
		structureBack.focus();
	}

	function closeStructure(focusCard) {
		if (structureView.hidden) return;
		structureView.hidden = true;
		panelBody.hidden = false;
		if (focusCard && structureCard) structureCard.focus();
	}

	function jumpTo(el) {
		closePanel(false);
		if (el.tabIndex < 0 && !el.hasAttribute('tabindex')) {
			el.setAttribute('tabindex', '-1');
			el.addEventListener('blur', () => el.removeAttribute('tabindex'), { once: true });
		}
		el.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
		el.focus({ preventScroll: true });
		el.classList.add('pk-a11y-flash');
		window.setTimeout(() => el.classList.remove('pk-a11y-flash'), 2000);
	}

	/* ------------------------------------------------------------------ */
	/* Move / hide widget + keyboard shortcut                              */
	/* ------------------------------------------------------------------ */

	const HIDDEN_KEY = 'pkA11y:hidden';

	function setHidden(hidden) {
		wrap.classList.toggle('is-hidden', hidden);
		// Remember for this browser session only when the shortcut can bring it back.
		if (features.shortcut === false) return;
		try {
			if (hidden) window.sessionStorage.setItem(HIDDEN_KEY, '1');
			else window.sessionStorage.removeItem(HIDDEN_KEY);
		} catch (e) {
			/* ignore */
		}
	}

	function hideWidget() {
		closePanel(false);
		setHidden(true);
		const msg = features.shortcut === false ? t.hiddenNoticeReload : format(t.hiddenNotice, SHORTCUT);
		announce(msg);
		showToast(msg);
	}

	function moveWidget() {
		const next = currentSide() === 'right' ? 'left' : 'right';
		state.widgetSide = next === basePosition.split('-')[1] ? '' : next; // Back to the admin side = default.
		commit();
	}

	document.addEventListener('keydown', (e) => {
		if (features.shortcut === false || e.defaultPrevented) return;
		// Alt+A (uses a modifier, so it is not a single-character shortcut under WCAG 2.1.4).
		if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyA') {
			e.preventDefault();
			if (wrap.classList.contains('is-hidden')) setHidden(false);
			if (isOpen()) closePanel(true);
			else openPanel();
		}
	});

	function applyClasses() {
		Array.prototype.slice.call(docEl.classList).forEach((c) => {
			if (c.indexOf(CLASS_PREFIX) === 0) docEl.classList.remove(c);
		});
		computeClasses(state).forEach((c) => docEl.classList.add(c));
	}

	function pauseAutoplayMedia() {
		document.querySelectorAll('video[autoplay]').forEach((v) => {
			try {
				v.pause();
			} catch (e) {
				/* ignore */
			}
		});
	}

	function applyState() {
		applyClasses();
		fontScaler.set(FONT_SCALES[state.fontSize]);
		reading.update();
		syncTabStops();
		applyPosition();
		if (!state.tooltips) tooltips.hide();
		if (state.stopAnimations) pauseAutoplayMedia();
	}

	function updateUI() {
		panel.querySelectorAll('[data-toggle]').forEach((b) => b.setAttribute(b.getAttribute('role') === 'switch' ? 'aria-checked' : 'aria-pressed', String(!!state[b.dataset.toggle])));
		if (moveBtn) {
			moveBtn.replaceChildren(icon('move'), h('span', { text: currentSide() === 'right' ? t.moveLeft : t.moveRight }));
		}
		panel.querySelectorAll('[data-contrast]').forEach((b) => b.setAttribute('aria-pressed', String(state.contrast === b.dataset.contrast)));
		panel.querySelectorAll('[data-profile]').forEach((b) => b.setAttribute('aria-pressed', String(state.profile === b.dataset.profile)));
		ALL_STEPPERS.forEach((s) => {
			const out = panel.querySelector('[data-value="' + s.key + '"]');
			if (!out) return;
			out.textContent = s.format(state[s.key]);
			panel.querySelectorAll('[data-step="' + s.key + '"]').forEach((b) => {
				const atEdge = b.dataset.dir === '-1' ? state[s.key] <= 0 : state[s.key] >= MAX[s.key];
				b.setAttribute('aria-disabled', String(atEdge));
			});
		});
		wrap.classList.toggle('has-active', !isDefault(state));
		updateTtsUI();
	}

	function commit() {
		applyState();
		updateUI();
		save();
	}

	function announce(msg) {
		live.textContent = '';
		window.setTimeout(() => (live.textContent = msg), 50);
	}

	const WIDGET_PREFS = ['ttsRate', 'oversized', 'widgetSide'];

	function setValue(key, value) {
		state[key] = value;
		// Only one replacement font at a time.
		if (key === 'dyslexiaFont' && value) state.readableFont = false;
		if (key === 'readableFont' && value) state.dyslexiaFont = false;
		// Widget/reading preferences don't change the page, so they keep the active profile.
		if (WIDGET_PREFS.indexOf(key) === -1) state.profile = ''; // Manual change: no longer an exact profile.
		commit();
		if (key === 'ttsRate') tts.restart();
		if (key === 'readOnClick' && !value) tts.stop();
	}

	function toggleProfile(id) {
		const p = PROFILES.find((x) => x.id === id);
		if (!p) return;
		// Reading speed and widget size/side are separate preferences; profiles keep them.
		const keep = {};
		WIDGET_PREFS.forEach((k) => (keep[k] = state[k]));
		if (state.profile === id) {
			state = sanitize(keep);
			announce(format(t.profileOff, p.label));
		} else {
			state = sanitize(Object.assign({}, DEFAULTS, p.set, keep, { profile: id }));
			announce(format(t.profileOn, p.label));
		}
		commit();
	}

	function resetAll() {
		tts.stop();
		state = sanitize(null);
		commit();
		announce(t.resetDone);
	}

	/* ------------------------------------------------------------------ */
	/* Open / close + keyboard                                             */
	/* ------------------------------------------------------------------ */

	function isOpen() {
		return !panel.hidden;
	}

	function openPanel() {
		panel.hidden = false;
		trigger.setAttribute('aria-expanded', 'true');
		closeBtn.focus();
	}

	function closePanel(returnFocus) {
		if (!isOpen()) return;
		closeStructure(false);
		panel.hidden = true;
		trigger.setAttribute('aria-expanded', 'false');
		if (returnFocus) trigger.focus();
	}

	function focusables() {
		return Array.prototype.filter.call(panel.querySelectorAll('button, a[href]'), (el) => el.offsetParent !== null);
	}

	trigger.addEventListener('click', () => (isOpen() ? closePanel(true) : openPanel()));

	// Panel and floating player buttons.
	wrap.addEventListener('click', (e) => {
		const btn = e.target.closest('button');
		if (!btn || btn === trigger) return;
		const d = btn.dataset;
		if (d.tts && btn.getAttribute('aria-disabled') === 'true') return;
		if (d.action === 'close') closePanel(true);
		else if (d.action === 'reset') resetAll();
		else if (d.action === 'structure') openStructure();
		else if (d.action === 'structure-back') closeStructure(true);
		else if (d.action === 'move') moveWidget();
		else if (d.action === 'hide') hideWidget();
		else if (d.structure) {
			structureTab = d.structure;
			renderStructure();
		} else if (d.jump) {
			const item = structureItems[Number(d.jump)];
			if (item && item.el.isConnected) jumpTo(item.el);
		} else if (d.tts === 'toggle') tts.toggle();
		else if (d.tts === 'stop') tts.stop();
		else if (d.toggle) setValue(d.toggle, !state[d.toggle]);
		else if (d.contrast) setValue('contrast', state.contrast === d.contrast ? '' : d.contrast);
		else if (d.profile) toggleProfile(d.profile);
		else if (d.step) {
			if (btn.getAttribute('aria-disabled') === 'true') return;
			setValue(d.step, clamp(state[d.step] + Number(d.dir), 0, MAX[d.step]));
		}
	});

	wrap.addEventListener('keydown', (e) => {
		if (!isOpen()) return;
		if (e.key === 'Escape') {
			e.preventDefault();
			// In the page structure view, Esc goes back first.
			if (!structureView.hidden) closeStructure(true);
			else closePanel(true);
			return;
		}
		if (e.key !== 'Tab') return;
		const items = focusables();
		if (!items.length) return;
		const first = items[0];
		const last = items[items.length - 1];
		const active = shadow.activeElement;
		if (e.shiftKey && (active === first || active === trigger)) {
			e.preventDefault();
			last.focus();
		} else if (!e.shiftKey && (active === last || active === trigger)) {
			e.preventDefault();
			first.focus();
		}
	});

	// Click outside closes the panel.
	document.addEventListener('pointerdown', (e) => {
		if (isOpen() && e.composedPath().indexOf(host) === -1) closePanel(false);
	});

	/* ------------------------------------------------------------------ */
	/* Init                                                                */
	/* ------------------------------------------------------------------ */

	applyState();
	updateUI();
	try {
		if (features.shortcut !== false && window.sessionStorage.getItem(HIDDEN_KEY)) setHidden(true);
	} catch (e) {
		/* ignore */
	}
	if (state.stopAnimations) window.addEventListener('load', pauseAutoplayMedia);
})();
