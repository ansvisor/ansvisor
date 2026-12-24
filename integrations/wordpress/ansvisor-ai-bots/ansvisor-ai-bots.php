<?php
/**
 * Plugin Name:       Ansvisor AI Bots
 * Plugin URI:        https://github.com/ansvisor/ansvisor/tree/main/integrations/wordpress
 * Description:       Sends the AI bot requests your site answers to Ansvisor's AI Traffic report.
 * Version:           0.1.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * License:           MIT
 * Text Domain:       ansvisor-ai-bots
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

const ANSVISOR_AI_BOTS_OPTION    = 'ansvisor_ai_bots';
const ANSVISOR_AI_BOTS_QUEUE     = 'ansvisor_ai_bots_queue';
const ANSVISOR_AI_BOTS_MAX_LINES = 500;
const ANSVISOR_AI_BOTS_BATCH     = 50;
const ANSVISOR_AI_BOTS_MAX_WAIT  = 60;
const ANSVISOR_AI_BOTS_IP_HEADERS = array( '', 'X-Forwarded-For', 'CF-Connecting-IP', 'True-Client-IP', 'X-Real-IP' );

/**
 * The saved settings, with every key present.
 */
function ansvisor_ai_bots_settings() {
	$saved = get_option( ANSVISOR_AI_BOTS_OPTION, array() );
	return wp_parse_args(
		is_array( $saved ) ? $saved : array(),
		array(
			'endpoint'  => '',
			'secret'    => '',
			'ip_header' => '',
		)
	);
}

/**
 * The user agent tokens of the AI bots to send. Mirrors server/src/lib/ai-bots.json;
 * the server verifies the user agent and the IP range anyway.
 */
function ansvisor_ai_bots_user_agents() {
	return apply_filters(
		'ansvisor_ai_bots_user_agents',
		array( 'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User', 'DuckAssistBot', 'MistralAI-Index', 'MistralAI-User' )
	);
}

/**
 * Whether a user agent names one of the AI bots.
 */
function ansvisor_ai_bots_is_bot( $user_agent ) {
	foreach ( ansvisor_ai_bots_user_agents() as $token ) {
		if ( '' !== $token && false !== stripos( $user_agent, $token ) ) {
			return true;
		}
	}
	return false;
}

/**
 * The client's IP: the first valid address in the chosen header, else REMOTE_ADDR.
 */
function ansvisor_ai_bots_client_ip( $ip_header ) {
	if ( '' !== $ip_header ) {
		$key = 'HTTP_' . strtoupper( str_replace( '-', '_', $ip_header ) );
		if ( ! empty( $_SERVER[ $key ] ) ) {
			foreach ( explode( ',', sanitize_text_field( wp_unslash( $_SERVER[ $key ] ) ) ) as $candidate ) {
				$candidate = trim( $candidate );
				if ( filter_var( $candidate, FILTER_VALIDATE_IP ) ) {
					return $candidate;
				}
			}
		}
	}
	return isset( $_SERVER['REMOTE_ADDR'] ) ? sanitize_text_field( wp_unslash( $_SERVER['REMOTE_ADDR'] ) ) : '';
}

/**
 * After the response: queue an AI bot request, and send the queue when it is due.
 */
function ansvisor_ai_bots_shutdown() {
	$settings = ansvisor_ai_bots_settings();
	if ( '' === $settings['endpoint'] || '' === $settings['secret'] ) {
		return;
	}
	if ( is_admin() || wp_doing_cron() || ( defined( 'WP_CLI' ) && WP_CLI ) || 'cli' === PHP_SAPI ) {
		return;
	}
	// phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- sent as is, the server reads it.
	$user_agent = isset( $_SERVER['HTTP_USER_AGENT'] ) ? wp_unslash( $_SERVER['HTTP_USER_AGENT'] ) : '';
	if ( '' === $user_agent || ! ansvisor_ai_bots_is_bot( $user_agent ) ) {
		return;
	}

	$host   = isset( $_SERVER['HTTP_HOST'] ) ? sanitize_text_field( wp_unslash( $_SERVER['HTTP_HOST'] ) ) : '';
	$path   = isset( $_SERVER['REQUEST_URI'] ) ? esc_url_raw( wp_unslash( $_SERVER['REQUEST_URI'] ) ) : '/';
	$status = http_response_code();
	$line   = array(
		'user_agent' => $user_agent,
		'ip'         => ansvisor_ai_bots_client_ip( $settings['ip_header'] ),
		'url'        => ( is_ssl() ? 'https' : 'http' ) . '://' . $host . $path,
		'status'     => $status ? $status : 200,
		'time'       => gmdate( 'c' ),
	);

	$queue = get_option( ANSVISOR_AI_BOTS_QUEUE, array() );
	if ( ! is_array( $queue ) || empty( $queue['lines'] ) ) {
		$queue = array(
			'since' => time(),
			'lines' => array(),
		);
	}
	if ( count( $queue['lines'] ) < ANSVISOR_AI_BOTS_MAX_LINES ) {
		$queue['lines'][] = $line;
	}

	$due = count( $queue['lines'] ) >= ANSVISOR_AI_BOTS_BATCH || time() - (int) $queue['since'] >= ANSVISOR_AI_BOTS_MAX_WAIT;
	if ( ! $due ) {
		update_option( ANSVISOR_AI_BOTS_QUEUE, $queue, false );
		return;
	}

	// The queue is cleared before sending: a failed send is dropped, never retried.
	delete_option( ANSVISOR_AI_BOTS_QUEUE );
	if ( function_exists( 'fastcgi_finish_request' ) ) {
		fastcgi_finish_request();
	}
	wp_remote_post(
		$settings['endpoint'],
		array(
			'blocking'    => false,
			'timeout'     => 2,
			'headers'     => array(
				'Authorization' => 'Bearer ' . $settings['secret'],
				'Content-Type'  => 'application/json',
			),
			'body'        => wp_json_encode( $queue['lines'] ),
			'data_format' => 'body',
		)
	);
}
add_action( 'shutdown', 'ansvisor_ai_bots_shutdown', PHP_INT_MAX );

