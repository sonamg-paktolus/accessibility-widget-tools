# Accessibility DOM Enhancements

`assets/js/accessibility-dom-enhancements.js` is a standalone, dependency-free script. It:

- inspects the rendered page
- applies only fixes that can be derived reliably
- adds keyboard and screen reader behaviour to common components
- reports everything else for manual remediation

It works with any theme, page builder or plugin. Detection uses HTML semantics, ARIA and observed behaviour, never theme or plugin class names.

> Running this script does **not** make a site WCAG 2.2 AA conformant. It reduces barriers and tells you what to fix in the source.

## Integration

### With this plugin (Accessibility Widget and Tools)
1. Go to **Accessibility → Settings → Markup enhancements**.
2. Turn on **Load the DOM enhancement layer**, then choose **Fix and report** or **Report only**.
3. Keep **Automatically add missing labels** on to get accessiBe-style repairs.

Generated values are marked in the page with `data-a11y-fixed` (for example `data-a11y-fixed="aria-label"`), so you can see them in DevTools.

**Accessibility → Report** lists:
- everything that was fixed, with the values marked *Review*
- everything that still needs a theme or content fix

Pages are added to the report automatically whenever a logged-in editor browses the site, at most once every 10 minutes per page. If a page already has a full scan, browsing it only updates its "Last browsed" date; scan it again to refresh the findings. Nothing is printed to the console.

### In any theme (without the plugin)
Copy the file into the theme and enqueue it in `functions.php`:

```php
add_action( 'wp_enqueue_scripts', function () {
	wp_enqueue_script( 'a11y-dom', get_theme_file_uri( 'js/accessibility-dom-enhancements.js' ), array(), '1.0.0', array( 'in_footer' => true ) );
	wp_add_inline_script( 'a11y-dom', 'window.AccessibilityEnhancerConfig = ' . wp_json_encode( array(
		'exclude' => array( '#pk-a11y-root' ),
	) ) . ';', 'before' );
} );
```

### On any non-WordPress page
```html
<script>window.AccessibilityEnhancerConfig = { /* options */ };</script>
<script src="accessibility-dom-enhancements.js" defer></script>
```

## API
| Call | What it does |
|---|---|
| `AccessibilityEnhancer.init(config)` | Applies safe fixes and starts runtime behaviour. Idempotent. Runs automatically unless `autoInit: false`. |
| `AccessibilityEnhancer.audit({ root, log })` | Read-only. Returns `{ summary, issues }` and never changes the DOM. With `log: true` it prints a console table. |
| `AccessibilityEnhancer.refresh(element)` | Re-processes a subtree. Only needed if content is inserted in a way MutationObserver can't see. |
| `AccessibilityEnhancer.destroy()` | Restores every attribute it changed, removes every node it added and every listener and observer. |
| `AccessibilityEnhancer.changes()` | Lists the fixes applied in this session. |
| `AccessibilityEnhancer.issues()` / `.report()` | Lists all findings, including ones learned at runtime. `.report()` prints them to the console. |

Event: `document` dispatches `a11y-enhancer:ready` after init.

Each issue has these fields:
- `id`, `module`
- `severity`: `critical` / `serious` / `moderate` / `minor`
- `wcag`, `message`
- `element`: a CSS path
- `snippet`: the start tag only; `value` is stripped, URL query strings are removed, and `mailto:` / `tel:` are redacted
- `autoFixable`, `fixed`, `recommendation`
- `node`: a non-enumerable reference to the element

Form values are never read.

