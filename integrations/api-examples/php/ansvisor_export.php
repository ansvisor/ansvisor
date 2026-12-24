<?php
/**
 * Export AI visibility data for one brand from the Ansvisor Public Metrics API to CSV.
 *
 * Writes two files into --out-dir:
 *
 *   visibility-trend.csv    one row per day   (GET /api/v1/visibility-trend)
 *   prompt-performance.csv  one row per prompt (GET /api/v1/prompt-performance)
 *
 * PHP 8.1 or newer, no Composer packages: uses the built-in stream functions.
 *
 *   export ANSVISOR_API_KEY=ans_...
 *   php ansvisor_export.php                       # list your brands and their ids
 *   php ansvisor_export.php --brand-id <uuid> --from 2026-12-01 --to 2026-12-07 --out-dir out
 *
 * Environment:
 *   ANSVISOR_API_KEY    required, your API key (starts with ans_)
 *   ANSVISOR_BASE_URL   optional, default https://app.ansvisor.com
 */

declare(strict_types=1);

const DEFAULT_BASE_URL = 'https://app.ansvisor.com';
const TIMEOUT_SECONDS = 60;
// The prompt-performance endpoint returns at most 100 prompts and has no paging.
const PROMPT_LIMIT = 100;

const TREND_COLUMNS = [
    'date',
    'ai_visibility_score',
    'result_count',
    'total_mentions',
    'total_citations',
    'avg_competitor_score',
];

const PROMPT_COLUMNS = [
    'prompt_id',
    'prompt_text',
    'topic_name',
    'result_count',
    'avg_visibility',
    'total_mentions',
    'total_citations',
    'avg_competitor_score',
];

/** A problem the user can fix; its message is printed as is. */
final class ExportError extends RuntimeException
{
}

/**
 * Parse the command-line flags and fill in the default dates (UTC).
 *
 * @param list<string> $args the arguments without the script name
 * @return array{brand_id: ?string, from: DateTimeImmutable, to: DateTimeImmutable, out_dir: string}
 */
function parse_args(array $args): array
{
    $brandId = null;
    $from = null;
    $to = null;
    $outDir = '.';

    $count = count($args);
    for ($i = 0; $i < $count; $i++) {
        $arg = $args[$i];
        if (preg_match('/^--([a-z-]+)=(.*)$/s', $arg, $m) === 1) {
            $name = $m[1];
            $value = $m[2];
        } elseif (str_starts_with($arg, '--')) {
            $name = substr($arg, 2);
            if ($i + 1 >= $count) {
                throw new ExportError("$arg needs a value");
            }
            $value = $args[++$i];
        } else {
            throw new ExportError("unexpected argument: $arg");
        }

        switch ($name) {
            case 'brand-id':
                $brandId = $value;
                break;
            case 'from':
                $from = parse_day($value);
                break;
            case 'to':
                $to = parse_day($value);
                break;
            case 'out-dir':
                $outDir = $value;
                break;
            default:
                throw new ExportError("unknown option --$name");
        }
    }

    $utc = new DateTimeZone('UTC');
    $to ??= (new DateTimeImmutable('today', $utc))->modify('-1 day');
    $from ??= $to->modify('-29 days');
    if ($from > $to) {
        throw new ExportError('--from must not be after --to');
    }

    return ['brand_id' => $brandId, 'from' => $from, 'to' => $to, 'out_dir' => $outDir];
}

function parse_day(string $value): DateTimeImmutable
{
    $day = DateTimeImmutable::createFromFormat('!Y-m-d', $value, new DateTimeZone('UTC'));
    if ($day === false || $day->format('Y-m-d') !== $value) {
        throw new ExportError('use a date as YYYY-MM-DD, for example 2026-12-01');
    }
    return $day;
}

/**
 * Send one GET request. Returns [status code, body]. Throws ExportError when the server cannot be reached.
 */
function http_request(string $baseUrl, string $url, string $apiKey): array
{
    $context = stream_context_create([
        'http' => [
            'method' => 'GET',
            'timeout' => TIMEOUT_SECONDS,
            'ignore_errors' => true,
            'header' => "Authorization: Bearer $apiKey\r\nAccept: application/json\r\n",
        ],
    ]);
    $body = @file_get_contents($url, false, $context);
    if ($body === false) {
        throw new ExportError("cannot reach $baseUrl. Check ANSVISOR_BASE_URL.");
    }
    $status = 0;
    if (isset($http_response_header[0]) && preg_match('#^HTTP/\S+\s+(\d{3})#', $http_response_header[0], $m) === 1) {
        $status = (int) $m[1];
    }
    return [$status, $body];
}

/**
 * GET one endpoint and return the decoded JSON object.
 *
 * @param array<string, string|null> $params null values are left out of the query
 * @param (callable(string, string): array{int, string})|null $transport replaces http_request in tests
 * @return array<string, mixed>
 */
function api_get(string $baseUrl, string $apiKey, string $path, array $params = [], ?callable $transport = null): array
{
    $query = array_filter($params, static fn ($value) => $value !== null);
    $url = $baseUrl . '/api/v1/' . $path . ($query ? '?' . http_build_query($query) : '');

    [$status, $body] = $transport !== null
        ? $transport($url, $apiKey)
        : http_request($baseUrl, $url, $apiKey);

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
        $decoded = json_decode($body, true);
        $detail = is_array($decoded) && isset($decoded['error']) && is_string($decoded['error'])
            ? $decoded['error']
            : '';
        $suffix = $detail !== '' ? " ($detail)" : '';
        throw new ExportError("$status " . (status_text($status)) . " from $path$suffix");
    }

    $decoded = json_decode($body, true);
    if (!is_array($decoded)) {
        throw new ExportError("$path did not return JSON. Check ANSVISOR_BASE_URL.");
    }
    return $decoded;
}

