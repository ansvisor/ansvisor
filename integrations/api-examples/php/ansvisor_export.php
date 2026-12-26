<?php
/**
 * Export AI visibility data for one brand from the Ansvisor Public Metrics API to CSV.
 *
 * Writes two files into --out-dir:
 *
 *   visibility-trend.csv    one row per day    (GET /api/v1/visibility-trend)
 *   prompt-performance.csv  one row per prompt (GET /api/v1/prompt-performance)
 *
 * PHP 8.1 or newer with the curl extension. No Composer packages.
 *
 *   export ANSVISOR_API_KEY=ans_...
 *   php ansvisor_export.php                     # list your brands and their ids
 *   php ansvisor_export.php --brand-id <uuid> --from 2026-12-01 --to 2026-12-07 --out-dir out
 *
 * Environment:
 *   ANSVISOR_API_KEY    required, your API key (starts with ans_)
 *   ANSVISOR_BASE_URL   optional, default https://app.ansvisor.com
 */

declare(strict_types=1);

const ANSVISOR_DEFAULT_BASE_URL = 'https://app.ansvisor.com';
const ANSVISOR_TIMEOUT_SECONDS = 60;
// The prompt-performance endpoint returns at most 100 prompts and has no paging.
const ANSVISOR_PROMPT_LIMIT = 100;

const ANSVISOR_TREND_COLUMNS = [
    'date',
    'ai_visibility_score',
    'result_count',
    'total_mentions',
    'total_citations',
    'avg_competitor_score',
];
const ANSVISOR_PROMPT_COLUMNS = [
    'prompt_id',
    'prompt_text',
    'topic_name',
    'result_count',
    'avg_visibility',
    'total_mentions',
    'total_citations',
    'avg_competitor_score',
];

/** A problem the user can fix. Its message is printed as is. */
final class ExportError extends RuntimeException
{
}

/** A bad flag. The message is printed with the usage text. */
final class UsageError extends RuntimeException
{
}

function usage(): string
{
    return <<<TEXT
    Export Ansvisor AI visibility data (visibility trend and prompt performance) to CSV.

    Usage: php ansvisor_export.php [--brand-id UUID] [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--out-dir DIR]

      --brand-id   the brand's id (UUID) from the brand list. Leave out to list your brands.
      --from       first day to export, inclusive (UTC). Default: 29 days before --to.
      --to         last day to export, inclusive (UTC). Default: yesterday (UTC).
      --out-dir    folder for visibility-trend.csv and prompt-performance.csv. Default: the current folder.
      --help       show this text.

    Run without --brand-id to list your brands and their ids.

    TEXT;
}

function parse_day(string $flag, string $value): DateTimeImmutable
{
    $day = DateTimeImmutable::createFromFormat('!Y-m-d', $value, new DateTimeZone('UTC'));
    if ($day === false || $day->format('Y-m-d') !== $value) {
        throw new UsageError("$flag: use a date as YYYY-MM-DD, for example 2026-12-01");
    }
    return $day;
}

/**
 * Parse the command-line flags.
 *
 * @param list<string> $argv the flags, without the script name
 * @return array{help: bool, brand_id: ?string, from: DateTimeImmutable, to: DateTimeImmutable, out_dir: string}
 */
function parse_args(array $argv, DateTimeImmutable $now): array
{
    $known = ['--brand-id', '--from', '--to', '--out-dir'];
    $values = [];
    $help = false;
    for ($i = 0; $i < count($argv); $i++) {
        $arg = $argv[$i];
        if ($arg === '--help' || $arg === '-h') {
            $help = true;
            continue;
        }
        $value = null;
        if (str_contains($arg, '=')) {
            [$arg, $value] = explode('=', $arg, 2);
        }
        if (!in_array($arg, $known, true)) {
            throw new UsageError("unknown flag: $arg");
        }
        if ($value === null) {
            if (!isset($argv[$i + 1])) {
                throw new UsageError("$arg needs a value");
            }
            $value = $argv[++$i];
        }
        $values[$arg] = $value;
    }

    $today = $now->setTimezone(new DateTimeZone('UTC'))->setTime(0, 0);
    $to = isset($values['--to']) ? parse_day('--to', $values['--to']) : $today->modify('-1 day');
    $from = isset($values['--from']) ? parse_day('--from', $values['--from']) : $to->modify('-29 days');
    if ($from > $to) {
        throw new UsageError('--from must not be after --to');
    }
    $brandId = trim($values['--brand-id'] ?? '');

    return [
        'help' => $help,
        'brand_id' => $brandId === '' ? null : $brandId,
        'from' => $from,
        'to' => $to,
        'out_dir' => $values['--out-dir'] ?? '.',
    ];
}