## Configuration (`window.AccessibilityEnhancerConfig`)
| Option | Default | Notes |
|---|---|---|
| `mode` | `'fix'` | `'audit'` = report only. Adding `?a11y-audit` to any URL forces audit mode and console output for that page view. |
| `debug` | `false` | Prints the report to the console. The plugin keeps it off and sends findings to **Accessibility → Report** instead. |
| `autoLabels` | `true` | Derives missing names from evidence in the page:<br>• icon names in class/id/SVG `<use>` → "Search", "Menu", "Cart"<br>• link destinations → social networks, email, phone, page slug<br>• logo links → the site name<br>• figure captions and image titles<br>• form field placeholder, nearby text or field name<br>• iframe source → "YouTube video"<br>• navigation position → "Main", "Footer"<br>• "Read more" → "Read more: {nearby heading}"<br>Each generated value is flagged `review: true`. |
| `report` | `null` | `{ url, nonce }` of the admin-ajax endpoint that receives findings. The plugin sets it for users with `edit_posts`. |
| `lang`, `siteName`, `homePath`, `focusColor` | — | Page language fallback, logo alt text, the home URL path, and the focus outline color. |
| `exclude` | `['#pk-a11y-root']` | Selectors whose subtrees are never inspected or changed. |
| `modules.{name}` | `true` | Turn modules off individually: `names`, `images`, `interactive`, `keyboard`, `navigation`, `forms`, `dialogs`, `tabs`, `carousels`, `focus`, `dynamic`. |
| `skipLink` | `true` | Adds a skip link only if the page has a `<main>` and no existing skip link. |
| `newWindowWarning` | `false` | Adds visually hidden "(opens in a new tab)" to `target=_blank` links. |
| `fixPositiveTabindex` | `false` | Changes `tabindex>0` to `0`. This alters focus order, so it's off by default. |
| `focusIndicator` | `false` | Injects a `:focus-visible` outline in the brand color. It shows only on keyboard focus. The plugin turns it on with the "visible keyboard focus" setting. |
| `focusNotObscured` | `true` | Scrolls a keyboard-focused element out from under sticky headers and footers. |
| `focusRecovery` | `true` | If the focused element is removed (e.g. "Load more"), focus moves to the new content. |
| `carouselPauseOnFocus` | `true` | Sends the carousel the same mouse-enter/leave events it already uses for hover-pause. |
| `carouselFocusManagement` | `true` | Removes links in off-screen slides from the Tab order while they're hidden. Only applies when the carousel has prev/next controls. |
| `carouselArrowNames` | `true` | Names arrow-glyph-only controls (‹ ›) "Previous slide" / "Next slide". |
| `announceSlides` | `true` | After a control click, announces "Slide 2 of 5". Skipped if the carousel has its own live region. |
| `closePattern` | `close\|dismiss\|×` | Regex for finding a dialog's close button when Escape isn't handled by the site. |
| `i18n` | English | `skipLink`, `newWindow`, `slide`, `prevSlide`, `nextSlide`. |

Plugin filters:
- `pk_a11y_dom_should_load`: a bool
- `pk_a11y_dom_config`: the full config array

## Excluding content
- **In markup:** add `data-a11y-skip` to an element to skip its whole subtree, or `data-a11y-skip="forms carousels"` to skip only some modules.
- **In settings:** add one CSS selector per line, or use `exclude` in the config.

