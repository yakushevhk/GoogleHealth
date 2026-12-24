#!/usr/bin/env php
<?php
/**
 * Google Health MCP Server — PHP implementation.
 *
 * This is a deliberately partial but functional implementation: 50 data types,
 * 15 core tools with canonical metadata, resources/prompts discovery, OAuth2,
 * bounded retry, and explicit idempotency boundaries over stdio or a minimal
 * guarded HTTP transport. The full 35-tool production surface lives in the
 * Rust, Go, TypeScript, and Python implementations.
 *
 * Requires: PHP 8.0+ CLI with ext-curl.
 */

declare(strict_types=1);

require_once __DIR__ . '/metadata.php';

const RETRY_COUNT = 3;
const PROTOCOL_VERSION = '2025-11-25';
const VERSION = '0.2.0';


/** Operator-configured API root for isolated local mock/demo gateways; production defaults to Google. */
function apiRoot(): string
{
    return rtrim(getenv('GOOGLE_HEALTH_API_BASE') ?: 'https://health.googleapis.com', '/');
}

/** OAuth token endpoint override for the same isolated local-test purpose. */
function oauthTokenUrl(): string
{
    return getenv('GOOGLE_OAUTH_TOKEN_URL') ?: 'https://oauth2.googleapis.com/token';
}

/** Stable v4 users/me base URL. */
function baseUrl(): string
{
    return apiRoot() . '/v4/users/me';
}

/** Beta-only catalog rows must be addressed through the v4beta endpoint. */
function isBetaType(string $dataType): bool
{
    return in_array($dataType, [
        'heart-rate-notification', 'mindfulness-session', 'running-vertical-oscillation',
        'skin-temperature-sensors', 'speed', 'step-cadence', 'stride-length',
    ], true);
}

/** API version channel required by a data type. */
function apiVersionForType(string $dataType): string
{
    return isBetaType($dataType) ? 'v4beta' : 'v4';
}

/** User-scoped base URL in the stable or beta channel required by a data type. */
function baseForType(string $dataType): string
{
    return apiRoot() . '/' . apiVersionForType($dataType) . '/users/me';
}

/** Versioned API root used when a canonical users/... resource name is supplied. */
function rootForType(string $dataType): string
{
    return apiRoot() . '/' . apiVersionForType($dataType);
}

// ─── Data Type Registry (50 types) ──────────────────────────────────────────

/** Registry row layout: [id, category, time_field, listable, rollup, daily_rollup, writable, page_cap, rollup_range_days, description]. */
const DATA_TYPES = [
    ['steps', 'activity', 'interval_start', true, true, true, false, 10000, 90, 'Step counts over time intervals.'],
    ['active-energy-burned', 'activity', 'interval_start', true, true, true, false, 10000, 90, 'Active (exercise) calories burned over intervals.'],
    ['distance', 'activity', 'interval_start', true, true, true, false, 10000, 90, 'Distance travelled over intervals (millimeters).'],
    ['active-minutes', 'activity', 'interval_start', true, true, true, false, 10000, 14, 'Active minutes bucketed by activity level.'],
    ['active-zone-minutes', 'activity', 'interval_start', true, true, true, false, 10000, 90, 'Minutes spent in fat-burn / cardio / peak heart-rate zones.'],
    ['activity-level', 'activity', 'interval_start', true, false, false, false, 10000, 90, 'Discrete activity-level segments (still, walking, running, ...).'],
    ['altitude', 'activity', 'interval_start', true, true, true, false, 10000, 90, 'Altitude readings over intervals (meters).'],
    ['sedentary-period', 'activity', 'interval_start', true, true, true, false, 10000, 90, 'Continuous sedentary (inactive) periods.'],
    ['swim-lengths-data', 'activity', 'interval_start', true, true, true, false, 10000, 90, 'Swim pool-length counts per interval.'],
    ['time-in-heart-rate-zone', 'activity', 'interval_start', true, true, true, false, 10000, 90, 'Time spent in each heart-rate zone.'],
    ['heart-rate', 'cardiac', 'sample_physical', true, true, true, false, 10000, 14, 'Instantaneous heart-rate samples (BPM).'],
    ['heart-rate-notification', 'cardiac', 'interval_start', true, false, false, false, 10000, 90, 'High or low heart-rate notification episodes.'],
    ['weight', 'body', 'sample_physical', true, true, true, true, 10000, 90, 'Body weight samples (weightGrams; grams).'],
    ['height', 'body', 'sample_physical', true, false, false, true, 10000, 90, 'Body height samples (heightMillimeters; millimeters).'],
    ['body-fat', 'body', 'sample_physical', true, true, true, true, 10000, 90, 'Body fat percentage samples.'],
    ['blood-glucose', 'nutrition', 'sample_physical', true, true, true, false, 10000, 90, 'Blood glucose samples (mg/dL), with measurement timing/source context.'],
    ['core-body-temperature', 'temperature', 'sample_physical', true, true, true, false, 10000, 90, 'Core body temperature samples (temperatureCelsius).'],
    ['skin-temperature-sensors', 'temperature', 'sample_physical', true, false, false, false, 10000, 90, 'Multi-sensor skin temperature readings.'],
    ['heart-rate-variability', 'cardiac', 'sample_physical', true, false, false, false, 10000, 90, 'HRV (RMSSD) samples in milliseconds.'],
    ['oxygen-saturation', 'oxygen', 'sample_physical', true, false, false, false, 10000, 90, 'Blood oxygen saturation (SpO2) samples, percentage.'],
    ['respiratory-rate-sleep-summary', 'respiratory', 'sample_physical', true, false, false, false, 10000, 90, 'Per-sleep-stage respiratory rate summary (breaths/min).'],
    ['vo2-max', 'activity', 'sample_physical', true, false, false, false, 10000, 90, 'VO2 max samples (ml/min/kg).'],
    ['run-vo2-max', 'activity', 'sample_physical', true, true, true, false, 10000, 90, 'Running-specific VO2 max samples (ml/min/kg).'],
    ['running-vertical-oscillation', 'activity', 'sample_physical', true, true, true, false, 10000, 90, 'Running vertical oscillation in millimeters.'],
    ['stride-length', 'activity', 'sample_physical', true, true, true, false, 10000, 90, 'Stride length samples in millimeters.'],
    ['step-cadence', 'activity', 'sample_physical', true, true, true, false, 10000, 90, 'Step cadence samples in steps per minute.'],
    ['speed', 'activity', 'sample_physical', true, true, true, false, 10000, 90, 'Instantaneous speed samples in millimeters per second.'],
    ['daily-resting-heart-rate', 'cardiac', 'daily', true, false, false, false, 10000, 90, 'Daily resting heart rate (BPM).'],
    ['daily-heart-rate-variability', 'cardiac', 'daily', true, false, false, false, 10000, 90, 'Daily HRV aggregate (RMSSD avg, ms).'],
    ['daily-heart-rate-zones', 'cardiac', 'daily', true, false, false, false, 10000, 90, 'Daily time-in-heart-rate-zone aggregate.'],
    ['daily-oxygen-saturation', 'oxygen', 'daily', true, false, false, false, 10000, 90, 'Daily SpO2 aggregate (percentage avg).'],
    ['daily-respiratory-rate', 'respiratory', 'daily', true, false, false, false, 10000, 90, 'Daily respiratory rate aggregate (breaths/min).'],
    ['daily-sleep-temperature-derivations', 'sleep', 'daily', true, false, false, false, 10000, 90, 'Nightly skin/sleep temperature deviation from baseline (Celsius).'],
    ['daily-vo2-max', 'activity', 'daily', true, false, false, false, 10000, 90, 'Daily VO2 max aggregate (ml/min/kg).'],
    ['mindfulness-session', 'mindfulness', 'interval_civil_start', true, true, true, false, 10000, 90, 'Mindfulness sessions such as meditation or guided breathing.'],
    ['sleep', 'sleep', 'interval_end', true, false, false, true, 25, 90, 'Sleep sessions with stages and summary.'],
    ['exercise', 'activity', 'interval_civil_start', true, false, false, true, 25, 90, 'Exercise sessions with type, duration, and metrics.'],
    ['hydration-log', 'nutrition', 'interval_civil_start', true, true, true, true, 10000, 90, 'Hydration events with amount consumed and time interval.'],
    ['nutrition-log', 'nutrition', 'interval_civil_start', true, true, true, true, 10000, 90, 'Meal logs with meal type, foods, serving, energy, and nutrients.'],
    ['irregular-rhythm-notification', 'clinical', 'interval_civil_start', true, false, false, false, 10000, 90, 'Irregular rhythm (AFib) notification events.'],
    ['electrocardiogram', 'clinical', 'interval_start', true, false, false, false, 10000, 90, 'ECG recordings with classification and signal.'],
    ['menstrual-period', 'reproductive', 'interval_start', false, false, false, true, 10000, 90, 'Manually logged menstrual period intervals.'],
    ['moods', 'mindfulness', 'sample_physical', false, false, false, true, 10000, 90, 'Logged mood and valence samples.'],
    ['ovulation-test', 'reproductive', 'sample_physical', false, false, false, true, 10000, 90, 'Ovulation test results.'],
    ['symptoms', 'symptoms', 'sample_physical', false, false, false, true, 10000, 90, 'User-logged physical symptom samples.'],
    ['food', 'nutrition', 'none', true, false, false, false, 10000, 90, 'Reference catalog of foods.'],
    ['food-measurement-unit', 'nutrition', 'none', true, false, false, false, 10000, 90, 'Reference catalog of food measurement units.'],
    ['floors', 'activity', 'interval_start', false, true, true, false, 10000, 90, 'Floors climbed aggregates.'],
    ['total-calories', 'activity', 'interval_start', false, true, true, false, 10000, 14, 'Total (resting + active) calories burned aggregates.'],
    ['calories-in-heart-rate-zone', 'activity', 'interval_start', false, true, true, false, 10000, 14, 'Calories burned per heart-rate zone aggregates.'],
];

