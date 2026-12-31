<?php
/**
 * Front-end: enqueue widget and apply saved preferences early.
 *
 * @package PaktolusAccessibility
 */

defined( 'ABSPATH' ) || exit;

/**
 * Front-end loader.
 */
class PK_A11y_Frontend {

	const STORAGE_KEY = 'pkA11y:v1';

	/**
	 * Hook into WordPress.
	 */
	public static function init() {
		add_action( 'wp_head', array( __CLASS__, 'early_apply' ), 1 );
		add_action( 'wp_enqueue_scripts', array( __CLASS__, 'enqueue' ) );
		add_action( 'wp_enqueue_scripts', array( __CLASS__, 'enqueue_dom' ) );
		add_filter( 'wp_content_img_tag', array( __CLASS__, 'fill_media_alt' ), 10, 3 );
	}

	/**
	 * Server-side fix: images in post content with empty/missing alt get the alt text saved in the
	 * Media Library (WordPress copies alt into content only at insert time, so later edits are lost).
	 * Visible to screen readers and search engines, no JavaScript needed.
	 *
	 * @param string $tag           Image HTML.
	 * @param string $context       Context.
	 * @param int    $attachment_id Attachment ID.
	 * @return string
	 */
	public static function fill_media_alt( $tag, $context, $attachment_id ) {
		$s = PK_A11y_Settings::get();
		if ( empty( $s['dom']['enabled'] ) || empty( $s['dom']['media_alt'] ) || 'audit' === $s['dom']['mode'] || ! $attachment_id ) {
			return $tag;
		}
		if ( preg_match( '/\salt\s*=\s*("|\')(.*?)\1/is', $tag, $m ) && '' !== trim( $m[2] ) ) {
			return $tag; // Already has alt text.
		}
		$alt = trim( (string) get_post_meta( $attachment_id, '_wp_attachment_image_alt', true ) );
		if ( '' === $alt ) {
			return $tag;
		}
		$attr = ' alt="' . esc_attr( $alt ) . '" data-a11y-fixed="alt-media-library"';
		if ( isset( $m[0] ) ) {
			return str_replace( $m[0], $attr, $tag );
		}
		return preg_replace( '/^<img\b/i', '<img' . $attr, $tag, 1 );
	}

	/**
	 * Whether the DOM enhancement layer loads on this request (independent of the widget).
	 *
	 * @return bool
	 */
	public static function dom_should_load() {
		$s    = PK_A11y_Settings::get();
		$load = ! empty( $s['dom']['enabled'] ) && ! is_admin() && ! is_feed() && ! is_embed();

		/**
		 * Filter whether the DOM enhancement layer loads on the current request.
		 *
		 * @param bool $load Whether to load.
		 */
		return (bool) apply_filters( 'pk_a11y_dom_should_load', $load );
	}

