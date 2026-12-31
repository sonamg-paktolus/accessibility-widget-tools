<?php
/**
 * Site-wide accessibility scanner: Tools > Accessibility Scan.
 *
 * Pages are loaded in a same-origin iframe from the admin screen, scanned with axe-core
 * (original markup, then with the DOM enhancement layer applied) and the results are saved.
 *
 * @package PaktolusAccessibility
 */

defined( 'ABSPATH' ) || exit;

/**
 * Admin scanner.
 */
class PK_A11y_Scanner {

	const OPTION      = 'pk_a11y_scan_results';
	const PAGE        = 'pk-a11y-scan';
	const QUERY       = 'pk_a11y_scan';
	const NONCE       = 'pk_a11y_scan';
	const REPORT_NONCE = 'pk_a11y_report';
	const MAX_RESULTS = 300;
	const IMPACTS     = array( 'critical', 'serious', 'moderate', 'minor' );

	/**
	 * Hook into WordPress.
	 */
	public static function init() {
		add_action( 'admin_menu', array( __CLASS__, 'menu' ), 9 );
		add_action( 'wp_ajax_pk_a11y_report', array( __CLASS__, 'ajax_report' ) );
		add_action( 'admin_enqueue_scripts', array( __CLASS__, 'assets' ) );
		add_action( 'wp_ajax_pk_a11y_scan_save', array( __CLASS__, 'ajax_save' ) );
		add_action( 'wp_ajax_pk_a11y_scan_clear', array( __CLASS__, 'ajax_clear' ) );

		// Front end, when the scanner loads a page: no admin bar, enhancer waits to be started by the scanner.
		add_filter( 'show_admin_bar', array( __CLASS__, 'hide_admin_bar' ) );
		add_filter( 'pk_a11y_dom_config', array( __CLASS__, 'scan_dom_config' ) );
		// The visitor widget would apply the administrator's own saved preferences (contrast, text size) to the scan.
		add_filter( 'pk_a11y_should_load', array( __CLASS__, 'hide_widget' ), PHP_INT_MAX );
	}

	/**
	 * Whether the current front-end request comes from the scanner.
	 *
	 * @return bool
	 */
	public static function is_scan_request() {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Read-only rendering switch, admins only.
		return isset( $_GET[ self::QUERY ] ) && ! is_admin() && current_user_can( 'manage_options' );
	}

	/**
	 * Hide the admin bar inside scan frames so it is not part of the results.
	 *
	 * @param bool $show Whether to show the admin bar.
	 * @return bool
	 */
	public static function hide_admin_bar( $show ) {
		return self::is_scan_request() ? false : $show;
	}

	/**
	 * Keep the visitor widget and its saved preferences out of scan frames.
	 *
	 * @param bool $load Whether to load the widget.
	 * @return bool
	 */
	public static function hide_widget( $load ) {
		return self::is_scan_request() ? false : $load;
	}

	/**
	 * In scan frames the scanner starts the enhancer itself, after measuring the original markup.
	 *
	 * The site's own mode ("Fix and report" or "Report only") is kept, so results match what visitors get.
	 *
	 * @param array $config Enhancer config.
	 * @return array
	 */
	public static function scan_dom_config( $config ) {
		if ( self::is_scan_request() ) {
			$config['autoInit'] = false;
			$config['debug']    = false;
		}
		return $config;
	}

	/**
	 * Add Tools > Accessibility Scan.
	 */
	public static function menu() {
		add_menu_page(
			__( 'Accessibility Report', 'paktolus-accessibility' ),
			__( 'Accessibility', 'paktolus-accessibility' ),
			'manage_options',
			self::PAGE,
			array( __CLASS__, 'render' ),
			'dashicons-universal-access-alt',
			81
		);
		add_submenu_page(
			self::PAGE,
			__( 'Accessibility Report', 'paktolus-accessibility' ),
			__( 'Report', 'paktolus-accessibility' ),
			'manage_options',
			self::PAGE,
			array( __CLASS__, 'render' )
		);
	}