// Canonical wire metadata for the implemented subset lives in metadata.php.

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Convert the canonical kebab-case API type ID into the snake_case filter field prefix. */
function filterName(string $id): string
{
    return str_replace('-', '_', $id);
}

/** Map internal clock semantics to the AIP-160 timestamp/date suffix used in filters. */
function timeFieldSuffix(string $tf): string
{
    return match ($tf) {
        'interval_start' => 'interval.start_time',
        'interval_civil_start' => 'interval.civil_start_time',
        'interval_end' => 'interval.end_time',
        'sample_physical' => 'sample_time.physical_time',
        'daily' => 'date',
        default => '',
    };
}

/** Permit only characters that are safe as one URL path segment. */
function isSegment(string $s): bool
{
    return (bool)preg_match('/^[A-Za-z0-9_-]{1,256}$/', $s);
}


/** Accept either one safe path segment or a full users/.../dataPoints/... resource name. */
function isPointId(string $id): bool
{
    if (!str_starts_with($id, 'users/')) {
        return isSegment($id);
    }
    return (bool)preg_match('~^users/(me|\d+)/dataTypes/[A-Za-z0-9_-]+/dataPoints/[A-Za-z0-9_-]+$~', $id);
}

/** Validate RFC3339 shape and real calendar/time ranges before write payload construction. */
function validRfc3339(string $value): bool
{
    if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|([+-])(\d{2}):(\d{2}))$/', $value, $m)) {
        return false;
    }
    if (!checkdate((int)$m[2], (int)$m[3], (int)$m[1])) {
        return false;
    }
    if ((int)$m[4] > 23 || (int)$m[5] > 59 || (int)$m[6] > 59) {
        return false;
    }
    if (($m[7] ?? '') !== '' && ((int)$m[8] > 23 || (int)$m[9] > 59)) {
        return false;
    }
    return true;
}

/** Validate Google's duration-style UTC offset, for example 0s or -10800s. */
function validUtcOffset(string $value): bool
{
    return (bool)preg_match('/^[+-]?\d+(?:\.\d{1,9})?s$/', $value);
}

/** Return the registry row for one kebab-case type ID, or null when unknown. */
function findDataType(string $id): ?array
{
    foreach (DATA_TYPES as $type) {
        if ($type[0] === $id) {
            return $type;
        }
    }
    return null;
}

/** Build the canonical type-specific AIP-160 filter using registry time semantics. */
function buildTypeFilter(array $type, string $since, ?string $until): string
{
    [$id, , $timeField] = $type;
    $snake = filterName($id);
    $field = 'interval.start_time';
    $civil = false;
    $omitUpper = false;
    if ($timeField === 'interval_end') {
        $field = 'interval.end_time';
    } elseif ($timeField === 'interval_civil_start') {
        $field = 'interval.civil_start_time';
        $civil = true;
    } elseif ($timeField === 'daily') {
        $field = 'date';
        $civil = true;
    } elseif ($timeField === 'sample_physical') {
        $field = 'sample_time.physical_time';
    }
    if ($id === 'electrocardiogram') {
        $omitUpper = true;
    }

    $lo = $civil ? substr($since, 0, 10) : $since;
    $filter = $snake . '.' . $field . ' >= "' . $lo . '"';
    if ($until !== null && $until !== '' && !$omitUpper) {
        $hi = $civil ? substr($until, 0, 10) : $until;
        $filter .= ' AND ' . $snake . '.' . $field . ' < "' . $hi . '"';
    }
    return $filter;
}