## Modules
| # | Module | Auto-fixes (only when reliable) | Reports for manual work |
|---|---|---|---|
| 1 | **Names** (accessible-name engine, a simplified accname 1.2) | `aria-hidden` on decorative SVGs inside already-named controls; optional new-tab text | Controls with no name, title-only names, label-in-name mismatch (2.5.3) |
| 1b | **Images** | `alt=""` only when the image is already declared decorative, is a 1×1 tracker, or sits in a link or button that already has text | Missing or filename-like alt, generic alt (e.g. "image"), image links with no name, `role="img"` without a name, `<area>` and `<input type="image">` without alt |
| 2 | **Interactive** | `tabindex="0"` plus Enter/Space activation, but only for elements whose author declared `role="button\|link\|checkbox\|switch"` | Clickable divs (`onclick`), missing `aria-checked`, invalid `aria-expanded`, broken id references, focusable content inside `aria-hidden`, redundant roles, pointer-cursor elements without keyboard access (audit only) |
| 3 | **Keyboard** | Skip link; `tabindex="0"` on scrollable regions that contain no focusable elements | Positive tabindex, missing `<main>` |
| 4 | **Navigation** | `aria-current="page"`; names multiple `<nav>` from their own heading; Escape closes popup menus and returns focus to the toggle | Unnamed navs, sub-menus that appear to work on hover only |
| 5 | **Forms** | Associates an orphan `<label>` with its only neighbouring field; `aria-required` when the label shows `*`; `aria-invalid` on native validation; error messages inserted after submit are linked with `aria-describedby` + `aria-invalid` and announced; form status messages announced | Fields with no label, placeholder-only labels, title-only labels, ungrouped radios, missing `autocomplete` on email/tel |
| 6 | **Dialogs** | For elements that already declare `dialog` / `role=dialog` / `alertdialog`: name from their heading, focus moves in, Tab is trapped, the background is made `inert` (the widget stays usable), Escape uses the dialog's own close button, focus returns to the opener | Unnamed dialogs, Escape that doesn't close, full-screen overlays that lack dialog semantics |
| 7 | **Tabs and accordions** | For `role=tablist`: `aria-selected` and `role=tabpanel` + `aria-labelledby`, arrow / Home / End keys (only if the site doesn't handle them). Disclosures: `aria-expanded` from `aria-controls`, or learned by watching a button show or hide nearby content | Tabs not linked to panels, tabs outside a tablist, toggles whose `aria-expanded` never changes |
| 8 | **Carousels** | Pause on focus, off-screen slide links out of the Tab order, arrow-glyph names, slide announcements | Unnamed controls, reminder to provide a pause button (2.2.2) |
| 9 | **Focus** | Not-obscured scrolling (2.4.11), focus recovery | CSS that removes outlines without a replacement (2.4.7), for same-origin stylesheets |
| 10 | **Dynamic** | Runs every module on content inserted by AJAX, popups, infinite scroll and page builders | — |
| 11 | **Diagnostics** | — | `audit()`, `issues()`, console report |

### Safety rules built into the code
- Every attribute change is logged (`setAttr`), so `destroy()` can restore the exact original state.
- Existing attributes are never overwritten, except state attributes the script itself added.
- Nothing becomes a button, dialog or tab unless its author declared the role or its behaviour was observed.
- Accessible names are never invented. The only text the script adds comes from existing content or from a deterministic meaning: arrow glyphs, the skip link, new-tab warnings.
- The MutationObserver watches `childList` only, never attributes, and is batched (120 ms, flushed by 800 ms at most). It ignores nodes the script created, so it can't loop. Dialogs get a small attribute observer on `class`/`style`/`hidden`/`open`/`aria-hidden` of the dialog and up to 3 ancestors. The script never writes those attributes.
- Keyboard handlers run in the bubbling phase and do nothing if the site already handled the key (`defaultPrevented`, or focus already moved). Activation calls the element's own `click()`, so the site's logic still runs.
- No global CSS by default. Everything is plain JS with no jQuery.

## Needs changes in HTML/PHP/CSS (cannot be automated safely)
- Meaningful alt text, and alt text for image-only links. Use the Media Library.
- Labels for fields that have no visible text; placeholder-only fields.
- Heading hierarchy (skipped levels, multiple or missing H1).
- Clickable `div`/`span` elements must become `<button>` or `<a href>`.
- Icon-only buttons and links (font icons, SVG) need `aria-label` or hidden text.
- Removed focus outlines need a visible `:focus-visible` style.
- Colour contrast: theme colours, checked against the Figma design.
- Hover-only sub-menus need a toggle button.
- Modals built without `role="dialog"`.
- Carousel autoplay without a pause button.
- Radio groups without `<fieldset>`/`<legend>`.
- Missing `<main>` landmark; unnamed duplicate `<nav>`s.
- Positive `tabindex` values.

## Server-side fix: Media Library alt text
With **Fill empty image alt text from the Media Library** turned on, images in post content get the alt text saved in the Media Library when their own alt is empty or missing. This uses the `wp_content_img_tag` filter and needs no JavaScript, so search engines see it too.

This matters because WordPress copies alt text into content only when the image is inserted. Alt text added later in the Media Library never reaches pages that already use the image.

## Site scanner (Accessibility → Report)
The scanner is for administrators only.

**What gets scanned.** The page list includes:
- the home page and the posts page
- all published pages
- the latest 3 items of every public post type
- one archive per public taxonomy
- a search results page and a 404 page

You can also add any URL on the same site. Developers can change the list with the `pk_a11y_scan_urls` filter.

**How each page is scanned:**
1. The page loads in a hidden same-origin iframe, at desktop width (1280 px) or mobile width (390 px).
   - The admin bar is hidden.
   - The visitor widget is not loaded, so your own saved preferences (contrast, text size) can't affect the results. The widget itself is therefore not scanned.
   - The scan stops with an error if the address redirects to another page or returns an unexpected HTTP status. A failed scan never replaces the last good result.
   - The scanner scrolls through the page and waits for images, fonts and page changes, for about 10 seconds at most.
   - The enhancer waits instead of starting automatically. Scan mode is switched on by `?pk_a11y_scan=1` and only works for administrators.
2. axe-core 4.14 (bundled, MPL-2.0) runs on the **original markup**.
3. The enhancer starts and axe runs again. In **Report only** mode this step is skipped and nothing is listed as fixed.
4. The enhancer's own manual-work list is collected, without problems axe already reports for the same element.
5. Checks axe could not decide (e.g. text over an image) are listed under **Needs manual check** and are not counted as problems.

**What is saved.** Results go in the `pk_a11y_scan_results` option (not autoloaded, up to 300 entries). Before saving:
- `value` attributes, URL query strings and `mailto:`/`tel:` addresses are redacted in the browser
- the server checks every field again

**What the screen shows:**
- totals for original problems, problems remaining with the enhancer, and problems fixed automatically
- the most common problems across the site
- details for each page
- a CSV export, with protection against spreadsheet formula injection

**Limits:**
- Pages that send `X-Frame-Options: DENY`, or that redirect off-site, are reported as "could not be loaded".
- Pages are loaded as the logged-in administrator, so visitor-only content (e.g. login forms) can differ.

## Testing
- **Fixture page:** covers native and custom buttons, a nav with a burger and a hover sub-menu, a form with JS validation, a modal, tabs, an accordion, a carousel, AJAX content, a "Load more" button, an exclusion, and a mock widget. Tested with axe-core 4.x in headless Edge.
- **Live WordPress (twentytwentyfive + WooCommerce):** the home page, the shop page and a single post.
- **Still required:** manual keyboard testing (Tab, Shift+Tab, Enter, Space, Escape, arrow keys) and screen reader testing (NVDA + Firefox/Chrome, VoiceOver + Safari, TalkBack on Android).