	/**
	 * Enqueue the universal DOM enhancement layer.
	 */
	public static function enqueue_dom() {
		if ( ! self::dom_should_load() ) {
			return;
		}
		$d       = PK_A11y_Settings::get()['dom'];
		$exclude = array_values( array_filter( array_map( 'trim', explode( "\n", (string) $d['exclude'] ) ) ) );
		array_unshift( $exclude, '#pk-a11y-root' ); // Never touch the visitor widget.

		$config = array(
			'mode'             => 'audit' === $d['mode'] ? 'audit' : 'fix',
			'debug'            => false, // Findings go to Accessibility > Report, not the console.
			'autoLabels'       => ! empty( $d['auto_labels'] ),
			'focusIndicator'   => ! empty( $d['focus_outline'] ),
			'focusColor'       => PK_A11y_Settings::get()['color'],
			'lang'             => str_replace( '_', '-', (string) get_bloginfo( 'language' ) ),
			'siteName'         => wp_strip_all_tags( (string) get_bloginfo( 'name' ) ),
			'homePath'         => (string) wp_parse_url( home_url( '/' ), PHP_URL_PATH ),
			'report'           => current_user_can( 'edit_posts' ) && ! PK_A11y_Scanner::is_scan_request()
				? array(
					'url'   => admin_url( 'admin-ajax.php' ),
					'nonce' => wp_create_nonce( PK_A11y_Scanner::REPORT_NONCE ),
				)
				: null,
			'skipLink'         => ! empty( $d['skip_link'] ),
			'newWindowWarning' => ! empty( $d['new_window'] ),
			'exclude'          => $exclude,
			'i18n'             => array(
				'skipLink'  => __( 'Skip to main content', 'paktolus-accessibility' ),
				'newWindow' => __( '(opens in a new tab)', 'paktolus-accessibility' ),
				/* translators: 1: current slide number, 2: total slides. */
				'slide'     => __( 'Slide %1$s of %2$s', 'paktolus-accessibility' ),
				'prevSlide' => __( 'Previous slide', 'paktolus-accessibility' ),
				'nextSlide' => __( 'Next slide', 'paktolus-accessibility' ),
				'embedded'      => __( 'Embedded content', 'paktolus-accessibility' ),
				/* translators: %s: website host name. */
				'embeddedFrom'  => __( 'Embedded content from %s', 'paktolus-accessibility' ),
				'navMain'       => __( 'Main', 'paktolus-accessibility' ),
				'navFooter'     => __( 'Footer', 'paktolus-accessibility' ),
				'navSidebar'    => __( 'Sidebar', 'paktolus-accessibility' ),
				'navSecondary'  => __( 'Secondary', 'paktolus-accessibility' ),
				'navBreadcrumb' => __( 'Breadcrumb', 'paktolus-accessibility' ),
				'navPagination' => __( 'Pagination', 'paktolus-accessibility' ),
				'labels'        => self::label_strings(),
			),
		);

		/**
		 * Filter the DOM enhancement configuration (modules, exclusions, strings...).
		 *
		 * @param array $config Configuration passed to window.AccessibilityEnhancerConfig.
		 */
		$config = apply_filters( 'pk_a11y_dom_config', $config );

		wp_enqueue_script( 'pk-a11y-dom', PK_A11Y_URL . 'assets/js/accessibility-dom-enhancements.js', array(), PK_A11Y_VERSION, array( 'in_footer' => true ) );
		wp_add_inline_script( 'pk-a11y-dom', 'window.AccessibilityEnhancerConfig = ' . wp_json_encode( $config ) . ';', 'before' );
	}

	/**
	 * Whether the widget should load on this request.
	 *
	 * @return bool
	 */
	public static function should_load() {
		$settings = PK_A11y_Settings::get();
		$load     = ! empty( $settings['enabled'] ) && ! is_admin() && ! is_feed() && ! is_embed();

		/**
		 * Filter whether the accessibility widget loads on the current request.
		 *
		 * @param bool $load Whether to load.
		 */
		return (bool) apply_filters( 'pk_a11y_should_load', $load );
	}

	/**
	 * Re-apply saved visitor classes before the page paints, to avoid a flash of default styles.
	 */
	public static function early_apply() {
		if ( ! self::should_load() ) {
			return;
		}
		$key = wp_json_encode( self::STORAGE_KEY );
		$js  = '(function(){try{var d=JSON.parse(localStorage.getItem(' . $key . ')||"null");'
			. 'if(d&&Array.isArray(d.classes)){var c=document.documentElement.classList;'
			. 'd.classes.forEach(function(n){if(typeof n==="string"&&/^pk-a11y-[a-z0-9-]+$/.test(n)){c.add(n);}});}}catch(e){}})();';
		wp_print_inline_script_tag( $js, array( 'id' => 'pk-a11y-early' ) );
	}