/** Remove repetitive provenance and empty nested objects from one decoded API point. */
function simplifyPoint(stdClass $point): void
{
    unset($point->dataSource, $point->createTime, $point->updateTime);
    foreach (get_object_vars($point) as $key => $value) {
        if ($value instanceof stdClass && get_object_vars($value) === []) {
            unset($point->{$key});
        }
    }
}

/** Apply reference-compatible simplification to list, rollup, or single-point payloads. */
function simplifyResponse(stdClass $root): void
{
    foreach (['dataPoints', 'rollupDataPoints'] as $key) {
        if (isset($root->{$key}) && is_array($root->{$key})) {
            foreach ($root->{$key} as $point) {
                if ($point instanceof stdClass) {
                    simplifyPoint($point);
                }
            }
            return;
        }
    }
    simplifyPoint($root);
}

/** Parse an upstream response, add pagination hints, optionally simplify it, and encode it again. */
function shapeApiResponse(string $response, bool $raw): string
{
    $decoded = json_decode($response);
    if (!$decoded instanceof stdClass) {
        return '{"error":"API returned invalid JSON"}';
    }
    if (isset($decoded->nextPageToken)) {
        $decoded->_hint = 'More data available. Pass nextPageToken to fetch the next page.';
    }
    if (!$raw) {
        simplifyResponse($decoded);
    }
    return json_encode($decoded);
}

// ─── Auth / HTTP ─────────────────────────────────────────────────────────────

/** OAuth2 state and curl plumbing shared by API-backed tool handlers. */
final class Auth
{
    public ?string $accessToken = null;
    public int $expiresAt = 0;

    public function __construct(
        private string $clientId,
        private string $clientSecret,
        private string $refreshToken,
    ) {}

    /** Construct OAuth state only when all three Google credential variables are present. */
    public static function fromEnv(): ?self
    {
        $cid = getenv('GOOGLE_CLIENT_ID');
        $csec = getenv('GOOGLE_CLIENT_SECRET');
        $rtok = getenv('GOOGLE_REFRESH_TOKEN');
        if (!$cid || !$csec || !$rtok) {
            return null;
        }
        return new self($cid, $csec, $rtok);
    }

    /** Perform the refresh-token form POST and replace the cached access token. */
    private function refresh(): ?string
    {
        $resp = $this->request('POST', oauthTokenUrl(), [
            'client_id' => $this->clientId,
            'client_secret' => $this->clientSecret,
            'refresh_token' => $this->refreshToken,
            'grant_type' => 'refresh_token',
        ], false);
        if ($resp === null) {
            return null;
        }
        $data = json_decode($resp, true);
        $token = $data['access_token'] ?? null;
        if (!is_string($token)) {
            return null;
        }
        $this->accessToken = $token;
        $this->expiresAt = time() + (int)($data['expires_in'] ?? 3600);
        return $token;
    }

    /** Return the cached access token while it has at least a 60-second safety margin. */
    public function token(): ?string
    {
        if ($this->accessToken !== null && time() + 60 < $this->expiresAt) {
            return $this->accessToken;
        }
        return $this->refresh();
    }

    /** @param array<string,string>|null $fields POST form fields; $json JSON body for API calls */
    private function request(string $method, string $url, ?array $fields = null, bool $apiJson = true): ?string
    {
        $ch = curl_init($url);
        $headers = [];
        if ($apiJson) {
            $headers[] = 'Authorization: Bearer ' . $this->token();
            if ($method !== 'GET') {
                $headers[] = 'Content-Type: application/json';
            }
        } else {
            $headers[] = 'Content-Type: application/x-www-form-urlencoded';
        }
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_TIMEOUT => 30,
            CURLOPT_CUSTOMREQUEST => $method,
        ]);
        if ($fields !== null) {
            curl_setopt($ch, CURLOPT_POSTFIELDS, $apiJson ? json_encode($fields) : http_build_query($fields));
        }
        $body = curl_exec($ch);
        $code = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $err = curl_errno($ch);
        curl_close($ch);
        if ($err || !is_string($body)) {
            return null;
        }
        return $code >= 200 && $code < 300 ? $body : null;
    }

    /** Execute an API call with bounded backoff; uncertain failures replay only idempotent operations. */
    public function apiCall(string $method, string $url, ?string $jsonBody = null, bool $idempotent = true): ?string
    {
        $delays = [500_000, 1_500_000, 4_000_000]; // microseconds
        for ($attempt = 0; $attempt <= RETRY_COUNT; $attempt++) {
            if ($this->token() === null) {
                if ($attempt < RETRY_COUNT) {
                    usleep($delays[$attempt] + random_int(0, $delays[$attempt]));
                    continue;
                }
                return null;
            }

            $ch = curl_init($url);
            $headers = ['Authorization: Bearer ' . $this->accessToken];
            if ($jsonBody !== null) {
                $headers[] = 'Content-Type: application/json';
            }
            $retryAfterSeconds = 0;
            curl_setopt_array($ch, [
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_HTTPHEADER => $headers,
                CURLOPT_TIMEOUT => 30,
                CURLOPT_CUSTOMREQUEST => $method,
                CURLOPT_HEADERFUNCTION => static function ($curl, string $header) use (&$retryAfterSeconds): int {
                    if (stripos($header, 'retry-after:') === 0) {
                        $retryAfterSeconds = max(0, min(30, (int)trim(substr($header, strlen('retry-after:')))));
                    }
                    return strlen($header);
                },
            ]);
            if ($jsonBody !== null) {
                curl_setopt($ch, CURLOPT_POSTFIELDS, $jsonBody);
            }
            $body = curl_exec($ch);
            $code = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
            $err = curl_errno($ch);
            curl_close($ch);

            if ($err || !is_string($body)) {
                if (!$idempotent) {
                    return null;
                }
                if ($attempt < RETRY_COUNT) {
                    usleep($delays[$attempt] + random_int(0, $delays[$attempt]));
                    continue;
                }
                return null;
            }
            if ($code === 401) {
                $this->accessToken = null;
                $this->expiresAt = 0;
                if ($this->refresh() === null) {
                    return null;
                }
                continue;
            }
            if ($code >= 200 && $code < 300) {
                return $body;
            }
            if (!$idempotent) {
                return null;
            }
            if (($code === 429 || $code >= 500) && $attempt < RETRY_COUNT) {
                usleep(max($delays[$attempt] + random_int(0, $delays[$attempt]), $retryAfterSeconds * 1_000_000));
                continue;
            }
            return null;
        }
        return null;
    }
}