/**
 * Cleans the submitted settings. An empty secret keeps the saved one.
 */
function ansvisor_ai_bots_sanitize( $input ) {
	$saved    = ansvisor_ai_bots_settings();
	$input    = is_array( $input ) ? $input : array();
	$endpoint = isset( $input['endpoint'] ) ? esc_url_raw( trim( $input['endpoint'] ), array( 'https', 'http' ) ) : '';
	$secret   = isset( $input['secret'] ) ? sanitize_text_field( $input['secret'] ) : '';
	$secret   = trim( preg_replace( '/^Bearer\s+/i', '', $secret ) );
	$header   = isset( $input['ip_header'] ) ? (string) $input['ip_header'] : '';
	return array(
		'endpoint'  => $endpoint,
		'secret'    => '' === $secret ? $saved['secret'] : $secret,
		'ip_header' => in_array( $header, ANSVISOR_AI_BOTS_IP_HEADERS, true ) ? $header : '',
	);
}

/**
 * Registers the setting and its page under Settings.
 */
function ansvisor_ai_bots_admin_init() {
	register_setting( 'ansvisor_ai_bots', ANSVISOR_AI_BOTS_OPTION, array( 'sanitize_callback' => 'ansvisor_ai_bots_sanitize' ) );
}
add_action( 'admin_init', 'ansvisor_ai_bots_admin_init' );

function ansvisor_ai_bots_admin_menu() {
	add_options_page(
		__( 'Ansvisor AI bots', 'ansvisor-ai-bots' ),
		__( 'Ansvisor AI bots', 'ansvisor-ai-bots' ),
		'manage_options',
		'ansvisor-ai-bots',
		'ansvisor_ai_bots_settings_page'
	);
}
add_action( 'admin_menu', 'ansvisor_ai_bots_admin_menu' );

/**
 * The settings page: endpoint, secret and the header that holds the client IP.
 */
function ansvisor_ai_bots_settings_page() {
	$settings = ansvisor_ai_bots_settings();
	$name     = ANSVISOR_AI_BOTS_OPTION;
	?>
	<div class="wrap">
		<h1><?php esc_html_e( 'Ansvisor AI bots', 'ansvisor-ai-bots' ); ?></h1>
		<p><?php esc_html_e( 'In Ansvisor, open AI Traffic Analytics, choose Connect on the AI bots card, pick Any server (webhook) and create the connection. Paste its endpoint and secret here.', 'ansvisor-ai-bots' ); ?></p>
		<form method="post" action="options.php">
			<?php settings_fields( 'ansvisor_ai_bots' ); ?>
			<table class="form-table" role="presentation">
				<tr>
					<th scope="row"><label for="ansvisor-endpoint"><?php esc_html_e( 'Endpoint URL', 'ansvisor-ai-bots' ); ?></label></th>
					<td><input type="url" class="regular-text" id="ansvisor-endpoint" name="<?php echo esc_attr( $name ); ?>[endpoint]" value="<?php echo esc_attr( $settings['endpoint'] ); ?>" /></td>
				</tr>
				<tr>
					<th scope="row"><label for="ansvisor-secret"><?php esc_html_e( 'Secret', 'ansvisor-ai-bots' ); ?></label></th>
					<td>
						<input type="password" class="regular-text" id="ansvisor-secret" name="<?php echo esc_attr( $name ); ?>[secret]" value="" autocomplete="off" placeholder="<?php echo esc_attr( '' === $settings['secret'] ? 'abot_…' : __( 'Saved. Leave empty to keep it.', 'ansvisor-ai-bots' ) ); ?>" />
					</td>
				</tr>
				<tr>
					<th scope="row"><label for="ansvisor-ip-header"><?php esc_html_e( 'Client IP header', 'ansvisor-ai-bots' ); ?></label></th>
					<td>
						<select id="ansvisor-ip-header" name="<?php echo esc_attr( $name ); ?>[ip_header]">
							<?php foreach ( ANSVISOR_AI_BOTS_IP_HEADERS as $header ) : ?>
								<option value="<?php echo esc_attr( $header ); ?>" <?php selected( $settings['ip_header'], $header ); ?>><?php echo esc_html( '' === $header ? __( 'None (REMOTE_ADDR)', 'ansvisor-ai-bots' ) : $header ); ?></option>
							<?php endforeach; ?>
						</select>
						<p class="description"><?php esc_html_e( 'Behind a proxy or CDN, pick the header it puts the visitor\'s IP in, so Ansvisor can verify the bot.', 'ansvisor-ai-bots' ); ?></p>
					</td>
				</tr>
			</table>
			<?php submit_button(); ?>
		</form>
	</div>
	<?php
}

/**
 * Removes the settings and the queue when the plugin is deleted.
 */
function ansvisor_ai_bots_uninstall() {
	delete_option( ANSVISOR_AI_BOTS_OPTION );
	delete_option( ANSVISOR_AI_BOTS_QUEUE );
}
register_uninstall_hook( __FILE__, 'ansvisor_ai_bots_uninstall' );