	/**
	 * Enqueue the page overrides stylesheet and the widget script.
	 */
	public static function enqueue() {
		if ( ! self::should_load() ) {
			return;
		}
		$s = PK_A11y_Settings::get();

		wp_enqueue_style( 'pk-a11y', PK_A11Y_URL . 'assets/css/pk-a11y.css', array(), PK_A11Y_VERSION );
		wp_enqueue_script( 'pk-a11y-widget', PK_A11Y_URL . 'assets/js/widget.js', array(), PK_A11Y_VERSION, array( 'in_footer' => true ) );

		$config = array(
			'cssUrl'       => add_query_arg( 'ver', PK_A11Y_VERSION, PK_A11Y_URL . 'assets/css/widget.css' ),
			'storageKey'   => self::STORAGE_KEY,
			'position'     => $s['position'],
			'color'        => $s['color'],
			'offset'       => (int) $s['offset'],
			'statementUrl' => $s['statement_url'],
			'features'     => array_map( 'boolval', $s['features'] ),
			'i18n'         => self::strings(),
		);

		wp_add_inline_script( 'pk-a11y-widget', 'window.PaktolusA11yConfig = ' . wp_json_encode( $config ) . ';', 'before' );
	}

	/**
	 * Labels used when the enhancer derives a name for an icon-only control.
	 *
	 * @return array<string,string>
	 */
	private static function label_strings() {
		return array(
			'search'       => __( 'Search', 'paktolus-accessibility' ),
			'menu'         => __( 'Menu', 'paktolus-accessibility' ),
			'close'        => __( 'Close', 'paktolus-accessibility' ),
			'cart'         => __( 'Cart', 'paktolus-accessibility' ),
			'account'      => __( 'Account', 'paktolus-accessibility' ),
			'wishlist'     => __( 'Wishlist', 'paktolus-accessibility' ),
			'share'        => __( 'Share', 'paktolus-accessibility' ),
			'play'         => __( 'Play', 'paktolus-accessibility' ),
			'pause'        => __( 'Pause', 'paktolus-accessibility' ),
			'next'         => __( 'Next', 'paktolus-accessibility' ),
			'previous'     => __( 'Previous', 'paktolus-accessibility' ),
			'top'          => __( 'Back to top', 'paktolus-accessibility' ),
			'phone'        => __( 'Call', 'paktolus-accessibility' ),
			'email'        => __( 'Email', 'paktolus-accessibility' ),
			'home'         => __( 'Home', 'paktolus-accessibility' ),
			'print'        => __( 'Print', 'paktolus-accessibility' ),
			'download'     => __( 'Download', 'paktolus-accessibility' ),
			'filter'       => __( 'Filter', 'paktolus-accessibility' ),
			'settings'     => __( 'Settings', 'paktolus-accessibility' ),
			'expand'       => __( 'Expand', 'paktolus-accessibility' ),
			'collapse'     => __( 'Collapse', 'paktolus-accessibility' ),
			'edit'         => __( 'Edit', 'paktolus-accessibility' ),
			'delete'       => __( 'Delete', 'paktolus-accessibility' ),
			'info'         => __( 'More information', 'paktolus-accessibility' ),
			'help'         => __( 'Help', 'paktolus-accessibility' ),
			'location'     => __( 'Location', 'paktolus-accessibility' ),
			'language'     => __( 'Language', 'paktolus-accessibility' ),
			'mute'         => __( 'Mute', 'paktolus-accessibility' ),
			'volume'       => __( 'Volume', 'paktolus-accessibility' ),
			'fullscreen'   => __( 'Full screen', 'paktolus-accessibility' ),
			'zoom'         => __( 'Zoom', 'paktolus-accessibility' ),
			'login'        => __( 'Log in', 'paktolus-accessibility' ),
			'logout'       => __( 'Log out', 'paktolus-accessibility' ),
			'notification' => __( 'Notifications', 'paktolus-accessibility' ),
			'chat'         => __( 'Chat', 'paktolus-accessibility' ),
			'calendar'     => __( 'Calendar', 'paktolus-accessibility' ),
			'video'        => __( 'Video', 'paktolus-accessibility' ),
			'more'         => __( 'More options', 'paktolus-accessibility' ),
			'rss'          => __( 'RSS feed', 'paktolus-accessibility' ),
			'refresh'      => __( 'Refresh', 'paktolus-accessibility' ),
			'sort'         => __( 'Sort', 'paktolus-accessibility' ),
			'grid'         => __( 'Grid view', 'paktolus-accessibility' ),
			'compare'      => __( 'Compare', 'paktolus-accessibility' ),
			'submit'       => __( 'Submit', 'paktolus-accessibility' ),
			'youtubeVideo' => __( 'YouTube video', 'paktolus-accessibility' ),
			'vimeoVideo'   => __( 'Vimeo video', 'paktolus-accessibility' ),
			'map'          => __( 'Map', 'paktolus-accessibility' ),
		);
	}