// ─── Tool handlers ───────────────────────────────────────────────────────────

/** Serialize the complete in-process 50-type registry in the reference response shape. */
function handleListDataTypes(): string
{
    $types = [];
    foreach (DATA_TYPES as [$id, $cat, $tf, $listable, $rollup, $dr, $writable, $cap, $days, $desc]) {
        $types[] = [
            'id' => $id,
            'filter_name' => filterName($id),
            'category' => $cat,
            'listable' => $listable,
            'rollup' => $rollup,
            'daily_rollup' => $dr,
            'writable' => $writable,
            'time_field' => $tf,
            'page_cap' => $cap,
            'rollup_range_days' => $days,
            'description' => $desc,
        ];
    }
    return json_encode(['count' => count(DATA_TYPES), 'total' => count(DATA_TYPES), 'data_types' => $types]);
}

/** Serialize one registry row and expose the canonical filter field when one exists. */
function handleDescribeDataType(string $typeId): string
{
    foreach (DATA_TYPES as [$id, $cat, $tf, $listable, $rollup, $dr, $writable, $cap, $days, $desc]) {
        if ($id === $typeId) {
            $out = [
                'id' => $id,
                'filter_name' => filterName($id),
                'category' => $cat,
                'listable' => $listable,
                'rollup' => $rollup,
                'daily_rollup' => $dr,
                'writable' => $writable,
                'time_field' => $tf,
                'page_cap' => $cap,
                'rollup_range_days' => $days,
                'description' => $desc,
            ];
            $suffix = timeFieldSuffix($tf);
            if ($suffix !== '') {
                $out['filter_field'] = filterName($id) . '.' . $suffix;
            }
            return json_encode($out);
        }
    }
    return '{"error":"Unknown data type. Use list_data_types."}';
}

/** Small API GET convenience wrapper shared by profile/settings/device endpoints. */
function apiGet(?Auth $auth, string $path): string
{
    if ($auth === null) {
        return '{"error":"GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN not configured"}';
    }
    return $auth->apiCall('GET', baseUrl() . '/' . $path) ?? '{"error":"API request failed"}';
}

/** Read an optional string argument while ignoring wrong-typed JSON values. */
function getStr(array $args, string $key): ?string
{
    $v = $args[$key] ?? null;
    return is_string($v) ? $v : null;
}

/** Implement list_data_points with safe paths, manual/generated filters, pagination, and shaping. */
function handleListDataPoints(?Auth $auth, array $args): string
{
    $dt = getStr($args, 'data_type');
    if ($dt === null) {
        return '{"error":"Missing data_type"}';
    }
    if (!isSegment($dt)) {
        return '{"error":"Invalid data_type"}';
    }

    $filter = getStr($args, 'filter');
    $startTime = getStr($args, 'start_time');
    if (($filter === null || $filter === '') && $startTime !== null && $startTime !== '') {
        $type = findDataType($dt);
        if ($type !== null) {
            $filter = buildTypeFilter($type, $startTime, getStr($args, 'end_time'));
        }
    }

    $params = [];
    if ($filter !== null && $filter !== '') {
        $params['filter'] = $filter;
    }
    if (isset($args['page_size']) && is_numeric($args['page_size'])) {
        $params['pageSize'] = (string)(int)$args['page_size'];
    }
    $pageToken = getStr($args, 'page_token');
    if ($pageToken !== null && $pageToken !== '') {
        $params['pageToken'] = $pageToken;
    }
    $url = baseForType($dt) . '/dataTypes/' . $dt . '/dataPoints';
    if ($params !== []) {
        $url .= '?' . http_build_query($params, '', '&', PHP_QUERY_RFC3986);
    }
    if ($auth === null) {
        return '{"error":"GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN not configured"}';
    }
    $response = $auth->apiCall('GET', $url);
    if ($response === null) {
        return '{"error":"API request failed"}';
    }
    return shapeApiResponse($response, ($args['raw'] ?? false) === true);
}

/** Implement get_data_point for either a bare safe ID or a full canonical resource name. */
function handleGetDataPoint(?Auth $auth, array $args): string
{
    $dt = getStr($args, 'data_type');
    $id = getStr($args, 'data_point_id');
    if ($dt === null) {
        return '{"error":"Missing data_type"}';
    }
    if ($id === null) {
        return '{"error":"Missing data_point_id"}';
    }
    if (!isSegment($dt) || !isPointId($id)) {
        return '{"error":"Invalid data_type or data_point_id"}';
    }
    if ($auth === null) {
        return '{"error":"GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN not configured"}';
    }
    $path = str_starts_with($id, 'users/') ? $id : "dataTypes/$dt/dataPoints/$id";
    $resourceBase = str_starts_with($id, 'users/') ? rootForType($dt) : baseForType($dt);
    $response = $auth->apiCall('GET', $resourceBase . '/' . $path);
    if ($response === null) {
        return '{"error":"API request failed"}';
    }
    return shapeApiResponse($response, ($args['raw'] ?? false) === true);
}

/** Implement export_exercise_tcx, including the optional partialData query flag. */
function handleExportTcx(?Auth $auth, array $args): string
{
    $id = getStr($args, 'data_point_id');
    if ($id === null) {
        return '{"error":"Missing data_point_id"}';
    }
    if (!isSegment($id)) {
        return '{"error":"Invalid data_point_id"}';
    }
    $partial = ($args['partial_data'] ?? false) === true ? '&partialData=true' : '';
    return apiGet($auth, "dataTypes/exercise/dataPoints/$id:exportExerciseTcx?alt=media" . $partial);
}

/** Mutations require process-level opt-in plus per-call confirmation; dry-run remains safe. */
function writeGateError(array $args): ?string
{
    if (($args['dry_run'] ?? false) === true) {
        return null;
    }
    $enabled = strtolower((string)getenv('GOOGLE_HEALTH_ENABLE_WRITES'));
    if (!in_array($enabled, ['1', 'true', 'yes', 'on'], true)) {
        return '{"error":"write operations are disabled by default; set GOOGLE_HEALTH_ENABLE_WRITES=true to enable them, or use dry_run=true to preview the request"}';
    }
    if (($args['confirm_write'] ?? false) !== true) {
        return '{"error":"write operations require explicit confirmation; call again with confirm_write=true, or use dry_run=true to preview the request"}';
    }
    return null;
}