/**
 * GET one endpoint and return the decoded JSON.
 *
 * @param array<string, string> $params
 * @return array<string, mixed>
 */
function api_get(string $baseUrl, string $apiKey, string $path, array $params = []): array
{
    $url = "$baseUrl/api/v1/$path";
    if ($params !== []) {
        $url .= '?' . http_build_query($params);
    }
    $handle = curl_init($url);
    curl_setopt_array($handle, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => ANSVISOR_TIMEOUT_SECONDS,
        CURLOPT_HTTPHEADER => ["Authorization: Bearer $apiKey", 'Accept: application/json'],
    ]);
    $body = curl_exec($handle);
    $status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
    $curlError = curl_error($handle);
    curl_close($handle);

    if ($body === false) {
        throw new ExportError("cannot reach $baseUrl: $curlError. Check ANSVISOR_BASE_URL.");
    }
    if ($status === 401) {
        throw new ExportError(
            '401 Unauthorized: the API key was rejected. Check ANSVISOR_API_KEY, '
            . 'or create a new key under Settings → MCP & API Keys.'
        );
    }
    if ($status >= 500) {
        throw new ExportError(
            "$status server error from $path: Ansvisor failed to answer. Try again later, or check the server logs."
        );
    }
    if ($status >= 400) {
        $problem = json_decode((string) $body, true);
        $detail = is_array($problem) && is_string($problem['error'] ?? null) ? $problem['error'] : '';
        $suffix = $detail === '' ? '' : " ($detail)";
        throw new ExportError(trim("$status " . status_text($status)) . " from $path$suffix");
    }

    // Big integers stay exact; floats are written back with PHP's shortest form, so 21.4 stays 21.4.
    $decoded = json_decode((string) $body, true, 512, JSON_BIGINT_AS_STRING);
    if (!is_array($decoded)) {
        throw new ExportError("$path did not return JSON. Check ANSVISOR_BASE_URL.");
    }
    return $decoded;
}

function status_text(int $status): string
{
    return [
        400 => 'Bad Request',
        403 => 'Forbidden',
        404 => 'Not Found',
        422 => 'Unprocessable Entity',
        429 => 'Too Many Requests',
    ][$status] ?? '';
}

/** Turn one JSON value into CSV text. A missing value or null is empty. */
function cell(mixed $value): string
{
    return match (true) {
        $value === null => '',
        is_bool($value) => $value ? 'true' : 'false',
        is_array($value) => (string) json_encode($value),
        default => (string) $value,
    };
}

/**
 * @param list<string> $columns
 * @param list<array<string, mixed>> $rows
 */
function write_csv(string $path, array $columns, array $rows): void
{
    $handle = @fopen($path, 'w');
    if ($handle === false) {
        throw new ExportError("cannot write $path");
    }
    fputcsv($handle, $columns, ',', '"', '');
    foreach ($rows as $row) {
        fputcsv($handle, array_map(fn (string $column) => cell($row[$column] ?? null), $columns), ',', '"', '');
    }
    fclose($handle);
}

