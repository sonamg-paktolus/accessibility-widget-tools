<?php
/**
 * Admin settings: Settings > Accessibility Widget.
 *
 * @package PaktolusAccessibility
 */

defined( 'ABSPATH' ) || exit;

/**
 * Registers and renders the plugin settings.
 */
class PK_A11y_Settings {

	const OPTION = 'pk_a11y_settings';
	const PAGE   = 'paktolus-accessibility';

	/**
	 * Hook into WordPress.
	 */
	public static function init() {
		add_action( 'admin_init', array( __CLASS__, 'register' ) );
		add_action( 'admin_menu', array( __CLASS__, 'menu' ), 11 ); // After the top-level Accessibility menu (scanner, priority 9).
		add_action( 'admin_enqueue_scripts', array( __CLASS__, 'admin_assets' ) );
		add_filter( 'plugin_action_links_' . plugin_basename( PK_A11Y_FILE ), array( __CLASS__, 'action_links' ) );
	}

	/**
	 * Feature switches (key => label).
	 *
	 * @return array<string,string>
	 */
	public static function features() {
		return array(
			'profiles'           => __( 'Accessibility profiles (one-click presets)', 'paktolus-accessibility' ),
			'font_size'          => __( 'Font size', 'paktolus-accessibility' ),
			'line_height'        => __( 'Line height', 'paktolus-accessibility' ),
			'letter_spacing'     => __( 'Letter spacing', 'paktolus-accessibility' ),
			'word_spacing'       => __( 'Word spacing', 'paktolus-accessibility' ),
			'readable_font'      => __( 'Readable font', 'paktolus-accessibility' ),
			'align_left'         => __( 'Align text left', 'paktolus-accessibility' ),
			'highlight_links'    => __( 'Highlight links', 'paktolus-accessibility' ),
			'highlight_headings' => __( 'Highlight headings', 'paktolus-accessibility' ),
			'contrast'           => __( 'Color & contrast modes (dark, light, high, invert, monochrome, saturation)', 'paktolus-accessibility' ),
			'big_cursor'         => __( 'Big cursor', 'paktolus-accessibility' ),
			'reading_guide'      => __( 'Reading guide', 'paktolus-accessibility' ),
			'reading_mask'       => __( 'Reading mask', 'paktolus-accessibility' ),
			'stop_animations'    => __( 'Stop animations', 'paktolus-accessibility' ),
			'hide_images'        => __( 'Hide images', 'paktolus-accessibility' ),
			'highlight_focus'    => __( 'Highlight focus', 'paktolus-accessibility' ),
			'text_to_speech'     => __( 'Text to speech (read page, screen reader: click or Tab to hear content, reading speed)', 'paktolus-accessibility' ),
			'dyslexia_font'      => __( 'Dyslexia friendly font (OpenDyslexic)', 'paktolus-accessibility' ),
			'tooltips'           => __( 'Tooltips (show image and icon labels on hover/focus)', 'paktolus-accessibility' ),
			'page_structure'     => __( 'Page structure (list of headings, page regions and links)', 'paktolus-accessibility' ),
			'oversized_widget'   => __( 'Oversized widget option', 'paktolus-accessibility' ),
			'move_hide'          => __( 'Let visitors move or hide the widget', 'paktolus-accessibility' ),
			'shortcut'           => __( 'Keyboard shortcut Alt+A to open the widget', 'paktolus-accessibility' ),
		);
	}

	/**
	 * Widget positions (key => label).
	 *
	 * @return array<string,string>
	 */
	public static function positions() {
		return array(
			'bottom-right' => __( 'Bottom right', 'paktolus-accessibility' ),
			'bottom-left'  => __( 'Bottom left', 'paktolus-accessibility' ),
			'middle-right' => __( 'Middle right', 'paktolus-accessibility' ),
			'middle-left'  => __( 'Middle left', 'paktolus-accessibility' ),
		);
	}

	/**
	 * Default settings.
	 *
	 * @return array
	 */
	public static function defaults() {
		return array(
			'enabled'       => true,
			'position'      => 'bottom-right',
			'color'         => '#1a56db',
			'offset'        => 20,
			'statement_url' => '',
			'features'      => array_fill_keys( array_keys( self::features() ), true ),
			'dom'           => self::dom_defaults(),
		);
	}

	/**
	 * Defaults for the DOM enhancement layer.
	 *
	 * @return array
	 */
	public static function dom_defaults() {
		return array(
			'enabled'    => true,
			'mode'       => 'fix',
			'skip_link'  => true,
			'new_window'    => true,
			'auto_labels'   => true,
			'focus_outline' => true,
			'media_alt'     => true,
			'exclude'       => '',
		);
	}

