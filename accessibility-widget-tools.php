<?php
/**
 * Plugin Name:       Accessibility Widget and Tools
 * Plugin URI:        https://www.paktolus.com/
 * Description:       Accessibility widget and tools by Paktolus: visitor preferences widget (text size, spacing, contrast, reading aids, text to speech), automatic markup fixes (labels, alt text, ARIA, keyboard and focus support) and a site-wide accessibility report.
 * Version:           1.1.1
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            Paktolus
 * Author URI:        https://www.paktolus.com/
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       paktolus-accessibility
 * Domain Path:       /languages
 *
 * @package PaktolusAccessibility
 */

defined( 'ABSPATH' ) || exit;

define( 'PK_A11Y_VERSION', '1.1.1' );
define( 'PK_A11Y_FILE', __FILE__ );
define( 'PK_A11Y_PATH', plugin_dir_path( __FILE__ ) );
define( 'PK_A11Y_URL', plugin_dir_url( __FILE__ ) );

require_once PK_A11Y_PATH . 'includes/class-pk-a11y-settings.php';
require_once PK_A11Y_PATH . 'includes/class-pk-a11y-frontend.php';
require_once PK_A11Y_PATH . 'includes/class-pk-a11y-scanner.php';

add_action(
	'plugins_loaded',
	static function () {
		load_plugin_textdomain( 'paktolus-accessibility', false, dirname( plugin_basename( __FILE__ ) ) . '/languages' );
		PK_A11y_Settings::init();
		PK_A11y_Frontend::init();
		PK_A11y_Scanner::init();
	}
);

register_activation_hook(
	__FILE__,
	static function () {
		if ( false === get_option( PK_A11y_Settings::OPTION ) ) {
			add_option( PK_A11y_Settings::OPTION, PK_A11y_Settings::defaults() );
		}
	}
);