	/**
	 * URLs offered for scanning: one of each template type plus all pages.
	 *
	 * @return array<int,array{url:string,label:string,type:string}>
	 */
	public static function urls() {
		$urls = array();
		$add  = static function ( $url, $label, $type ) use ( &$urls ) {
			$url = is_string( $url ) ? $url : '';
			if ( '' === $url || isset( $urls[ $url ] ) ) {
				return;
			}
			$urls[ $url ] = array(
				'url'   => $url,
				'label' => wp_strip_all_tags( (string) $label ),
				'type'  => $type,
			);
		};

		$add( home_url( '/' ), __( 'Home page', 'paktolus-accessibility' ), __( 'Home', 'paktolus-accessibility' ) );

		$blog = (int) get_option( 'page_for_posts' );
		if ( $blog ) {
			$add( get_permalink( $blog ), get_the_title( $blog ), __( 'Blog', 'paktolus-accessibility' ) );
		}

		$pages = get_posts(
			array(
				'post_type'      => 'page',
				'post_status'    => 'publish',
				'posts_per_page' => 60,
				'orderby'        => array(
					'menu_order' => 'ASC',
					'title'      => 'ASC',
				),
				'fields'         => 'ids',
			)
		);
		foreach ( $pages as $id ) {
			$add( get_permalink( $id ), get_the_title( $id ), __( 'Page', 'paktolus-accessibility' ) );
		}

		foreach ( get_post_types( array( 'public' => true ), 'objects' ) as $type ) {
			if ( in_array( $type->name, array( 'page', 'attachment' ), true ) ) {
				continue;
			}
			$ids = get_posts(
				array(
					'post_type'      => $type->name,
					'post_status'    => 'publish',
					'posts_per_page' => 3,
					'fields'         => 'ids',
				)
			);
			foreach ( $ids as $id ) {
				$add( get_permalink( $id ), get_the_title( $id ), $type->labels->singular_name );
			}
			if ( $type->has_archive ) {
				$add( get_post_type_archive_link( $type->name ), $type->labels->name, __( 'Archive', 'paktolus-accessibility' ) );
			}
		}

		foreach ( get_taxonomies( array( 'public' => true ), 'objects' ) as $tax ) {
			if ( 'post_format' === $tax->name ) {
				continue;
			}
			$terms = get_terms(
				array(
					'taxonomy'   => $tax->name,
					'number'     => 1,
					'hide_empty' => true,
				)
			);
			if ( ! is_wp_error( $terms ) && $terms ) {
				$link = get_term_link( $terms[0] );
				if ( ! is_wp_error( $link ) ) {
					$add( $link, $tax->labels->name . ': ' . $terms[0]->name, __( 'Archive', 'paktolus-accessibility' ) );
				}
			}
		}

		$add( add_query_arg( 's', 'test', home_url( '/' ) ), __( 'Search results', 'paktolus-accessibility' ), __( 'Search', 'paktolus-accessibility' ) );
		$add( home_url( '/pk-a11y-page-not-found/' ), __( 'Page not found (404)', 'paktolus-accessibility' ), '404' );

		/**
		 * Filter the list of URLs offered for scanning.
		 *
		 * @param array $urls List of { url, label, type }.
		 */
		$urls = apply_filters( 'pk_a11y_scan_urls', array_values( $urls ) );

		return array_slice( array_values( array_filter( (array) $urls, array( __CLASS__, 'is_local_entry' ) ) ), 0, 150 );
	}

	/**
	 * Only URLs on this site can be scanned (same origin is required to read the iframe).
	 *
	 * @param string $url URL.
	 * @return bool
	 */
	public static function is_local_url( $url ) {
		$home = wp_parse_url( home_url() );
		$u    = wp_parse_url( (string) $url );
		return is_array( $u ) && isset( $u['host'], $home['host'] ) && strtolower( $u['host'] ) === strtolower( $home['host'] )
			&& in_array( $u['scheme'] ?? '', array( 'http', 'https' ), true );
	}

	/**
	 * Array filter callback for URL entries.
	 *
	 * @param mixed $entry Entry.
	 * @return bool
	 */
	public static function is_local_entry( $entry ) {
		return is_array( $entry ) && isset( $entry['url'] ) && self::is_local_url( $entry['url'] );
	}