	/**
	 * Current settings merged with defaults.
	 *
	 * @return array
	 */
	public static function get() {
		$defaults = self::defaults();
		$saved    = get_option( self::OPTION, array() );
		$saved    = is_array( $saved ) ? $saved : array();
		$settings = array_merge( $defaults, $saved );

		$saved_features       = isset( $saved['features'] ) && is_array( $saved['features'] ) ? $saved['features'] : array();
		$settings['features'] = array_merge( $defaults['features'], array_intersect_key( $saved_features, $defaults['features'] ) );

		$saved_dom       = isset( $saved['dom'] ) && is_array( $saved['dom'] ) ? $saved['dom'] : array();
		$settings['dom'] = array_merge( $defaults['dom'], array_intersect_key( $saved_dom, $defaults['dom'] ) );

		return $settings;
	}

	/**
	 * Register the option.
	 */
	public static function register() {
		register_setting(
			self::PAGE,
			self::OPTION,
			array(
				'type'              => 'array',
				'sanitize_callback' => array( __CLASS__, 'sanitize' ),
				'default'           => self::defaults(),
			)
		);
	}

	/**
	 * Sanitize submitted settings.
	 *
	 * @param mixed $input Raw input.
	 * @return array
	 */
	public static function sanitize( $input ) {
		$defaults = self::defaults();
		$input    = is_array( $input ) ? $input : array();

		$position = isset( $input['position'] ) ? sanitize_key( $input['position'] ) : '';
		$color    = isset( $input['color'] ) ? sanitize_hex_color( $input['color'] ) : '';
		$offset   = isset( $input['offset'] ) ? absint( $input['offset'] ) : $defaults['offset'];

		$out = array(
			'enabled'       => ! empty( $input['enabled'] ),
			'position'      => array_key_exists( $position, self::positions() ) ? $position : $defaults['position'],
			'color'         => $color ? $color : $defaults['color'],
			'offset'        => min( 200, $offset ),
			'statement_url' => isset( $input['statement_url'] ) ? esc_url_raw( trim( $input['statement_url'] ) ) : '',
			'features'      => array(),
		);

		foreach ( array_keys( self::features() ) as $key ) {
			$out['features'][ $key ] = ! empty( $input['features'][ $key ] );
		}

		$dom     = isset( $input['dom'] ) && is_array( $input['dom'] ) ? $input['dom'] : array();
		$exclude = isset( $dom['exclude'] ) ? sanitize_textarea_field( wp_unslash( $dom['exclude'] ) ) : '';
		// One CSS selector per line; drop anything with characters selectors never need.
		$lines = array_filter(
			array_map( 'trim', preg_split( '/\R/', $exclude ) ),
			function ( $line ) {
				return '' !== $line && strlen( $line ) <= 200 && ! preg_match( '/[<>{};\\\\]/', $line );
			}
		);

		$out['dom'] = array(
			'enabled'    => ! empty( $dom['enabled'] ),
			'mode'       => isset( $dom['mode'] ) && 'audit' === $dom['mode'] ? 'audit' : 'fix',
			'skip_link'  => ! empty( $dom['skip_link'] ),
			'new_window'    => ! empty( $dom['new_window'] ),
			'auto_labels'   => ! empty( $dom['auto_labels'] ),
			'focus_outline' => ! empty( $dom['focus_outline'] ),
			'media_alt'     => ! empty( $dom['media_alt'] ),
			'exclude'    => implode( "\n", $lines ),
		);

		return $out;
	}

	/**
	 * Settings screen URL.
	 *
	 * @return string
	 */
	public static function url() {
		return admin_url( 'admin.php?page=' . self::PAGE );
	}

	/**
	 * Add the settings page.
	 */
	public static function menu() {
		add_submenu_page(
			PK_A11y_Scanner::PAGE,
			__( 'Accessibility Widget and Tools: Settings', 'paktolus-accessibility' ),
			__( 'Settings', 'paktolus-accessibility' ),
			'manage_options',
			self::PAGE,
			array( __CLASS__, 'render' )
		);
	}

	/**
	 * Load the color picker on our page only.
	 *
	 * @param string $hook Current admin page hook.
	 */
	public static function admin_assets( $hook ) {
		if ( '_page_' . self::PAGE !== substr( (string) $hook, -strlen( '_page_' . self::PAGE ) ) ) {
			return;
		}
		wp_enqueue_style( 'wp-color-picker' );
		wp_enqueue_script( 'wp-color-picker' );
		wp_add_inline_script( 'wp-color-picker', 'jQuery(function($){$(".pk-a11y-color").wpColorPicker();});' );
	}

