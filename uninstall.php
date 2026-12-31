<?php
/**
 * Remove plugin data on uninstall.
 *
 * @package PaktolusAccessibility
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

delete_option( 'pk_a11y_settings' );
delete_option( 'pk_a11y_scan_results' );