	/**
	 * Saved results.
	 *
	 * @return array
	 */
	public static function results() {
		$r = get_option( self::OPTION, array() );
		return is_array( $r ) ? $r : array();
	}

	/**
	 * Enqueue the scanner on its own screen only.
	 *
	 * @param string $hook Current admin page hook.
	 */
	public static function assets( $hook ) {
		if ( 'toplevel_page_' . self::PAGE !== $hook ) {
			return;
		}
		wp_enqueue_style( 'pk-a11y-scanner', PK_A11Y_URL . 'assets/css/admin-scanner.css', array(), PK_A11Y_VERSION );
		wp_enqueue_script( 'pk-a11y-scanner', PK_A11Y_URL . 'assets/js/admin-scanner.js', array(), PK_A11Y_VERSION, array( 'in_footer' => true ) );

		$config = array(
			'ajaxUrl'   => admin_url( 'admin-ajax.php' ),
			'nonce'     => wp_create_nonce( self::NONCE ),
			'axeUrl'    => PK_A11Y_URL . 'assets/vendor/axe-core/axe.min.js?ver=4.14.1',
			'scanParam' => self::QUERY,
			'tags'      => array( 'wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa' ),
			'urls'      => self::urls(),
			'results'   => (object) self::results(),
			'i18n'      => self::strings(),
		);
		wp_add_inline_script( 'pk-a11y-scanner', 'window.PkA11yScan = ' . wp_json_encode( $config ) . ';', 'before' );
	}

