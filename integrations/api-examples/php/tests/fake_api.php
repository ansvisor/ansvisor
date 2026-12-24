<?php
// A fake of the Metrics API for one brand, for `php -S`. Used by test_ansvisor_export.php.

declare(strict_types=1);

const API_KEY = 'ans_test_key';
const BRAND_ID = '11111111-2222-3333-4444-555555555555';

function send(int $status, string $json): void
{
    http_response_code($status);
    header('Content-Type: application/json');
    echo $json;
}

if (($_SERVER['HTTP_AUTHORIZATION'] ?? '') !== 'Bearer ' . API_KEY) {
    send(401, '{"error":"Unauthorized"}');
    return;
}
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$brandId = $_GET['brand_id'] ?? '';

if ($path === '/api/v1/brands') {
    send(200, '{"brands":[{"id":"' . BRAND_ID . '","name":"Acme","slug":"acme"}]}');
} elseif ($brandId === 'boom') {
    send(500, '{"error":"Internal"}');
} elseif ($brandId !== BRAND_ID) {
    send(404, '{"error":"Brand not found"}');
} elseif ($path === '/api/v1/visibility-trend' && ($_GET['granularity'] ?? '') === 'day') {
    send(200, '{"granularity":"day","buckets":[{"date":"2026-12-01","result_count":4,"ai_visibility_score":21.4,'
        . '"total_mentions":3,"total_citations":1,"avg_competitor_score":39}]}');
} elseif ($path === '/api/v1/prompt-performance' && ($_GET['limit'] ?? '') === '100') {
    send(200, '{"total":1,"prompts":[{"prompt_id":"p1","prompt_text":"best running shoes, flat feet",'
        . '"topic_name":null,"result_count":4,"avg_visibility":50,'
        . '"total_mentions":3,"total_citations":1,"avg_competitor_score":20}]}');
} else {
    send(404, '{"error":"Not found"}');
}