	/**
	 * Translatable UI strings.
	 *
	 * @return array<string,string>
	 */
	private static function strings() {
		return array(
			'title'             => __( 'Accessibility', 'paktolus-accessibility' ),
			'openMenu'          => __( 'Open accessibility menu', 'paktolus-accessibility' ),
			'closeMenu'         => __( 'Close accessibility menu', 'paktolus-accessibility' ),
			'profiles'          => __( 'Accessibility profiles', 'paktolus-accessibility' ),
			'content'           => __( 'Content adjustments', 'paktolus-accessibility' ),
			'color'             => __( 'Color & contrast', 'paktolus-accessibility' ),
			'orientation'       => __( 'Orientation & navigation', 'paktolus-accessibility' ),
			'fontSize'          => __( 'Font size', 'paktolus-accessibility' ),
			'lineHeight'        => __( 'Line height', 'paktolus-accessibility' ),
			'letterSpacing'     => __( 'Letter spacing', 'paktolus-accessibility' ),
			'wordSpacing'       => __( 'Word spacing', 'paktolus-accessibility' ),
			'decrease'          => __( 'Decrease', 'paktolus-accessibility' ),
			'increase'          => __( 'Increase', 'paktolus-accessibility' ),
			'levelDefault'      => __( 'Default', 'paktolus-accessibility' ),
			'levelMedium'       => __( 'Medium', 'paktolus-accessibility' ),
			'levelLarge'        => __( 'Large', 'paktolus-accessibility' ),
			'levelXLarge'       => __( 'Extra large', 'paktolus-accessibility' ),
			'readableFont'      => __( 'Readable font', 'paktolus-accessibility' ),
			'alignLeft'         => __( 'Align text left', 'paktolus-accessibility' ),
			'highlightLinks'    => __( 'Highlight links', 'paktolus-accessibility' ),
			'highlightHeadings' => __( 'Highlight headings', 'paktolus-accessibility' ),
			'bigCursor'         => __( 'Big cursor', 'paktolus-accessibility' ),
			'readingGuide'      => __( 'Reading guide', 'paktolus-accessibility' ),
			'readingMask'       => __( 'Reading mask', 'paktolus-accessibility' ),
			'stopAnimations'    => __( 'Stop animations', 'paktolus-accessibility' ),
			'hideImages'        => __( 'Hide images', 'paktolus-accessibility' ),
			'highlightFocus'    => __( 'Highlight focus', 'paktolus-accessibility' ),
			'contrastDark'      => __( 'Dark contrast', 'paktolus-accessibility' ),
			'contrastLight'     => __( 'Light contrast', 'paktolus-accessibility' ),
			'contrastHigh'      => __( 'High contrast', 'paktolus-accessibility' ),
			'contrastInvert'    => __( 'Invert colors', 'paktolus-accessibility' ),
			'contrastMono'      => __( 'Monochrome', 'paktolus-accessibility' ),
			'contrastLowsat'    => __( 'Low saturation', 'paktolus-accessibility' ),
			'contrastHighsat'   => __( 'High saturation', 'paktolus-accessibility' ),
			'profileVision'     => __( 'Vision impaired', 'paktolus-accessibility' ),
			'profileDyslexia'   => __( 'Dyslexia friendly', 'paktolus-accessibility' ),
			'profileAdhd'       => __( 'ADHD friendly', 'paktolus-accessibility' ),
			'profileSeizure'    => __( 'Seizure safe', 'paktolus-accessibility' ),
			'profileKeyboard'   => __( 'Keyboard navigation', 'paktolus-accessibility' ),
			'reset'             => __( 'Reset all settings', 'paktolus-accessibility' ),
			'resetDone'         => __( 'All accessibility settings have been reset.', 'paktolus-accessibility' ),
			/* translators: %s: profile name. */
			'profileOn'         => __( '%s profile turned on.', 'paktolus-accessibility' ),
			/* translators: %s: profile name. */
			'profileOff'        => __( '%s profile turned off.', 'paktolus-accessibility' ),
			'statement'         => __( 'Accessibility statement', 'paktolus-accessibility' ),
			'dyslexiaFont'      => __( 'Dyslexia friendly', 'paktolus-accessibility' ),
			'tooltips'          => __( 'Tooltips', 'paktolus-accessibility' ),
			'oversized'         => __( 'Oversized widget', 'paktolus-accessibility' ),
			'moveLeft'          => __( 'Move widget to the left', 'paktolus-accessibility' ),
			'moveRight'         => __( 'Move widget to the right', 'paktolus-accessibility' ),
			'hideWidget'        => __( 'Hide widget', 'paktolus-accessibility' ),
			/* translators: %s: keyboard shortcut, e.g. Alt+A. */
			'hiddenNotice'      => __( 'Accessibility widget hidden. Press %s to show it again.', 'paktolus-accessibility' ),
			'hiddenNoticeReload' => __( 'Accessibility widget hidden until the page is reloaded.', 'paktolus-accessibility' ),
			// Page structure.
			'pageStructure'     => __( 'Page structure', 'paktolus-accessibility' ),
			'headings'          => __( 'Headings', 'paktolus-accessibility' ),
			'landmarks'         => __( 'Regions', 'paktolus-accessibility' ),
			'links'             => __( 'Links', 'paktolus-accessibility' ),
			'back'              => __( 'Back', 'paktolus-accessibility' ),
			'noneFound'         => __( 'None found on this page.', 'paktolus-accessibility' ),
			'lmBanner'          => __( 'Header', 'paktolus-accessibility' ),
			'lmNavigation'      => __( 'Navigation', 'paktolus-accessibility' ),
			'lmMain'            => __( 'Main content', 'paktolus-accessibility' ),
			'lmComplementary'   => __( 'Sidebar', 'paktolus-accessibility' ),
			'lmContentinfo'     => __( 'Footer', 'paktolus-accessibility' ),
			'lmSearch'          => __( 'Search', 'paktolus-accessibility' ),
			'lmForm'            => __( 'Form', 'paktolus-accessibility' ),
			'lmRegion'          => __( 'Region', 'paktolus-accessibility' ),
			// Text to speech.
			'audio'             => __( 'Text to speech', 'paktolus-accessibility' ),
			'readPage'          => __( 'Read page', 'paktolus-accessibility' ),
			'pause'             => __( 'Pause', 'paktolus-accessibility' ),
			'resume'            => __( 'Resume', 'paktolus-accessibility' ),
			'stop'              => __( 'Stop', 'paktolus-accessibility' ),
			'pauseReading'      => __( 'Pause reading', 'paktolus-accessibility' ),
			'resumeReading'     => __( 'Resume reading', 'paktolus-accessibility' ),
			'stopReading'       => __( 'Stop reading', 'paktolus-accessibility' ),
			'reading'           => __( 'Reading…', 'paktolus-accessibility' ),
			'paused'            => __( 'Paused', 'paktolus-accessibility' ),
			'ttsPlayer'         => __( 'Text to speech controls', 'paktolus-accessibility' ),
			'readingSpeed'      => __( 'Reading speed', 'paktolus-accessibility' ),
			'readOnClick'       => __( 'Screen reader', 'paktolus-accessibility' ),
			'ttsUnavailable'    => __( 'Text to speech is not available in this browser. Try another browser or install a system voice.', 'paktolus-accessibility' ),
			/* translators: %s: image alternative text. */
			'imageLabel'        => __( 'Image: %s', 'paktolus-accessibility' ),
		);
	}
}
