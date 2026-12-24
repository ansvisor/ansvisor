<?php
/**
 * Tests for ansvisor_export.php against a fake transport. No network, no PHPUnit.
 *
 * Run: php integrations/api-examples/php/ansvisor_export_test.php
 */

declare(strict_types=1);

require __DIR__ . '/ansvisor_export.php';

const TEST_KEY = 'ans_test_key';
const TEST_BRAND = '11111111-2222-3333-4444-555555555555';

$failures = 0;

function check(bool $ok, string $label): void
{
    global $failures;
    if ($ok) {
        echo "ok - $label\n";
        return;
    }
    $failures++;
    echo "FAIL - $label\n";
}

/** A transport that answers by path. $routes maps a path to [status, body]. */
function fake_transport(array $routes): callable
{
    return static function (string $url, string $apiKey) use ($routes): array {
        if ($apiKey !== TEST_KEY) {
            return [401, '{"error":"invalid api key"}'];
        }
        $path = (string) parse_url($url, PHP_URL_PATH);
        $name = basename($path);
        return $routes[$name] ?? [404, '{"error":"no route"}'];
    };
}

$brandsBody = json_encode(['brands' => [['id' => TEST_BRAND, 'name' => 'Acme', 'slug' => 'acme']]]);
$trendBody = json_encode(['buckets' => [[
    'date' => '2026-12-01', 'ai_visibility_score' => 21.4, 'result_count' => 4,
    'total_mentions' => 3, 'total_citations' => 1, 'avg_competitor_score' => 39,
]]]);
$promptBody = json_encode(['prompts' => [[
    'prompt_id' => 'p1', 'prompt_text' => 'best running shoes, flat feet', 'topic_name' => 'Running',
    'result_count' => 4, 'ai_visibility_score' => 33.3, 'coverage_pct' => 75, 'avg_visibility' => 50,
    'total_mentions' => 3, 'total_citations' => 1, 'avg_competitor_score' => 20,
]]]);

$routes = [
    'brands' => [200, $brandsBody],
    'visibility-trend' => [200, $trendBody],
    'prompt-performance' => [200, $promptBody],
];
$transport = fake_transport($routes);

// Argument parsing.
$opts = parse_args(['--brand-id', TEST_BRAND, '--from', '2026-12-01', '--to', '2026-12-07']);
check($opts['brand_id'] === TEST_BRAND && $opts['from']->format('Y-m-d') === '2026-12-01', 'parses --brand-id and --from');
check($opts['to']->format('Y-m-d') === '2026-12-07', 'parses --to');

$defaults = parse_args([]);
check($defaults['to']->format('Y-m-d') === (new DateTimeImmutable('today', new DateTimeZone('UTC')))->modify('-1 day')->format('Y-m-d'), 'defaults --to to yesterday');
check($defaults['from']->diff($defaults['to'])->days === 29, 'defaults --from to 29 days before --to');

$rejected = static function (array $args): bool {
    try {
        parse_args($args);
        return false;
    } catch (ExportError $e) {
        return true;
    }
};
check($rejected(['--from', '2026-12-05', '--to', '2026-12-01']), 'rejects --from after --to');
check($rejected(['--to', '01/12/2026']), 'rejects a date that is not YYYY-MM-DD');
check($rejected(['--bogus', 'x']), 'rejects an unknown option');

// Errors.
$messageOf = static function (callable $fn): string {
    try {
        $fn();
        return '';
    } catch (ExportError $e) {
        return $e->getMessage();
    }
};
check(str_contains($messageOf(fn () => api_get('https://x', 'ans_wrong', 'brands', [], $transport)), '401 Unauthorized'), 'maps 401 to a clear message');
check(str_contains($messageOf(fn () => api_get('https://x', TEST_KEY, 'nope', [], fake_transport(['nope' => [500, '{}']]))), '500 server error'), 'maps 5xx to a clear message');
check(str_contains($messageOf(fn () => api_get('https://x', TEST_KEY, 'nope', [], fake_transport(['nope' => [400, '{"error":"bad range"}']]))), '400 Bad Request from nope (bad range)'), 'shows the API error detail for 4xx');
check(str_contains($messageOf(fn () => api_get('https://x', TEST_KEY, 'nope', [], fake_transport(['nope' => [200, 'not json']]))), 'did not return JSON'), 'rejects a non-JSON answer');

// Export writes both files.
$dir = sys_get_temp_dir() . '/ansvisor-php-test-' . bin2hex(random_bytes(4));
$opts['out_dir'] = $dir;
$result = export('https://x', TEST_KEY, $opts, $transport);
check($result[1] === 1 && $result[3] === 1, 'export reports one row per file');
$trendCsv = file_get_contents($dir . '/visibility-trend.csv');
check(
    $trendCsv === "date,ai_visibility_score,result_count,total_mentions,total_citations,avg_competitor_score\n2026-12-01,21.4,4,3,1,39\n",
    'visibility-trend.csv has the expected header and row'
);
$promptCsv = file_get_contents($dir . '/prompt-performance.csv');
check(str_contains($promptCsv, '"best running shoes, flat feet"'), 'prompt-performance.csv quotes commas in prompt text');
array_map('unlink', glob($dir . '/*.csv') ?: []);
@rmdir($dir);

echo $failures === 0 ? "All tests passed.\n" : "$failures test(s) failed.\n";
exit($failures === 0 ? 0 : 1);