	/**
	 * UI strings for the scanner script.
	 *
	 * @return array<string,string>
	 */
	private static function strings() {
		return array(
			/* translators: 1: current number, 2: total, 3: page label. */
			'scanning'       => __( 'Scanning %1$s of %2$s: %3$s', 'paktolus-accessibility' ),
			/* translators: %s: number of pages. */
			'done'           => __( 'Scan finished: %s page(s) scanned.', 'paktolus-accessibility' ),
			'stopped'        => __( 'Scan stopped.', 'paktolus-accessibility' ),
			'nothing'        => __( 'Select at least one page to scan.', 'paktolus-accessibility' ),
			'confirmClear'   => __( 'Delete all saved scan results?', 'paktolus-accessibility' ),
			'cleared'        => __( 'Saved results deleted.', 'paktolus-accessibility' ),
			'loadError'      => __( 'The page could not be loaded for scanning (timeout, or the site forbids being shown in a frame).', 'paktolus-accessibility' ),
			/* translators: %s: address of the page that was loaded instead. */
			'redirected'     => __( 'Not scanned: the address leads to another page (%s).', 'paktolus-accessibility' ),
			/* translators: %s: HTTP status code. */
			'badStatus'      => __( 'Not scanned: unexpected server response (HTTP status %s).', 'paktolus-accessibility' ),
			/* translators: 1: date, 2: error message. */
			'lastScanFailed' => __( 'The scan on %1$s failed, so older results are shown. %2$s', 'paktolus-accessibility' ),
			'lastBrowsed'    => __( 'Last browsed', 'paktolus-accessibility' ),
			'checkTitle'     => __( 'Needs manual check', 'paktolus-accessibility' ),
			'checkIntro'     => __( 'The checker could not decide these automatically, for example text over an image or gradient. They may or may not be problems: check them by eye.', 'paktolus-accessibility' ),
			/* translators: %s: number of elements. */
			'nCheck'         => __( '%s to check', 'paktolus-accessibility' ),
			'reportOnly'     => __( 'Markup enhancements are set to "Report only", so nothing was fixed on this page.', 'paktolus-accessibility' ),
			'saveError'      => __( 'The result could not be saved.', 'paktolus-accessibility' ),
			'axeError'       => __( 'The accessibility checker (axe-core) could not be loaded into the page.', 'paktolus-accessibility' ),
			'invalidUrl'     => __( 'Only addresses on this website can be scanned.', 'paktolus-accessibility' ),
			'noResults'      => __( 'No scan results yet. Select pages above and choose "Scan selected pages".', 'paktolus-accessibility' ),
			'notScanned'     => __( 'Not scanned', 'paktolus-accessibility' ),
			'pagesScanned'   => __( 'Pages in report', 'paktolus-accessibility' ),
			'issuesOriginal' => __( 'Problems in original markup', 'paktolus-accessibility' ),
			'issuesAfter'    => __( 'Problems with enhancements', 'paktolus-accessibility' ),
			'autoFixed'      => __( 'Fixes applied automatically', 'paktolus-accessibility' ),
			'toReview'       => __( 'Generated labels to review', 'paktolus-accessibility' ),
			/* translators: %s: number of fixes. */
			'nFixed'         => __( '%s fixed', 'paktolus-accessibility' ),
			/* translators: %s: number of generated values. */
			'nReview'        => __( '%s to review', 'paktolus-accessibility' ),
			'fixedTitle'     => __( 'Fixed automatically by the plugin', 'paktolus-accessibility' ),
			'fixedIntro'     => __( 'These are applied in the page for every visitor. Values marked "Review" were generated from the page (icon names, link destinations, field names): check they are right, and ideally add them to the theme or content permanently.', 'paktolus-accessibility' ),
			'manualHead'     => __( 'Needs a fix in the theme or content', 'paktolus-accessibility' ),
			'manualIntro'    => __( 'These cannot be fixed safely by script (for example meaningful image descriptions, heading order, color contrast). Fix them in the theme, page builder or content.', 'paktolus-accessibility' ),
			'example'        => __( 'Example', 'paktolus-accessibility' ),
			'applied'        => __( 'Applied', 'paktolus-accessibility' ),
			'review'         => __( 'Review', 'paktolus-accessibility' ),
			'added'          => __( 'Added', 'paktolus-accessibility' ),
			'sourceAuto'     => __( 'Collected while browsing', 'paktolus-accessibility' ),
			'sourceScan'     => __( 'Full scan', 'paktolus-accessibility' ),
			'noAxeYet'       => __( 'Collected automatically. Run "Scan selected pages" for the full axe-core check (including color contrast).', 'paktolus-accessibility' ),
			'needsWork'      => __( 'Problems needing a theme or content fix', 'paktolus-accessibility' ),
			'fixedByLayer'   => __( 'Fixed by enhancement layer', 'paktolus-accessibility' ),
			'topIssues'      => __( 'Most common problems across the site', 'paktolus-accessibility' ),
			'byPage'         => __( 'Results by page', 'paktolus-accessibility' ),
			'rule'           => __( 'Problem', 'paktolus-accessibility' ),
			'impact'         => __( 'Severity', 'paktolus-accessibility' ),
			'wcag'           => __( 'WCAG', 'paktolus-accessibility' ),
			'pages'          => __( 'Pages', 'paktolus-accessibility' ),
			'elements'       => __( 'Elements (original / now)', 'paktolus-accessibility' ),
			'status'         => __( 'Status', 'paktolus-accessibility' ),
			'learnMore'      => __( 'How to fix', 'paktolus-accessibility' ),
			'affected'       => __( 'Affected elements', 'paktolus-accessibility' ),
			'manualTitle'    => __( 'Also reported by the enhancement layer (needs manual work)', 'paktolus-accessibility' ),
			'noViolations'   => __( 'No automatically detectable problems. Manual keyboard and screen reader testing is still required.', 'paktolus-accessibility' ),
			'scannedAt'      => __( 'Scanned', 'paktolus-accessibility' ),
			'desktop'        => __( 'Desktop', 'paktolus-accessibility' ),
			'mobile'         => __( 'Mobile', 'paktolus-accessibility' ),
			/* translators: %s: number of problems. */
			'nProblems'      => __( '%s problem(s)', 'paktolus-accessibility' ),
			'critical'       => __( 'Critical', 'paktolus-accessibility' ),
			'serious'        => __( 'Serious', 'paktolus-accessibility' ),
			'moderate'       => __( 'Moderate', 'paktolus-accessibility' ),
			'minor'          => __( 'Minor', 'paktolus-accessibility' ),
			'enhancerOff'    => __( 'Enhancement layer not active on this page; only original markup was scanned.', 'paktolus-accessibility' ),
			'recommendation' => __( 'Recommendation', 'paktolus-accessibility' ),
		);
	}