	/**
	 * "Settings" link on the Plugins screen.
	 *
	 * @param array $links Existing links.
	 * @return array
	 */
	public static function action_links( $links ) {
		$url = self::url();
		array_unshift( $links, '<a href="' . esc_url( $url ) . '">' . esc_html__( 'Settings', 'paktolus-accessibility' ) . '</a>' );
		return $links;
	}

	/**
	 * Render the settings page.
	 */
	public static function render() {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}
		$s    = self::get();
		$name = self::OPTION;
		?>
		<div class="wrap">
			<h1><?php esc_html_e( 'Accessibility Widget and Tools', 'paktolus-accessibility' ); ?> <small style="font-size:13px;font-weight:400"><?php esc_html_e( 'by Paktolus', 'paktolus-accessibility' ); ?></small></h1>
			<p><?php esc_html_e( 'Visitors can use this widget to adjust the site to their needs. It does not replace accessible markup and content, which WCAG compliance still requires.', 'paktolus-accessibility' ); ?></p>

			<form method="post" action="options.php">
				<?php settings_fields( self::PAGE ); ?>
				<table class="form-table" role="presentation">
					<tr>
						<th scope="row"><?php esc_html_e( 'Widget', 'paktolus-accessibility' ); ?></th>
						<td>
							<label>
								<input type="checkbox" name="<?php echo esc_attr( $name ); ?>[enabled]" value="1" <?php checked( $s['enabled'] ); ?> />
								<?php esc_html_e( 'Show the accessibility widget on the site', 'paktolus-accessibility' ); ?>
							</label>
						</td>
					</tr>
					<tr>
						<th scope="row"><label for="pk-a11y-position"><?php esc_html_e( 'Position', 'paktolus-accessibility' ); ?></label></th>
						<td>
							<select id="pk-a11y-position" name="<?php echo esc_attr( $name ); ?>[position]">
								<?php foreach ( self::positions() as $key => $label ) : ?>
									<option value="<?php echo esc_attr( $key ); ?>" <?php selected( $s['position'], $key ); ?>><?php echo esc_html( $label ); ?></option>
								<?php endforeach; ?>
							</select>
						</td>
					</tr>
					<tr>
						<th scope="row"><label for="pk-a11y-color"><?php esc_html_e( 'Brand color', 'paktolus-accessibility' ); ?></label></th>
						<td>
							<input type="text" id="pk-a11y-color" class="pk-a11y-color" name="<?php echo esc_attr( $name ); ?>[color]" value="<?php echo esc_attr( $s['color'] ); ?>" data-default-color="<?php echo esc_attr( self::defaults()['color'] ); ?>" />
							<p class="description"><?php esc_html_e( 'Used for the button and active states. Text color (black or white) is chosen automatically for contrast.', 'paktolus-accessibility' ); ?></p>
						</td>
					</tr>
					<tr>
						<th scope="row"><label for="pk-a11y-offset"><?php esc_html_e( 'Distance from edge (px)', 'paktolus-accessibility' ); ?></label></th>
						<td>
							<input type="number" min="0" max="200" class="small-text" id="pk-a11y-offset" name="<?php echo esc_attr( $name ); ?>[offset]" value="<?php echo esc_attr( $s['offset'] ); ?>" />
						</td>
					</tr>
					<tr>
						<th scope="row"><label for="pk-a11y-statement"><?php esc_html_e( 'Accessibility statement URL', 'paktolus-accessibility' ); ?></label></th>
						<td>
							<input type="url" class="regular-text" id="pk-a11y-statement" name="<?php echo esc_attr( $name ); ?>[statement_url]" value="<?php echo esc_attr( $s['statement_url'] ); ?>" placeholder="https://" />
							<p class="description"><?php esc_html_e( 'Optional. Shown as a link at the bottom of the widget.', 'paktolus-accessibility' ); ?></p>
						</td>
					</tr>
					<tr>
						<th scope="row"><?php esc_html_e( 'Features', 'paktolus-accessibility' ); ?></th>
						<td>
							<fieldset>
								<legend class="screen-reader-text"><?php esc_html_e( 'Features', 'paktolus-accessibility' ); ?></legend>
								<?php foreach ( self::features() as $key => $label ) : ?>
									<label style="display:block;margin-bottom:6px">
										<input type="checkbox" name="<?php echo esc_attr( $name ); ?>[features][<?php echo esc_attr( $key ); ?>]" value="1" <?php checked( ! empty( $s['features'][ $key ] ) ); ?> />
										<?php echo esc_html( $label ); ?>
									</label>
								<?php endforeach; ?>
							</fieldset>
						</td>
					</tr>
					<tr>
						<th scope="row"><?php esc_html_e( 'Markup enhancements', 'paktolus-accessibility' ); ?></th>
						<td>
							<fieldset>
								<legend class="screen-reader-text"><?php esc_html_e( 'Markup enhancements', 'paktolus-accessibility' ); ?></legend>
								<label style="display:block;margin-bottom:6px">
									<input type="checkbox" name="<?php echo esc_attr( $name ); ?>[dom][enabled]" value="1" <?php checked( $s['dom']['enabled'] ); ?> />
									<?php esc_html_e( 'Load the DOM enhancement layer (keyboard, ARIA, forms, dialogs, tabs, carousels, dynamic content)', 'paktolus-accessibility' ); ?>
								</label>
								<label style="display:block;margin-bottom:6px">
									<?php esc_html_e( 'Mode', 'paktolus-accessibility' ); ?>
									<select name="<?php echo esc_attr( $name ); ?>[dom][mode]">
										<option value="fix" <?php selected( $s['dom']['mode'], 'fix' ); ?>><?php esc_html_e( 'Fix and report', 'paktolus-accessibility' ); ?></option>
										<option value="audit" <?php selected( $s['dom']['mode'], 'audit' ); ?>><?php esc_html_e( 'Report only (never change the page)', 'paktolus-accessibility' ); ?></option>
									</select>
								</label>
								<label style="display:block;margin-bottom:6px">
									<input type="checkbox" name="<?php echo esc_attr( $name ); ?>[dom][skip_link]" value="1" <?php checked( $s['dom']['skip_link'] ); ?> />
									<?php esc_html_e( 'Add a "Skip to main content" link when the theme has none', 'paktolus-accessibility' ); ?>
								</label>
								<label style="display:block;margin-bottom:6px">
									<input type="checkbox" name="<?php echo esc_attr( $name ); ?>[dom][new_window]" value="1" <?php checked( $s['dom']['new_window'] ); ?> />
									<?php esc_html_e( 'Tell screen reader users when a link opens a new tab', 'paktolus-accessibility' ); ?>
								</label>
								<label style="display:block;margin-bottom:6px">
									<input type="checkbox" name="<?php echo esc_attr( $name ); ?>[dom][auto_labels]" value="1" <?php checked( ! empty( $s['dom']['auto_labels'] ) ); ?> />
									<?php esc_html_e( 'Automatically add missing labels: aria-labels for icon buttons and links, alt text for logo and linked images, form field labels, frame titles and navigation names. Generated values are listed in the report for review.', 'paktolus-accessibility' ); ?>
								</label>
								<label style="display:block;margin-bottom:6px">
									<input type="checkbox" name="<?php echo esc_attr( $name ); ?>[dom][media_alt]" value="1" <?php checked( ! empty( $s['dom']['media_alt'] ) ); ?> />
									<?php esc_html_e( 'Fill empty image alt text from the Media Library (server side, also visible to search engines)', 'paktolus-accessibility' ); ?>
								</label>
								<label style="display:block;margin-bottom:6px">
									<input type="checkbox" name="<?php echo esc_attr( $name ); ?>[dom][focus_outline]" value="1" <?php checked( ! empty( $s['dom']['focus_outline'] ) ); ?> />
									<?php esc_html_e( 'Always show a visible outline for keyboard focus (uses the brand color; mouse clicks are not affected)', 'paktolus-accessibility' ); ?>
								</label>
								<label for="pk-a11y-dom-exclude" style="display:block;margin-top:10px"><?php esc_html_e( 'Never touch these elements (one CSS selector per line)', 'paktolus-accessibility' ); ?></label>
								<textarea id="pk-a11y-dom-exclude" class="large-text code" rows="3" name="<?php echo esc_attr( $name ); ?>[dom][exclude]" placeholder=".my-slider&#10;#checkout-form"><?php echo esc_textarea( $s['dom']['exclude'] ); ?></textarea>
								<p class="description"><?php esc_html_e( 'You can also add data-a11y-skip to any element in a template. Findings are collected automatically while logged-in editors browse the site, and can be scanned on demand under Accessibility → Report.', 'paktolus-accessibility' ); ?></p>
							</fieldset>
						</td>
					</tr>
				</table>
				<?php submit_button(); ?>
			</form>
		</div>
		<?php
	}
}