/** Validate and implement add_weight_sample, including timestamp, utc_offset, and dry_run. */
function handleAddWeight(?Auth $auth, array $args): string
{
    $gateError = writeGateError($args);
    if ($gateError !== null) {
        return $gateError;
    }
    $kg = $args['weight_kg'] ?? null;
    if (!is_int($kg) && !is_float($kg)) {
        return '{"error":"Missing weight_kg"}';
    }
    if ($kg <= 0 || $kg > 500) {
        return '{"error":"weight_kg must be between 0 and 500 kg"}';
    }

    $timestamp = getStr($args, 'timestamp');
    if ($timestamp !== null && $timestamp !== '') {
        if (!validRfc3339($timestamp)) {
            return '{"error":"Invalid timestamp RFC3339"}';
        }
    } else {
        $timestamp = gmdate('Y-m-d\TH:i:s\Z');
    }
    $offset = getStr($args, 'utc_offset') ?: '0s';
    if (!validUtcOffset($offset)) {
        return '{"error":"utc_offset must be a duration string like \\"0s\\", \\"3600s\\", or \\"-10800s\\""}';
    }

    $grams = (int)round($kg * 1000);
    $body = json_encode(['weight' => [
        'sampleTime' => ['physicalTime' => $timestamp, 'utcOffset' => $offset],
        'weightGrams' => $grams,
    ]]);
    $url = baseUrl() . '/dataTypes/weight/dataPoints';
    if (($args['dry_run'] ?? false) === true) {
        return json_encode([
            'dry_run' => true,
            'method' => 'POST',
            'url' => $url,
            'body' => json_decode($body),
        ]);
    }
    if ($auth === null) {
        return '{"error":"GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN not configured"}';
    }
    return $auth->apiCall('POST', $url, $body, false)
        ?? '{"error":"API request failed"}';
}

// ─── Daily summary fan-out ──────────────────────────────────────────────────
// Sequential rather than concurrent in this partial implementation: the response
// contract is identical, while the control flow stays small and auditable.

/** Rollup metric descriptors: [data type, response value field, summary key]. */
const SUMMARY_ROLLUP_SPECS = [
    ['steps', 'steps', 'steps'],
    ['heart-rate', 'heartRate', 'heart_rate'],
    ['active-energy-burned', 'activeEnergyBurned', 'active_calories'],
    ['total-calories', 'totalCalories', 'total_calories'],
    ['distance', 'distance', 'distance'],
    ['active-minutes', 'activeMinutes', 'active_minutes'],
    ['active-zone-minutes', 'activeZoneMinutes', 'active_zone_minutes'],
    ['floors', 'floors', 'floors'],
    ['time-in-heart-rate-zone', 'timeInHeartRateZone', 'time_in_heart_rate_zone'],
    ['calories-in-heart-rate-zone', 'caloriesInHeartRateZone', 'calories_in_heart_rate_zone'],
    ['altitude', 'altitude', 'altitude'],
    ['swim-lengths-data', 'swimLengthsData', 'swim_lengths'],
    ['weight', 'weight', 'weight_rollup'],
    ['body-fat', 'bodyFat', 'body_fat'],
    ['blood-glucose', 'bloodGlucose', 'blood_glucose'],
    ['core-body-temperature', 'coreBodyTemperature', 'core_body_temperature'],
    ['run-vo2-max', 'runVo2Max', 'run_vo2_max'],
    ['sedentary-period', 'sedentaryPeriod', 'sedentary_period'],
    ['nutrition-log', 'nutritionLog', 'nutrition_log'],
    ['hydration-log', 'hydrationLog', 'hydration_log'],
];

/** Daily aggregate descriptors: [data type, filter field, data field, summary key]. */
const SUMMARY_DAILY_SPECS = [
    ['daily-resting-heart-rate', 'daily_resting_heart_rate', 'dailyRestingHeartRate', 'resting_heart_rate'],
    ['daily-heart-rate-variability', 'daily_heart_rate_variability', 'dailyHeartRateVariability', 'heart_rate_variability'],
    ['daily-oxygen-saturation', 'daily_oxygen_saturation', 'dailyOxygenSaturation', 'oxygen_saturation'],
    ['daily-respiratory-rate', 'daily_respiratory_rate', 'dailyRespiratoryRate', 'respiratory_rate'],
    ['daily-sleep-temperature-derivations', 'daily_sleep_temperature_derivations', 'dailySleepTemperatureDerivations', 'sleep_temperature'],
    ['daily-vo2-max', 'daily_vo2_max', 'dailyVo2Max', 'daily_vo2_max'],
    ['daily-heart-rate-zones', 'daily_heart_rate_zones', 'dailyHeartRateZones', 'daily_heart_rate_zones'],
];

/** Raw sample descriptors: [data type, filter field, data field, summary key]. */
const SUMMARY_SAMPLE_SPECS = [
    ['vo2-max', 'vo2_max', 'vo2Max', 'vo2_max'],
    ['heart-rate-variability', 'heart_rate_variability', 'heartRateVariability', 'hrv_sample'],
    ['oxygen-saturation', 'oxygen_saturation', 'oxygenSaturation', 'spo2_sample'],
    ['respiratory-rate-sleep-summary', 'respiratory_rate_sleep_summary', 'respiratoryRateSleepSummary', 'respiratory_rate_sleep'],
];

/** Validate strict YYYY-MM-DD as a real calendar date. */
function validDateOnly(string $date): bool
{
    if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $date, $m)) {
        return false;
    }
    return checkdate((int)$m[2], (int)$m[3], (int)$m[1]);
}

/** Shift a validated date-only string by whole days without timezone-dependent time parts. */
function shiftDate(string $date, int $days): string
{
    $d = new DateTimeImmutable($date . 'T00:00:00Z');
    return $d->modify(($days >= 0 ? '+' : '') . $days . ' days')->format('Y-m-d');
}

/** Google Health date object used in rollup range boundaries. */
function summaryDateObj(string $date): array
{
    [$y, $m, $d] = array_map('intval', explode('-', $date));
    return ['year' => $y, 'month' => $m, 'day' => $d];
}

/** Return a nested value from a decoded associative payload, or null when absent. */
function summaryPath(array $root, string $path): mixed
{
    $cur = $root;
    foreach (explode('/', $path) as $part) {
        if (!is_array($cur) || !array_key_exists($part, $cur)) {
            return null;
        }
        $cur = $cur[$part];
    }
    return $cur;
}

/** Extract a metric field from the first data point in a list response. */
function firstPointField(array $response, string $field): mixed
{
    $points = $response['dataPoints'] ?? null;
    if (!is_array($points) || !isset($points[0]) || !is_array($points[0])) {
        return null;
    }
    return $points[0][$field] ?? null;
}