	/**
	 * Render the scanner screen. Results are rendered by the script from saved data.
	 */
	public static function render() {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}
		$settings_url = PK_A11y_Settings::url();
		?>
		<div class="wrap pk-scan">
			<h1><?php esc_html_e( 'Accessibility Report', 'paktolus-accessibility' ); ?></h1>
			<p class="pk-scan-intro">
				<?php esc_html_e( 'Shows what the plugin fixed automatically on each page and what still needs a fix in the theme or content. Pages are added automatically while logged-in editors browse the site. Use "Scan selected pages" for a full check of all pages against WCAG 2.2 A/AA rules with axe-core. Each page is checked twice: the original markup, and with the markup enhancement layer applied. Problems that remain need a fix in the theme, plugin templates or content.', 'paktolus-accessibility' ); ?>
				<a href="<?php echo esc_url( $settings_url ); ?>"><?php esc_html_e( 'Widget and enhancement settings', 'paktolus-accessibility' ); ?></a>
			</p>
			<div class="notice notice-info inline"><p><?php esc_html_e( 'Automated tools find only part of all accessibility problems (roughly a third). A clean scan does not mean the site is WCAG compliant: also test with the keyboard and a screen reader.', 'paktolus-accessibility' ); ?></p></div>

			<h2><?php esc_html_e( 'Pages to scan', 'paktolus-accessibility' ); ?></h2>
			<div class="pk-scan-controls">
				<label for="pk-scan-viewport"><?php esc_html_e( 'Screen size', 'paktolus-accessibility' ); ?></label>
				<select id="pk-scan-viewport">
					<option value="desktop"><?php esc_html_e( 'Desktop (1280 px)', 'paktolus-accessibility' ); ?></option>
					<option value="mobile"><?php esc_html_e( 'Mobile (390 px)', 'paktolus-accessibility' ); ?></option>
				</select>
				<button type="button" class="button button-primary" id="pk-scan-start"><?php esc_html_e( 'Scan selected pages', 'paktolus-accessibility' ); ?></button>
				<button type="button" class="button" id="pk-scan-stop" disabled><?php esc_html_e( 'Stop', 'paktolus-accessibility' ); ?></button>
				<button type="button" class="button" id="pk-scan-export"><?php esc_html_e( 'Export CSV', 'paktolus-accessibility' ); ?></button>
				<button type="button" class="button button-link-delete" id="pk-scan-clear"><?php esc_html_e( 'Delete results', 'paktolus-accessibility' ); ?></button>
			</div>
			<p id="pk-scan-status" class="pk-scan-status" role="status" aria-live="polite"></p>

			<form id="pk-scan-add" class="pk-scan-add">
				<label for="pk-scan-url"><?php esc_html_e( 'Add another address on this site', 'paktolus-accessibility' ); ?></label>
				<input type="url" id="pk-scan-url" class="regular-text" placeholder="<?php echo esc_attr( home_url( '/' ) ); ?>" />
				<button type="submit" class="button"><?php esc_html_e( 'Add', 'paktolus-accessibility' ); ?></button>
			</form>

			<table class="widefat striped pk-scan-urls">
				<caption class="screen-reader-text"><?php esc_html_e( 'Pages available for scanning', 'paktolus-accessibility' ); ?></caption>
				<thead>
					<tr>
						<td class="check-column"><input type="checkbox" id="pk-scan-all" aria-label="<?php esc_attr_e( 'Select all pages', 'paktolus-accessibility' ); ?>" checked /></td>
						<th scope="col"><?php esc_html_e( 'Page', 'paktolus-accessibility' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Type', 'paktolus-accessibility' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Last result', 'paktolus-accessibility' ); ?></th>
					</tr>
				</thead>
				<tbody id="pk-scan-url-rows"></tbody>
			</table>

