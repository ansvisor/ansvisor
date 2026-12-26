<?php
/**
 * Plugin Name:       Ansvisor AI Bots
 * Plugin URI:        https://github.com/ansvisor/ansvisor/tree/main/integrations/wordpress
 * Description:       Sends the AI bot requests your site answers to Ansvisor's AI Traffic report, and checks drafts for AI readiness in the block editor.
 * Version:           0.3.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * License:           MIT
 * Text Domain:       ansvisor-ai-bots
 * Domain Path:       /languages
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
const ANSVISOR_APP_URL            = 'https://app.ansvisor.com';

/**
 * Loads the plugin's translations from languages/ (#3779).
 */
function ansvisor_ai_bots_load_textdomain() {
	load_plugin_textdomain( 'ansvisor-ai-bots', false, dirname( plugin_basename( __FILE__ ) ) . '/languages' );
}
add_action( 'init', 'ansvisor_ai_bots_load_textdomain' );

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
			'api_key'   => '',
			'app_url'   => ANSVISOR_APP_URL,
			'brand_id'  => '',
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
 * Cleans the submitted settings. An empty secret or API key keeps the saved one.
 */
function ansvisor_ai_bots_sanitize( $input ) {
	$saved    = ansvisor_ai_bots_settings();
	$input    = is_array( $input ) ? $input : array();
	$endpoint = isset( $input['endpoint'] ) ? esc_url_raw( trim( $input['endpoint'] ), array( 'https', 'http' ) ) : '';
	$secret   = isset( $input['secret'] ) ? sanitize_text_field( $input['secret'] ) : '';
	$secret   = trim( preg_replace( '/^Bearer\s+/i', '', $secret ) );
	$header   = isset( $input['ip_header'] ) ? (string) $input['ip_header'] : '';
	$api_key  = isset( $input['api_key'] ) ? trim( preg_replace( '/^Bearer\s+/i', '', sanitize_text_field( $input['api_key'] ) ) ) : '';
	$app_url  = isset( $input['app_url'] ) ? untrailingslashit( esc_url_raw( trim( $input['app_url'] ), array( 'https', 'http' ) ) ) : '';
	$brand_id = isset( $input['brand_id'] ) ? sanitize_text_field( $input['brand_id'] ) : $saved['brand_id'];
	$forget   = ! empty( $input['forget_api_key'] );
	return array(
		'endpoint'  => $endpoint,
		'secret'    => '' === $secret ? $saved['secret'] : $secret,
		'ip_header' => in_array( $header, ANSVISOR_AI_BOTS_IP_HEADERS, true ) ? $header : '',
		'api_key'   => $forget ? '' : ( '' === $api_key ? $saved['api_key'] : $api_key ),
		'app_url'   => '' === $app_url ? ANSVISOR_APP_URL : $app_url,
		'brand_id'  => $forget || ! preg_match( '/^[0-9a-f-]{36}$/i', $brand_id ) ? '' : strtolower( $brand_id ),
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
			<h2><?php esc_html_e( 'AI readiness panel', 'ansvisor-ai-bots' ); ?></h2>
			<p><?php esc_html_e( 'The Ansvisor AI readiness panel in the block editor checks each draft in the browser, with no key. Add an Ansvisor API key to also show your brand\'s visibility in AI answers there. Create one in Ansvisor under Settings › MCP & API Keys.', 'ansvisor-ai-bots' ); ?></p>
			<table class="form-table" role="presentation">
				<tr>
					<th scope="row"><label for="ansvisor-api-key"><?php esc_html_e( 'API key', 'ansvisor-ai-bots' ); ?></label></th>
					<td>
						<input type="password" class="regular-text" id="ansvisor-api-key" name="<?php echo esc_attr( $name ); ?>[api_key]" value="" autocomplete="off" placeholder="<?php echo esc_attr( '' === $settings['api_key'] ? 'ans_…' : __( 'Saved. Leave empty to keep it.', 'ansvisor-ai-bots' ) ); ?>" />
						<?php if ( '' !== $settings['api_key'] ) : ?>
							<p><label><input type="checkbox" name="<?php echo esc_attr( $name ); ?>[forget_api_key]" value="1" /> <?php esc_html_e( 'Remove the saved key', 'ansvisor-ai-bots' ); ?></label></p>
						<?php endif; ?>
					</td>
				</tr>
				<tr>
					<th scope="row"><label for="ansvisor-app-url"><?php esc_html_e( 'Ansvisor address', 'ansvisor-ai-bots' ); ?></label></th>
					<td>
						<input type="url" class="regular-text" id="ansvisor-app-url" name="<?php echo esc_attr( $name ); ?>[app_url]" value="<?php echo esc_attr( $settings['app_url'] ); ?>" />
						<p class="description"><?php esc_html_e( 'Change it only for a self-hosted Ansvisor: its web app address.', 'ansvisor-ai-bots' ); ?></p>
					</td>
				</tr>
				<?php if ( '' !== $settings['api_key'] ) : ?>
					<?php $brands = ansvisor_readiness_brands( $settings ); ?>
					<tr>
						<th scope="row"><label for="ansvisor-brand"><?php esc_html_e( 'Brand', 'ansvisor-ai-bots' ); ?></label></th>
						<td>
							<?php if ( is_wp_error( $brands ) ) : ?>
								<p class="description"><?php echo esc_html( $brands->get_error_message() ); ?></p>
								<input type="hidden" name="<?php echo esc_attr( $name ); ?>[brand_id]" value="<?php echo esc_attr( $settings['brand_id'] ); ?>" />
							<?php else : ?>
								<select id="ansvisor-brand" name="<?php echo esc_attr( $name ); ?>[brand_id]">
									<option value=""><?php esc_html_e( 'Choose a brand', 'ansvisor-ai-bots' ); ?></option>
									<?php foreach ( $brands as $brand ) : ?>
										<option value="<?php echo esc_attr( $brand['id'] ); ?>" <?php selected( $settings['brand_id'], $brand['id'] ); ?>><?php echo esc_html( $brand['name'] ); ?></option>
									<?php endforeach; ?>
								</select>
							<?php endif; ?>
						</td>
					</tr>
				<?php endif; ?>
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
	delete_transient( 'ansvisor_readiness_visibility' );
}
register_uninstall_hook( __FILE__, 'ansvisor_ai_bots_uninstall' );

/*
 * AI readiness panel (#3475): a block editor sidebar that checks the draft in
 * the browser (assets/readiness-checks.js, assets/readiness-panel.js). Nothing
 * leaves the site for the checks. With an API key saved, the panel also shows
 * the brand's visibility, read here from Ansvisor's Metrics API: the key stays
 * on the server and the draft is never sent.
 */

/**
 * A GET to Ansvisor's Metrics API with the saved key: the decoded JSON, or a WP_Error.
 */
function ansvisor_readiness_api_get( $settings, $path, $query = array() ) {
	if ( '' === $settings['api_key'] ) {
		return new WP_Error( 'ansvisor_no_key', __( 'No API key is saved.', 'ansvisor-ai-bots' ) );
	}
	$url      = add_query_arg( array_map( 'rawurlencode', $query ), $settings['app_url'] . $path );
	$response = wp_remote_get(
		$url,
		array(
			'timeout' => 8,
			'headers' => array(
				'Authorization' => 'Bearer ' . $settings['api_key'],
				'Accept'        => 'application/json',
			),
		)
	);
	if ( is_wp_error( $response ) ) {
		return new WP_Error( 'ansvisor_unreachable', __( "Couldn't reach Ansvisor. Check its address.", 'ansvisor-ai-bots' ) );
	}
	$code = wp_remote_retrieve_response_code( $response );
	if ( 401 === $code ) {
		return new WP_Error( 'ansvisor_bad_key', __( 'Ansvisor refused the API key. Check it, or create a new one.', 'ansvisor-ai-bots' ) );
	}
	$data = json_decode( wp_remote_retrieve_body( $response ), true );
	if ( 200 !== $code || ! is_array( $data ) ) {
		return new WP_Error( 'ansvisor_error', __( "Couldn't read the answer from Ansvisor. Try again later.", 'ansvisor-ai-bots' ) );
	}
	return $data;
}

/**
 * The brands the key's user may use, for the settings page: [ [ 'id', 'name' ] ], or a WP_Error.
 */
function ansvisor_readiness_brands( $settings ) {
	$data = ansvisor_readiness_api_get( $settings, '/api/v1/brands' );
	if ( is_wp_error( $data ) ) {
		return $data;
	}
	$brands = array();
	foreach ( isset( $data['brands'] ) && is_array( $data['brands'] ) ? $data['brands'] : array() as $brand ) {
		if ( isset( $brand['id'], $brand['name'] ) ) {
			$brands[] = array(
				'id'   => (string) $brand['id'],
				'name' => (string) $brand['name'],
			);
		}
	}
	return $brands;
}

/**
 * The brand's visibility over the last 30 days and its change from the 30 before,
 * kept for an hour: { brand, score, change }.
 */
function ansvisor_readiness_visibility() {
	$settings = ansvisor_ai_bots_settings();
	if ( '' === $settings['api_key'] || '' === $settings['brand_id'] ) {
		return new WP_Error( 'ansvisor_not_connected', __( 'Add an API key and choose a brand in Settings › Ansvisor AI bots.', 'ansvisor-ai-bots' ), array( 'status' => 404 ) );
	}
	$cache_key = md5( $settings['app_url'] . '|' . $settings['brand_id'] . '|' . $settings['api_key'] );
	$cached    = get_transient( 'ansvisor_readiness_visibility' );
	if ( is_array( $cached ) && isset( $cached['key'], $cached['value'] ) && $cached['key'] === $cache_key ) {
		return rest_ensure_response( $cached['value'] );
	}

	$day     = DAY_IN_SECONDS;
	$now     = time();
	$windows = array(
		'current'  => array( gmdate( 'Y-m-d', $now - 29 * $day ), gmdate( 'Y-m-d', $now ) ),
		'previous' => array( gmdate( 'Y-m-d', $now - 59 * $day ), gmdate( 'Y-m-d', $now - 30 * $day ) ),
	);
	$scores  = array();
	$brand   = '';
	foreach ( $windows as $window => $dates ) {
		$data = ansvisor_readiness_api_get(
			$settings,
			'/api/v1/visibility-summary',
			array(
				'brand_id'  => $settings['brand_id'],
				'date_from' => $dates[0],
				'date_to'   => $dates[1],
			)
		);
		if ( is_wp_error( $data ) ) {
			$data->add_data( array( 'status' => 502 ) );
			return $data;
		}
		$value              = isset( $data['totals']['aiVisibilityScore'] ) && is_numeric( $data['totals']['aiVisibilityScore'] ) ? (int) round( $data['totals']['aiVisibilityScore'] ) : null;
		$scores[ $window ] = $value;
		if ( '' === $brand && isset( $data['brand']['name'] ) ) {
			$brand = (string) $data['brand']['name'];
		}
	}

	$value = array(
		'brand'  => $brand,
		'score'  => $scores['current'],
		'change' => null !== $scores['current'] && null !== $scores['previous'] ? $scores['current'] - $scores['previous'] : null,
	);
	set_transient(
		'ansvisor_readiness_visibility',
		array(
			'key'   => $cache_key,
			'value' => $value,
		),
		HOUR_IN_SECONDS
	);
	return rest_ensure_response( $value );
}

function ansvisor_readiness_rest_init() {
	register_rest_route(
		'ansvisor/v1',
		'/visibility',
		array(
			'methods'             => 'GET',
			'callback'            => 'ansvisor_readiness_visibility',
			'permission_callback' => function () {
				return current_user_can( 'edit_posts' );
			},
		)
	);
}
add_action( 'rest_api_init', 'ansvisor_readiness_rest_init' );

/**
 * Loads the panel in the post editor, for people who can edit posts.
 */
function ansvisor_readiness_enqueue() {
	$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
	if ( ! $screen || 'post' !== $screen->base || ! current_user_can( 'edit_posts' ) ) {
		return;
	}
	$version  = '0.3.0';
	$settings = ansvisor_ai_bots_settings();
	$host     = wp_parse_url( home_url(), PHP_URL_HOST );
	$port     = wp_parse_url( home_url(), PHP_URL_PORT );

	wp_enqueue_script( 'ansvisor-readiness-checks', plugins_url( 'assets/readiness-checks.js', __FILE__ ), array(), $version, true );
	wp_enqueue_script(
		'ansvisor-readiness-panel',
		plugins_url( 'assets/readiness-panel.js', __FILE__ ),
		array( 'ansvisor-readiness-checks', 'wp-plugins', 'wp-edit-post', 'wp-editor', 'wp-element', 'wp-components', 'wp-data', 'wp-i18n', 'wp-api-fetch', 'wp-blocks', 'wp-block-editor' ),
		$version,
		true
	);
	wp_add_inline_script(
		'ansvisor-readiness-panel',
		'window.ansvisorReadinessConfig = ' . wp_json_encode(
			array(
				'language'    => strtolower( substr( get_locale(), 0, 2 ) ),
				'siteHost'    => $host ? $host . ( $port ? ':' . $port : '' ) : '',
				'connected'   => '' !== $settings['api_key'] && '' !== $settings['brand_id'],
				'appUrl'      => esc_url_raw( $settings['app_url'] ),
				'settingsUrl' => current_user_can( 'manage_options' ) ? admin_url( 'options-general.php?page=ansvisor-ai-bots' ) : '',
			)
		) . ';',
		'before'
	);
	wp_set_script_translations( 'ansvisor-readiness-panel', 'ansvisor-ai-bots', plugin_dir_path( __FILE__ ) . 'languages' );
	wp_enqueue_style( 'ansvisor-readiness-panel', plugins_url( 'assets/readiness-panel.css', __FILE__ ), array(), $version );
}
add_action( 'enqueue_block_editor_assets', 'ansvisor_readiness_enqueue' );