/** @param resource $out */
function list_brands(string $baseUrl, string $apiKey, $out): void
{
    $brands = api_get($baseUrl, $apiKey, 'brands')['brands'] ?? [];
    if ($brands === []) {
        fwrite($out, "No brands in this organization.\n");
        return;
    }
    fwrite($out, "Pass one of these ids as --brand-id:\n");
    foreach ($brands as $brand) {
        fwrite($out, sprintf("  %s  %s  (%s)\n", cell($brand['id'] ?? null), cell($brand['name'] ?? null), cell($brand['slug'] ?? null)));
    }
}

/**
 * @param array{brand_id: string, from: DateTimeImmutable, to: DateTimeImmutable, out_dir: string} $args
 * @param resource $out
 */
function export(string $baseUrl, string $apiKey, array $args, $out): void
{
    $params = [
        'brand_id' => $args['brand_id'],
        'date_from' => $args['from']->format('Y-m-d'),
        'date_to' => $args['to']->format('Y-m-d'),
    ];
    if (!is_dir($args['out_dir']) && !@mkdir($args['out_dir'], 0755, true)) {
        throw new ExportError("cannot create {$args['out_dir']}");
    }

    $trend = api_get($baseUrl, $apiKey, 'visibility-trend', $params + ['granularity' => 'day']);
    $trendRows = $trend['buckets'] ?? [];
    $trendPath = $args['out_dir'] . DIRECTORY_SEPARATOR . 'visibility-trend.csv';
    write_csv($trendPath, ANSVISOR_TREND_COLUMNS, $trendRows);

    $prompts = api_get($baseUrl, $apiKey, 'prompt-performance', $params + [
        'sort_by' => 'visibility',
        'order' => 'desc',
        'limit' => (string) ANSVISOR_PROMPT_LIMIT,
    ]);
    $promptRows = $prompts['prompts'] ?? [];
    $promptsPath = $args['out_dir'] . DIRECTORY_SEPARATOR . 'prompt-performance.csv';
    write_csv($promptsPath, ANSVISOR_PROMPT_COLUMNS, $promptRows);

    fwrite($out, sprintf("Wrote %d row(s) to %s\n", count($trendRows), $trendPath));
    fwrite($out, sprintf("Wrote %d row(s) to %s\n", count($promptRows), $promptsPath));
}

/**
 * Run the program and return the exit code: 0 on success, 1 on an API or setup problem, 2 on a bad flag.
 *
 * @param list<string> $argv the flags, without the script name
 * @param array<string, string> $env
 * @param resource $out
 * @param resource $err
 */
function main(array $argv, array $env, $out, $err, ?DateTimeImmutable $now = null): int
{
    try {
        $args = parse_args($argv, $now ?? new DateTimeImmutable('now'));
    } catch (UsageError $problem) {
        fwrite($err, 'error: ' . $problem->getMessage() . "\n\n" . usage());
        return 2;
    }
    if ($args['help']) {
        fwrite($out, usage());
        return 0;
    }
    if (!extension_loaded('curl')) {
        fwrite($err, "error: this script needs the PHP curl extension.\n");
        return 1;
    }

    $apiKey = trim($env['ANSVISOR_API_KEY'] ?? '');
    if ($apiKey === '') {
        fwrite($err, "ANSVISOR_API_KEY is not set. Create a key under Settings → MCP & API Keys, "
            . "then export it, for example: export ANSVISOR_API_KEY=ans_...\n");
        return 1;
    }
    $baseUrl = rtrim($env['ANSVISOR_BASE_URL'] ?? '', '/');
    if ($baseUrl === '') {
        $baseUrl = ANSVISOR_DEFAULT_BASE_URL;
    }

    try {
        if ($args['brand_id'] === null) {
            list_brands($baseUrl, $apiKey, $out);
        } else {
            export($baseUrl, $apiKey, $args, $out);
        }
    } catch (ExportError $problem) {
        fwrite($err, 'error: ' . $problem->getMessage() . "\n");
        return 1;
    }
    return 0;
}

// Run only when called as a script, so the test can include this file.
if (PHP_SAPI === 'cli' && realpath($_SERVER['argv'][0] ?? '') === __FILE__) {
    exit(main(array_slice($_SERVER['argv'], 1), getenv(), STDOUT, STDERR));
}