			<div id="pk-scan-results" class="pk-scan-results"></div>
			<noscript><p><?php esc_html_e( 'The scanner needs JavaScript.', 'paktolus-accessibility' ); ?></p></noscript>
		</div>
		<?php
	}

	/**
	 * Save one page result (AJAX).
	 */
	public static function ajax_save() {
		check_ajax_referer( self::NONCE, 'nonce' );
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_send_json_error( null, 403 );
		}
		$raw  = isset( $_POST['result'] ) ? wp_unslash( $_POST['result'] ) : ''; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- JSON, sanitized field by field below.
		$data = json_decode( is_string( $raw ) ? $raw : '', true );
		$res  = is_array( $data ) ? self::sanitize_result( $data ) : null;
		if ( ! $res ) {
			wp_send_json_error( null, 400 );
		}

		$res['source'] = 'scan';
		$res['axe']    = '' === $res['error'];
		if ( $res['axe'] ) {
			$res['axeAt'] = $res['scannedAt'];
		}
		$key = self::store( $res );

		wp_send_json_success( array( 'key' => $key, 'result' => self::results()[ $key ] ?? $res ) );
	}

	/**
	 * Store the findings the enhancer sends while a logged-in editor browses the front end (AJAX).
	 */
	public static function ajax_report() {
		check_ajax_referer( self::REPORT_NONCE, 'nonce' );
		if ( ! current_user_can( 'edit_posts' ) ) {
			wp_send_json_error( null, 403 );
		}
		$raw  = isset( $_POST['result'] ) ? wp_unslash( $_POST['result'] ) : ''; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- JSON, sanitized field by field.
		$data = json_decode( is_string( $raw ) ? $raw : '', true );
		$res  = is_array( $data ) ? self::sanitize_result( $data ) : null;
		if ( ! $res ) {
			wp_send_json_error( null, 400 );
		}
		$res['source'] = 'auto';
		self::store( $res );
		wp_send_json_success();
	}

	/**
	 * Save a result.
	 *
	 * An automatic report never changes an earlier full scan of that page, it only records the visit:
	 * mixing new findings with old axe-core results would make the old ones look current.
	 * A failed scan keeps the last good result and records the error next to it.
	 *
	 * @param array $res Sanitized result.
	 * @return string Key.
	 */
	private static function store( array $res ) {
		$all = self::results();
		$key = $res['viewport'] . '|' . $res['url'];
		$old = $all[ $key ] ?? null;
		if ( is_array( $old ) && empty( $old['error'] ) ) {
			if ( '' !== $res['error'] ) {
				$old['lastError']   = $res['error'];
				$old['lastErrorAt'] = $res['scannedAt'];
				$res                = $old;
			} elseif ( 'auto' === $res['source'] && ! empty( $old['axe'] ) ) {
				$old['browsedAt'] = $res['scannedAt'];
				$res              = $old;
			}
		}
		unset( $all[ $key ] );
		$all[ $key ] = $res;
		if ( count( $all ) > self::MAX_RESULTS ) {
			$all = array_slice( $all, -self::MAX_RESULTS, null, true );
		}
		update_option( self::OPTION, $all, false );
		return $key;
	}

	/**
	 * Delete all results (AJAX).
	 */
	public static function ajax_clear() {
		check_ajax_referer( self::NONCE, 'nonce' );
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_send_json_error( null, 403 );
		}
		delete_option( self::OPTION );
		wp_send_json_success();
	}

	/**
	 * Validate and sanitize one scan result coming from the browser.
	 *
	 * @param array $d Decoded JSON.
	 * @return array|null
	 */
	public static function sanitize_result( array $d ) {
		$url = isset( $d['url'] ) ? esc_url_raw( (string) $d['url'] ) : '';
		if ( ! $url || ! self::is_local_url( $url ) ) {
			return null;
		}
		$text = static function ( $v, $max ) {
			$v = is_scalar( $v ) ? sanitize_text_field( (string) $v ) : '';
			return function_exists( 'mb_substr' ) ? mb_substr( $v, 0, $max ) : substr( $v, 0, $max );
		};
		// Code snippets are stored as plain text and always escaped on output.
		$code = static function ( $v, $max ) {
			$v = is_scalar( $v ) ? wp_check_invalid_utf8( (string) $v ) : '';
			$v = preg_replace( '/[\x00-\x08\x0B\x0C\x0E-\x1F]/', '', $v );
			return function_exists( 'mb_substr' ) ? mb_substr( $v, 0, $max ) : substr( $v, 0, $max );
		};
		$impact = static function ( $v ) {
			return in_array( $v, self::IMPACTS, true ) ? $v : 'minor';
		};
		$tags = static function ( $v ) {
			return array_values( array_filter( array_map( 'strval', (array) $v ), static function ( $t ) {
				return (bool) preg_match( '/^wcag[0-9a-z]{1,8}$/', $t );
			} ) );
		};
		$violations = static function ( $list ) use ( $text, $code, $impact, $tags ) {
			$out = array();
			foreach ( array_slice( (array) $list, 0, 80 ) as $v ) {
				if ( ! is_array( $v ) || empty( $v['id'] ) ) {
					continue;
				}
				$nodes = array();
				foreach ( array_slice( (array) ( $v['nodes'] ?? array() ), 0, 10 ) as $n ) {
					if ( is_array( $n ) ) {
						$nodes[] = array(
							'target' => $code( $n['target'] ?? '', 300 ),
							'html'   => $code( $n['html'] ?? '', 300 ),
							'why'    => $text( $n['why'] ?? '', 300 ),
						);
					}
				}
				$help_url = esc_url_raw( (string) ( $v['helpUrl'] ?? '' ) );
				$out[]    = array(
					'id'      => preg_replace( '/[^a-z0-9-]/', '', strtolower( (string) $v['id'] ) ),
					'impact'  => $impact( $v['impact'] ?? '' ),
					'help'    => $text( $v['help'] ?? '', 300 ),
					'helpUrl' => 0 === strpos( $help_url, 'https://dequeuniversity.com/' ) ? $help_url : '',
					'tags'    => $tags( $v['tags'] ?? array() ),
					'count'   => max( 0, (int) ( $v['count'] ?? count( $nodes ) ) ),
					'nodes'   => $nodes,
				);
			}
			return $out;
		};

		$issues = static function ( $list ) use ( $text, $code, $impact ) {
			$out = array();
			foreach ( array_slice( (array) $list, 0, 150 ) as $m ) {
				if ( ! is_array( $m ) || empty( $m['id'] ) ) {
					continue;
				}
				$out[] = array(
					'id'             => preg_replace( '/[^a-z0-9-]/', '', strtolower( (string) $m['id'] ) ),
					'severity'       => $impact( $m['severity'] ?? '' ),
					'message'        => $text( $m['message'] ?? '', 400 ),
					'element'        => $code( $m['element'] ?? '', 300 ),
					'snippet'        => $code( $m['snippet'] ?? '', 300 ),
					'recommendation' => $text( $m['recommendation'] ?? '', 400 ),
					'applied'        => $code( $m['applied'] ?? '', 300 ),
					'review'         => ! empty( $m['review'] ),
					'wcag'           => array_values( array_filter( array_map( static function ( $w ) {
						return preg_match( '/^\d\.\d{1,2}\.\d{1,2}$/', (string) $w ) ? (string) $w : '';
					}, (array) ( $m['wcag'] ?? array() ) ) ) ),
				);
			}
			return $out;
		};

		$manual = $issues( $d['manual'] ?? array() );
		return array(
			'url'       => $url,
			'label'     => $text( $d['label'] ?? '', 200 ),
			'viewport'  => ( $d['viewport'] ?? '' ) === 'mobile' ? 'mobile' : 'desktop',
			'scannedAt' => time(),
			'error'     => ! empty( $d['error'] ) ? $text( $d['error'], 300 ) : '',
			'enhancer'  => ! empty( $d['enhancer'] ),
			'fixed'     => max( 0, (int) ( $d['fixed'] ?? 0 ) ),
			'before'    => $violations( $d['before'] ?? array() ),
			'after'     => isset( $d['after'] ) && is_array( $d['after'] ) ? $violations( $d['after'] ) : null,
			'incomplete' => $violations( $d['incomplete'] ?? array() ),
			'mode'      => ( $d['mode'] ?? '' ) === 'audit' ? 'audit' : 'fix',
			'manual'    => $manual,
			'fixes'     => $issues( $d['fixes'] ?? array() ),
			'source'    => 'scan',
			'axe'       => false,
		);
	}
}