/** Decode one upstream response into an array, recording a per-metric error on malformed JSON. */
function decodeSummaryResponse(?string $response, string $type, array &$errors): ?array
{
    if ($response === null) {
        $errors[] = $type . ': API request failed';
        return null;
    }
    $decoded = json_decode($response, true);
    if (!is_array($decoded)) {
        $errors[] = $type . ': invalid JSON response';
        return null;
    }
    return $decoded;
}

/**
 * Build the reference-compatible daily summary payload.
 *
 * Missing metrics are omitted; per-metric upstream failures are accumulated in
 * `_errors` so one unavailable data type cannot erase an otherwise useful day.
 */
function buildDailySummary(Auth $auth, string $date): array
{
    $next = shiftDate($date, 1);
    $summary = ['date' => $date];
    $errors = [];

    $rollupBody = json_encode([
        'range' => [
            'start' => ['date' => summaryDateObj($date)],
            'end' => ['date' => summaryDateObj($next)],
        ],
        'windowSizeDays' => 1,
    ]);
    foreach (SUMMARY_ROLLUP_SPECS as [$type, $field, $key]) {
        $url = baseUrl() . '/dataTypes/' . $type . '/dataPoints:dailyRollUp';
        $decoded = decodeSummaryResponse($auth->apiCall('POST', $url, $rollupBody, true), $type, $errors);
        if ($decoded !== null) {
            $value = summaryPath($decoded, 'rollupDataPoints/0/' . $field);
            if ($value !== null) {
                $summary[$key] = $value;
            }
        }
    }

    foreach (SUMMARY_DAILY_SPECS as [$type, $filterField, $dataField, $key]) {
        $filter = $filterField . '.date >= "' . $date . '" AND ' . $filterField . '.date < "' . $next . '"';
        $url = baseUrl() . '/dataTypes/' . $type . '/dataPoints?filter=' . urlencode($filter) . '&pageSize=1';
        $decoded = decodeSummaryResponse($auth->apiCall('GET', $url), $type, $errors);
        if ($decoded !== null) {
            $value = firstPointField($decoded, $dataField);
            if ($value !== null) {
                $summary[$key] = $value;
            }
        }
    }

    foreach (SUMMARY_SAMPLE_SPECS as [$type, $filterField, $dataField, $key]) {
        $filter = $filterField . '.sample_time.civil_time >= "' . $date . '" AND ' . $filterField . '.sample_time.civil_time < "' . $next . '"';
        $url = baseUrl() . '/dataTypes/' . $type . '/dataPoints?filter=' . urlencode($filter) . '&pageSize=1';
        $decoded = decodeSummaryResponse($auth->apiCall('GET', $url), $type, $errors);
        if ($decoded !== null) {
            $value = firstPointField($decoded, $dataField);
            if ($value !== null) {
                $summary[$key] = $value;
            }
        }
    }

    $filter = 'sleep.interval.civil_end_time >= "' . $date . '" AND sleep.interval.civil_end_time < "' . $next . '"';
    $url = baseUrl() . '/dataTypes/sleep/dataPoints?filter=' . urlencode($filter) . '&pageSize=5';
    $decoded = decodeSummaryResponse($auth->apiCall('GET', $url), 'sleep', $errors);
    if ($decoded !== null) {
        $sleeps = [];
        foreach (($decoded['dataPoints'] ?? []) as $point) {
            $sleep = is_array($point) ? ($point['sleep'] ?? null) : null;
            if (!is_array($sleep)) {
                continue;
            }
            $sleeps[] = [
                'start' => summaryPath($sleep, 'interval/startTime'),
                'end' => summaryPath($sleep, 'interval/endTime'),
                'startUtcOffset' => summaryPath($sleep, 'interval/startUtcOffset'),
                'endUtcOffset' => summaryPath($sleep, 'interval/endUtcOffset'),
                'type' => $sleep['type'] ?? null,
                'stages' => $sleep['stages'] ?? null,
                'summary' => $sleep['summary'] ?? null,
                'metadata' => $sleep['metadata'] ?? null,
            ];
        }
        if ($sleeps !== []) {
            $summary['sleep'] = $sleeps;
        }
    }

    $filter = 'exercise.interval.civil_start_time >= "' . $date . '" AND exercise.interval.civil_start_time < "' . $next . '"';
    $url = baseUrl() . '/dataTypes/exercise/dataPoints?filter=' . urlencode($filter) . '&pageSize=25';
    $decoded = decodeSummaryResponse($auth->apiCall('GET', $url), 'exercise', $errors);
    if ($decoded !== null) {
        $exercises = [];
        foreach (($decoded['dataPoints'] ?? []) as $point) {
            $exercise = is_array($point) ? ($point['exercise'] ?? null) : null;
            if (!is_array($exercise)) {
                continue;
            }
            $exercises[] = [
                'type' => $exercise['exerciseType'] ?? null,
                'name' => $exercise['displayName'] ?? null,
                'start' => summaryPath($exercise, 'interval/startTime'),
                'end' => summaryPath($exercise, 'interval/endTime'),
                'startUtcOffset' => summaryPath($exercise, 'interval/startUtcOffset'),
                'endUtcOffset' => summaryPath($exercise, 'interval/endUtcOffset'),
                'duration' => $exercise['activeDuration'] ?? null,
                'metrics' => $exercise['metricsSummary'] ?? null,
                'metadata' => $exercise['exerciseMetadata'] ?? null,
            ];
        }
        if ($exercises !== []) {
            $summary['exercise'] = $exercises;
        }
    }

    $filter = 'activity_level.interval.start_time >= "' . $date . 'T00:00:00Z" AND activity_level.interval.start_time < "' . $next . 'T00:00:00Z"';
    $url = baseUrl() . '/dataTypes/activity-level/dataPoints?filter=' . urlencode($filter) . '&pageSize=50';
    $decoded = decodeSummaryResponse($auth->apiCall('GET', $url), 'activity-level', $errors);
    if ($decoded !== null) {
        $levels = [];
        foreach (($decoded['dataPoints'] ?? []) as $point) {
            if (is_array($point) && array_key_exists('activityLevel', $point)) {
                $levels[] = $point['activityLevel'];
            }
        }
        if ($levels !== []) {
            $summary['activity_levels'] = $levels;
        }
    }

    if ($errors !== []) {
        $summary['_errors'] = $errors;
    }
    return $summary;
}