function status_text(int $status): string
{
    return match ($status) {
        400 => 'Bad Request',
        403 => 'Forbidden',
        404 => 'Not Found',
        409 => 'Conflict',
        422 => 'Unprocessable Entity',
        429 => 'Too Many Requests',
        default => 'Client Error',
    };
}

/**
 * Return the array items under $key, skipping anything that is not an object.
 *
 * @param array<string, mixed> $payload
 * @return list<array<string, mixed>>
 */
function records(array $payload, string $key): array
{
    $items = $payload[$key] ?? [];
    if (!is_array($items)) {
        return [];
    }
    return array_values(array_filter($items, 'is_array'));
}

/** Format one value for a CSV field. Missing values become empty. */
function cell(mixed $value): string
{
    if ($value === null) {
        return '';
    }
    if (is_bool($value)) {
        return $value ? 'true' : 'false';
    }
    return (string) $value;
}

/**
 * Write a header row and one line per record, taking only the named columns.
 *
 * @param list<string> $columns
 * @param list<array<string, mixed>> $rows
 */
function write_csv(string $path, array $columns, array $rows): void
{
    $handle = @fopen($path, 'w');
    if ($handle === false) {
        throw new ExportError("cannot write $path");
    }
    fputcsv($handle, $columns, ',', '"', '\\');
    foreach ($rows as $row) {
        $line = [];
        foreach ($columns as $column) {
            $line[] = cell($row[$column] ?? null);
        }
        fputcsv($handle, $line, ',', '"', '\\');
    }
    fclose($handle);
}

/**
 * Write both CSV files for one brand and date range.
 *
 * @param array{brand_id: ?string, from: DateTimeImmutable, to: DateTimeImmutable, out_dir: string} $opts
 * @param (callable(string, string): array{int, string})|null $transport
 * @return array{0: string, 1: int, 2: string, 3: int} trend path, trend rows, prompt path, prompt rows
 */
function export(string $baseUrl, string $apiKey, array $opts, ?callable $transport = null): array
{
    $brandId = (string) $opts['brand_id'];
    $params = [
        'brand_id' => $brandId,
        'date_from' => $opts['from']->format('Y-m-d'),
        'date_to' => $opts['to']->format('Y-m-d'),
    ];

    if (!is_dir($opts['out_dir']) && !mkdir($opts['out_dir'], 0755, true) && !is_dir($opts['out_dir'])) {
        throw new ExportError("cannot create {$opts['out_dir']}");
    }

    $trend = api_get($baseUrl, $apiKey, 'visibility-trend', $params + ['granularity' => 'day'], $transport);
    $trendPath = $opts['out_dir'] . '/visibility-trend.csv';
    $trendRows = records($trend, 'buckets');
    write_csv($trendPath, TREND_COLUMNS, $trendRows);

    $prompts = api_get($baseUrl, $apiKey, 'prompt-performance', $params + [
        'sort_by' => 'visibility',
        'order' => 'desc',
        'limit' => (string) PROMPT_LIMIT,
    ], $transport);
    $promptPath = $opts['out_dir'] . '/prompt-performance.csv';
    $promptRows = records($prompts, 'prompts');
    write_csv($promptPath, PROMPT_COLUMNS, $promptRows);

    return [$trendPath, count($trendRows), $promptPath, count($promptRows)];
}

/** Run the example with the given arguments (without the script name). Returns the exit code. */
function main(array $args, ?callable $transport = null): int
{
    try {
        $opts = parse_args($args);

        $apiKey = trim((string) getenv('ANSVISOR_API_KEY'));
        if ($apiKey === '') {
            fwrite(STDERR, "ANSVISOR_API_KEY is not set. Create a key under Settings → MCP & API Keys, "
                . "then export it, for example: export ANSVISOR_API_KEY=ans_...\n");
            return 1;
        }
        $baseUrl = rtrim((string) getenv('ANSVISOR_BASE_URL') ?: DEFAULT_BASE_URL, '/');

        if ($opts['brand_id'] === null) {
            $brands = records(api_get($baseUrl, $apiKey, 'brands', [], $transport), 'brands');
            if ($brands === []) {
                fwrite(STDOUT, "No brands in this organization.\n");
                return 0;
            }
            fwrite(STDOUT, "Pass one of these ids as --brand-id:\n");
            foreach ($brands as $brand) {
                fwrite(STDOUT, '  ' . cell($brand['id'] ?? '') . '  ' . cell($brand['name'] ?? '')
                    . '  (' . cell($brand['slug'] ?? '') . ")\n");
            }
            return 0;
        }

        [$trendPath, $trendCount, $promptPath, $promptCount] = export($baseUrl, $apiKey, $opts, $transport);
        fwrite(STDOUT, "Wrote $trendCount row(s) to $trendPath\n");
        fwrite(STDOUT, "Wrote $promptCount row(s) to $promptPath\n");
        return 0;
    } catch (ExportError $problem) {
        fwrite(STDERR, 'error: ' . $problem->getMessage() . "\n");
        return 1;
    }
}

if (PHP_SAPI === 'cli' && isset($argv[0]) && realpath($argv[0]) === __FILE__) {
    exit(main(array_slice($argv, 1)));
}
