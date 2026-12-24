<?php
/**
 * Tests for ansvisor_export.php against a local fake of the Metrics API. No network, no PHPUnit.
 *
 * Run: php integrations/api-examples/php/tests/test_ansvisor_export.php
 */

declare(strict_types=1);

require __DIR__ . '/../ansvisor_export.php';

const TEST_KEY = 'ans_test_key';
const TEST_BRAND = '11111111-2222-3333-4444-555555555555';

$failures = 0;

function check(string $name, bool $ok, string $detail = ''): void
{
    global $failures;
    echo ($ok ? 'ok   ' : 'FAIL ') . $name . ($ok || $detail === '' ? '' : " — $detail") . "\n";
    if (!$ok) {
        $failures++;
    }
}

/**
 * Run main() and capture its output.
 *
 * @param list<string> $argv
 * @return array{int, string, string}
 */
function run_main(array $argv, ?string $key, string $baseUrl): array
{
    $out = fopen('php://memory', 'w+');
    $err = fopen('php://memory', 'w+');
    $env = ['ANSVISOR_BASE_URL' => $baseUrl];
    if ($key !== null) {
        $env['ANSVISOR_API_KEY'] = $key;
    }
    $code = main($argv, $env, $out, $err, new DateTimeImmutable('2026-12-08 12:00:00', new DateTimeZone('UTC')));
    rewind($out);
    rewind($err);
    return [$code, stream_get_contents($out), stream_get_contents($err)];
}

/** @return list<list<string>> */
function read_csv(string $path): array
{
    $rows = [];
    $handle = fopen($path, 'r');
    while (($row = fgetcsv($handle, null, ',', '"', '')) !== false) {
        $rows[] = $row;
    }
    fclose($handle);
    return $rows;
}

// Start the fake API on a free local port.
$socket = stream_socket_server('tcp://127.0.0.1:0');
$port = (int) substr(strrchr(stream_socket_get_name($socket, false), ':'), 1);
fclose($socket);
$server = proc_open(
    [PHP_BINARY, '-S', "127.0.0.1:$port", __DIR__ . '/fake_api.php'],
    [1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']],
    $pipes
);
$baseUrl = "http://127.0.0.1:$port";
for ($i = 0; $i < 50 && @fsockopen('127.0.0.1', $port) === false; $i++) {
    usleep(100_000);
}

try {
    $outDir = sys_get_temp_dir() . '/ansvisor-php-test-' . bin2hex(random_bytes(4));
    [$code, $out, $err] = run_main(
        ['--brand-id', TEST_BRAND, '--from', '2026-12-01', '--to', '2026-12-01', '--out-dir', $outDir],
        TEST_KEY,
        $baseUrl . '/'
    );
    check('export exits 0', $code === 0, $err);
    check('export reports the rows it wrote', str_contains($out, 'Wrote 1 row(s)'), $out);
    $trend = read_csv("$outDir/visibility-trend.csv");
    check('trend header', $trend[0] === ANSVISOR_TREND_COLUMNS, implode(',', $trend[0] ?? []));
    check('trend row', implode(',', $trend[1] ?? []) === '2026-12-01,21.4,4,3,1,39', implode(',', $trend[1] ?? []));
    $prompts = read_csv("$outDir/prompt-performance.csv");
    check('prompt text with a comma', ($prompts[1][1] ?? '') === 'best running shoes, flat feet');
    check('null topic is empty', ($prompts[1][2] ?? 'x') === '');
    check('avg_visibility', ($prompts[1][4] ?? '') === '50');
    array_map('unlink', glob("$outDir/*.csv"));
    rmdir($outDir);

    [$code, $out, $err] = run_main([], TEST_KEY, $baseUrl);
    check('lists brands without --brand-id', $code === 0 && str_contains($out, TEST_BRAND . '  Acme  (acme)'), $out . $err);

    [$code, , $err] = run_main(['--brand-id', TEST_BRAND], null, $baseUrl);
    check('missing key', $code === 1 && str_contains($err, 'ANSVISOR_API_KEY is not set'), $err);

    [$code, , $err] = run_main(['--brand-id', TEST_BRAND], 'ans_wrong', $baseUrl);
    check('rejected key', $code === 1 && str_contains($err, '401 Unauthorized'), $err);

    [$code, , $err] = run_main(['--brand-id', 'not-a-brand', '--out-dir', sys_get_temp_dir()], TEST_KEY, $baseUrl);
    check(
        'unknown brand',
        $code === 1 && str_contains($err, '404 Not Found from visibility-trend (Brand not found)'),
        $err
    );

    [$code, , $err] = run_main(['--brand-id', 'boom', '--out-dir', sys_get_temp_dir()], TEST_KEY, $baseUrl);
    check('server error', $code === 1 && str_contains($err, '500 server error from visibility-trend'), $err);

    [$code, , $err] = run_main([], TEST_KEY, 'http://127.0.0.1:1');
    check('unreachable server', $code === 1 && str_contains($err, 'cannot reach http://127.0.0.1:1'), $err);

    [$code, , $err] = run_main(['--from', '2026-12-05', '--to', '2026-12-01'], TEST_KEY, $baseUrl);
    check('--from after --to is rejected', $code === 2 && str_contains($err, '--from must not be after --to'), $err);

    [$code, , $err] = run_main(['--to', '12/01/2026'], TEST_KEY, $baseUrl);
    check('a bad date is rejected', $code === 2 && str_contains($err, 'use a date as YYYY-MM-DD'), $err);

    $args = parse_args([], new DateTimeImmutable('2026-12-08 12:00:00', new DateTimeZone('UTC')));
    check(
        'default range is the 30 days up to yesterday',
        $args['from']->format('Y-m-d') === '2026-11-08' && $args['to']->format('Y-m-d') === '2026-12-07'
    );
} finally {
    proc_terminate($server);
    proc_close($server);
}

echo $failures === 0 ? "\nAll tests passed.\n" : "\n$failures test(s) failed.\n";
exit($failures === 0 ? 0 : 1);