/** Implement today/yesterday/summary with date validation and explicit credential errors. */
function handleDailySummary(?Auth $auth, string $kind, array $args): string
{
    if ($kind === 'today') {
        $date = date('Y-m-d');
    } elseif ($kind === 'yesterday') {
        $date = date('Y-m-d', time() - 86400);
    } else {
        $date = getStr($args, 'date') ?: date('Y-m-d');
    }
    if (!validDateOnly($date)) {
        return '{"error":"Invalid date format (YYYY-MM-DD)"}';
    }
    if ($auth === null) {
        return '{"error":"GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN not configured"}';
    }
    return json_encode(buildDailySummary($auth, $date));
}

/** Dispatch the implemented 15-tool subset and make unsupported surfaces explicit. */
function dispatchTool(?Auth $auth, string $name, array $args): string
{
    return match ($name) {
        'list_data_types' => handleListDataTypes(),
        'describe_data_type' => ($id = getStr($args, 'data_type')) !== null
            ? handleDescribeDataType($id)
            : '{"error":"Missing data_type"}',
        'list_data_points' => handleListDataPoints($auth, $args),
        'get_data_point' => handleGetDataPoint($auth, $args),
        'get_profile' => apiGet($auth, 'profile'),
        'get_settings' => apiGet($auth, 'settings'),
        'get_identity' => apiGet($auth, 'identity'),
        'list_paired_devices' => apiGet($auth, 'pairedDevices'),
        'get_irn_profile' => apiGet($auth, 'irnProfile'),
        'clear_cache' => '{"success":true,"message":"Cache cleared"}',
        'add_weight_sample' => handleAddWeight($auth, $args),
        'export_exercise_tcx' => handleExportTcx($auth, $args),
        'today' => handleDailySummary($auth, 'today', $args),
        'yesterday' => handleDailySummary($auth, 'yesterday', $args),
        'summary' => handleDailySummary($auth, 'summary', $args),
        default => json_encode(['error' => "Unknown tool: $name"]),
    };
}

// ─── MCP resource/prompt constructors ───────────────────────────────────────

/** Read one advertised health resource, delegating summary to the partial summary tool. */
function resourceReadResult(?Auth $auth, string $uri): ?string
{
    $text = null;
    if ($uri === 'health://profile') {
        $text = apiGet($auth, 'profile');
    } elseif ($uri === 'health://settings') {
        $text = apiGet($auth, 'settings');
    } elseif ($uri === 'health://devices') {
        $text = apiGet($auth, 'pairedDevices');
    } elseif (str_starts_with($uri, 'health://summary/')) {
        $text = dispatchTool($auth, 'summary', ['date' => substr($uri, strlen('health://summary/'))]);
    } else {
        return null;
    }
    return json_encode(['contents' => [[
        'uri' => $uri,
        'mimeType' => 'application/json',
        'text' => $text,
    ]]]);
}

/** Render one static prompt template with the same defaults as the reference implementations. */
function promptGetResult(string $name, array $args): ?string
{
    if ($name === 'health_weekly_review') {
        $template = PROMPT_WEEKLY_REVIEW;
        $token = '{{end_date}}';
        $value = getStr($args, 'end_date') ?: 'today';
    } elseif ($name === 'sleep_quality_analysis') {
        $template = PROMPT_SLEEP_QUALITY;
        $token = '{{days}}';
        $value = getStr($args, 'days') ?: '7';
    } elseif ($name === 'workout_summary') {
        $template = PROMPT_WORKOUT_SUMMARY;
        $token = '{{days}}';
        $value = getStr($args, 'days') ?: '7';
    } else {
        return null;
    }
    return json_encode([
        'description' => 'Health analysis prompt: ' . $name,
        'messages' => [[
            'role' => 'user',
            'content' => ['type' => 'text', 'text' => str_replace($token, $value, $template)],
        ]],
    ]);
}

// ─── MCP JSON-RPC dispatch ──────────────────────────────────────────────────

/* Build the full JSON-RPC response line for `$line`; null for notifications.
 * Result JSON is emitted verbatim — a decode/re-encode would turn {} into []. */
/** Build one JSON-RPC response line; notifications intentionally return null. */
function buildResponse(?Auth $auth, string $line): ?string
{
    $req = json_decode($line, true);
    if (!is_array($req)) {
        return '{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}';
    }
    $idJson = json_encode($req['id'] ?? null);
    $method = $req['method'] ?? null;
    if (!is_string($method)) {
        return '{"jsonrpc":"2.0","id":' . $idJson . ',"error":{"code":-32600,"message":"Missing method"}}';
    }
    $params = is_array($req['params'] ?? null) ? $req['params'] : [];

    switch ($method) {
        case 'initialize':
            $result = json_encode([
                'protocolVersion' => PROTOCOL_VERSION,
                'capabilities' => ['tools' => new stdClass(), 'resources' => new stdClass(), 'prompts' => new stdClass()],
                'serverInfo' => ['name' => 'google-health-mcp', 'version' => VERSION],
            ]);
            break;
        case 'notifications/initialized':
            return null;
        case 'tools/list':
            $tools = [];
            foreach (TOOL_METADATA as $tool) {
                $entry = [
                    'name' => $tool['name'],
                    'title' => $tool['title'],
                    'description' => $tool['description'],
                    // Decode as objects so empty schema objects remain {} rather than [].
                    'inputSchema' => json_decode($tool['input_schema_json']),
                ];
                if ($tool['annotations_json'] !== null) {
                    $entry['annotations'] = json_decode($tool['annotations_json']);
                }
                $tools[] = $entry;
            }
            $result = json_encode(['tools' => $tools]);
            break;
        case 'resources/list':
            $result = RESOURCES_LIST_JSON;
            break;
        case 'resources/templates/list':
            $result = RESOURCE_TEMPLATES_LIST_JSON;
            break;
        case 'resources/read':
            $uri = $params['uri'] ?? null;
            $resource = is_string($uri) ? resourceReadResult($auth, $uri) : null;
            if ($resource === null) {
                return '{"jsonrpc":"2.0","id":' . $idJson . ',"error":{"code":-32602,"message":"Unknown resource URI"}}';
            }
            $result = $resource;
            break;
        case 'prompts/list':
            $result = PROMPTS_LIST_JSON;
            break;
        case 'prompts/get':
            $promptName = $params['name'] ?? null;
            $promptArgs = is_array($params['arguments'] ?? null) ? $params['arguments'] : [];
            $prompt = is_string($promptName) ? promptGetResult($promptName, $promptArgs) : null;
            if ($prompt === null) {
                return '{"jsonrpc":"2.0","id":' . $idJson . ',"error":{"code":-32602,"message":"Unknown prompt"}}';
            }
            $result = $prompt;
            break;
        case 'tools/call':
            $toolName = $params['name'] ?? '';
            $toolArgs = is_array($params['arguments'] ?? null) ? $params['arguments'] : [];
            $out = dispatchTool($auth, is_string($toolName) ? $toolName : '', $toolArgs);
            $call = ['content' => [['type' => 'text', 'text' => $out]]];
            $decoded = json_decode($out, true);
            if (is_array($decoded) && str_starts_with(ltrim($out), '{')) {
                if (array_key_exists('error', $decoded)) {
                    $call['isError'] = true;
                }
                // Object payloads are also structuredContent, matching full implementations.
                $call['structuredContent'] = $decoded;
            }
            $result = json_encode($call);
            break;
        default:
            return '{"jsonrpc":"2.0","id":' . $idJson . ',"error":{"code":-32601,"message":"Method not found"}}';
    }
    return '{"jsonrpc":"2.0","id":' . $idJson . ',"result":' . $result . '}';
}

// ─── Minimal HTTP transport: POST /mcp, Bearer MCP_API_KEY auth ─────────────
// Single-threaded, one request per connection. No SSE/sessions — partial impl.

/** Write one complete HTTP response on a connection that closes immediately afterward. */
function httpReply($conn, int $code, string $status, string $body = ''): void
{
    fwrite($conn, "HTTP/1.1 $code $status\r\nContent-Type: application/json\r\n" .
        'Content-Length: ' . strlen($body) . "\r\nConnection: close\r\n\r\n" . $body);
}

/** Strip RFC3986 port decoration while preserving IPv6 literals in brackets. */
function hostOnly(string $value): string
{
    $value = trim($value);
    if ($value === '') {
        return '';
    }
    if ($value[0] === '[') {
        $close = strpos($value, ']');
        if ($close === false) {
            return '';
        }
        return substr($value, 1, $close - 1);
    }
    if (substr_count($value, ':') === 1) {
        return substr($value, 0, strpos($value, ':'));
    }
    return $value;
}

/** Enforce loopback/configured/public Host values as a DNS-rebinding mitigation. */
function hostAllowed(string $req, string $configuredHost): bool
{
    if (!preg_match('/\nHost:\s*([^\r\n]+)/i', $req, $m)) {
        return false;
    }
    $host = strtolower(hostOnly($m[1]));
    if ($host === '') {
        return false;
    }
    $allowed = $host === strtolower(hostOnly($configuredHost)) || $host === 'localhost' || $host === '127.0.0.1' || $host === '::1';
    $publicHost = getenv('PUBLIC_HOST');
    if (!$allowed && is_string($publicHost) && $publicHost !== '') {
        $allowed = $host === strtolower(hostOnly($publicHost));
    }
    return $allowed;
}

/** Serve the deliberately small POST-per-connection HTTP transport. */
function serveHttp(?Auth $auth, string $host, int $port, string $apiKey): int
{
    $srv = @stream_socket_server("tcp://$host:$port", $errno, $errstr);
    if ($srv === false) {
        fwrite(STDERR, "bind/listen failed: $errstr\n");
        return 1;
    }
    fwrite(STDERR, "google-health-mcp (PHP) — HTTP mode on $host:$port/mcp\n");

    while (($conn = @stream_socket_accept($srv, -1)) !== false) {
        $req = '';
        $bodyStart = 0;
        $wantBody = 0;
        $headersDone = false;
        while (strlen($req) < 1024 * 1024) {
            if (!$headersDone && ($pos = strpos($req, "\r\n\r\n")) !== false) {
                $headersDone = true;
                $bodyStart = $pos + 4;
                if (preg_match('/\nContent-Length:\s*(\d+)/i', substr($req, 0, $pos), $m)) {
                    $wantBody = (int)$m[1];
                }
            }
            if ($headersDone && strlen($req) - $bodyStart >= $wantBody) {
                break;
            }
            $chunk = fread($conn, 65536);
            if ($chunk === false || $chunk === '') {
                break;
            }
            $req .= $chunk;
        }

        if (!preg_match('/^(\S+)\s+(\S+)/', $req, $m)) {
            fclose($conn);
            continue;
        }
        [, $method, $path] = $m;
        if (!hostAllowed($req, $host)) {
            httpReply($conn, 421, 'Misdirected Request', '{"error":"Invalid Host header"}');
            fclose($conn);
            continue;
        }
        if ($path === '/health') {
            if ($method === 'GET') {
                httpReply($conn, 200, 'OK', '{"status":"ok"}');
            } else {
                httpReply($conn, 405, 'Method Not Allowed', '{"error":"GET only"}');
            }
            fclose($conn);
            continue;
        }
        if ($method !== 'POST') {
            httpReply($conn, 405, 'Method Not Allowed', '{"error":"POST only"}');
            fclose($conn);
            continue;
        }
        if ($path !== '/mcp' && $path !== '/') {
            httpReply($conn, 404, 'Not Found', '{"error":"not found"}');
            fclose($conn);
            continue;
        }
        $provided = null;
        if (preg_match('/\nAuthorization:\s*Bearer\s+([^\r\n]+)/i', $req, $am)) {
            $provided = rtrim($am[1]);
        }
        if ($provided === null || !hash_equals($apiKey, $provided)) {
            httpReply($conn, 401, 'Unauthorized', '{"error":"unauthorized"}');
            fclose($conn);
            continue;
        }

        $body = $headersDone ? substr($req, $bodyStart) : '';
        $resp = buildResponse($auth, $body);
        if ($resp === null) {
            httpReply($conn, 202, 'Accepted');
        } else {
            httpReply($conn, 200, 'OK', $resp);
        }
        fclose($conn);
    }
    return 0;
}

// ─── Main ───────────────────────────────────────────────────────────────────

$auth = Auth::fromEnv();
if ($auth === null) {
    fwrite(STDERR, "Warning: GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN not set. API tools will not work.\n");
}
if (in_array('--http', $argv ?? [], true)) {
    $apiKey = getenv('MCP_API_KEY');
    if (!$apiKey) {
        fwrite(STDERR, "MCP_API_KEY env var required for --http mode\n");
        exit(1);
    }
    $host = getenv('HOST') ?: '127.0.0.1';
    $port = (int)(getenv('PORT') ?: 3000);
    exit(serveHttp($auth, $host, $port > 0 ? $port : 3000, $apiKey));
}

fwrite(STDERR, 'google-health-mcp (PHP) — stdio mode, ' . count(DATA_TYPES) . ' types, ' . count(TOOL_METADATA) . " tools\n");

while (($line = fgets(STDIN)) !== false) {
    $line = rtrim($line, "\r\n");
    if ($line === '') {
        continue;
    }
    $resp = buildResponse($auth, $line);
    if ($resp !== null) {
        fwrite(STDOUT, $resp . "\n");
        fflush(STDOUT);
    }
}
