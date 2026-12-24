// Command ansvisor_export exports AI visibility data for one brand from the
// Ansvisor Public Metrics API to CSV.
//
// It writes two files into -out-dir:
//
//	visibility-trend.csv    one row per day   (GET /api/v1/visibility-trend)
//	prompt-performance.csv  one row per prompt (GET /api/v1/prompt-performance)
//
// Standard library only: Go 1.22 or newer, no go get.
//
//	export ANSVISOR_API_KEY=ans_...
//	go run .                                   # list your brands and their ids
//	go run . -brand-id <uuid> -from 2026-12-01 -to 2026-12-07 -out-dir out
//
// Environment:
//
//	ANSVISOR_API_KEY    required, your API key (starts with ans_)
//	ANSVISOR_BASE_URL   optional, default https://app.ansvisor.com
package main

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const (
	defaultBaseURL = "https://app.ansvisor.com"
	// The prompt-performance endpoint returns at most 100 prompts and has no paging.
	promptLimit = 100
	dayLayout   = "2006-01-02"
)

var trendColumns = []string{
	"date",
	"ai_visibility_score",
	"result_count",
	"total_mentions",
	"total_citations",
	"avg_competitor_score",
}

var promptColumns = []string{
	"prompt_id",
	"prompt_text",
	"topic_name",
	"result_count",
	"avg_visibility",
	"total_mentions",
	"total_citations",
	"avg_competitor_score",
}

// exportError is a problem the user can fix; its message is printed as is.
type exportError struct{ msg string }

func (e *exportError) Error() string { return e.msg }

func problemf(format string, args ...any) error {
	return &exportError{msg: fmt.Sprintf(format, args...)}
}

// client calls the Metrics API. httpClient is replaceable in tests.
type client struct {
	baseURL    string
	apiKey     string
	httpClient *http.Client
}

// get calls one endpoint and returns the parsed JSON object.
func (c *client) get(path string, params url.Values) (map[string]any, error) {
	endpoint := c.baseURL + "/api/v1/" + path
	if len(params) > 0 {
		endpoint += "?" + params.Encode()
	}
	req, err := http.NewRequest(http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, problemf("bad URL %q: %v. Check ANSVISOR_BASE_URL.", c.baseURL, err)
	}
	req.Header.Set("Authorization", "Bearer "+c.apiKey)
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, problemf("cannot reach %s: %v. Check ANSVISOR_BASE_URL.", c.baseURL, err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 64<<20))
	if err != nil {
		return nil, problemf("reading %s failed: %v", path, err)
	}

	switch {
	case resp.StatusCode == http.StatusUnauthorized:
		return nil, problemf("401 Unauthorized: the API key was rejected. Check ANSVISOR_API_KEY, " +
			"or create a new key under Settings → MCP & API Keys.")
	case resp.StatusCode >= 500:
		return nil, problemf("%s from %s: Ansvisor failed to answer. "+
			"Try again later, or check the server logs.", resp.Status, path)
	case resp.StatusCode >= 400:
		suffix := ""
		if detail := errorDetail(body); detail != "" {
			suffix = " (" + detail + ")"
		}
		return nil, problemf("%s from %s%s", resp.Status, path, suffix)
	}

	var out map[string]any
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.UseNumber()
	if err := dec.Decode(&out); err != nil {
		return nil, problemf("%s did not return JSON. Check ANSVISOR_BASE_URL.", path)
	}
	return out, nil
}

// errorDetail returns the "error" field of an API error body, if there is one.
func errorDetail(body []byte) string {
	var payload struct {
		Error string `json:"error"`
	}
	if json.Unmarshal(body, &payload) != nil {
		return ""
	}
	return payload.Error
}

// records returns the JSON objects under key, skipping anything else.
func records(obj map[string]any, key string) []map[string]any {
	items, _ := obj[key].([]any)
	var out []map[string]any
	for _, item := range items {
		if m, ok := item.(map[string]any); ok {
			out = append(out, m)
		}
	}
	return out
}

// options are the parsed command-line flags.
type options struct {
	brandID string
	from    time.Time
	to      time.Time
	outDir  string
}

func parseDay(value string) (time.Time, error) {
	day, err := time.Parse(dayLayout, value)
	if err != nil {
		return time.Time{}, problemf("use a date as YYYY-MM-DD, for example 2026-12-01")
	}
	return day, nil
}

// parseOptions reads the flags and fills in the default dates (UTC).
func parseOptions(args []string, stderr io.Writer) (options, error) {
	fs := flag.NewFlagSet("ansvisor_export", flag.ContinueOnError)
	fs.SetOutput(stderr)
	brandID := fs.String("brand-id", "", "the brand's id (UUID) from the brand list. Leave out to list your brands.")
	from := fs.String("from", "", "first day to export, inclusive, YYYY-MM-DD (UTC). Default: 29 days before -to.")
	to := fs.String("to", "", "last day to export, inclusive, YYYY-MM-DD (UTC). Default: yesterday (UTC).")
	outDir := fs.String("out-dir", ".", "folder for visibility-trend.csv and prompt-performance.csv.")
	if err := fs.Parse(args); err != nil {
		return options{}, err
	}

	opts := options{brandID: *brandID, outDir: *outDir}
	yesterday := time.Now().UTC().Truncate(24*time.Hour).AddDate(0, 0, -1)

	var err error
	opts.to = yesterday
	if *to != "" {
		if opts.to, err = parseDay(*to); err != nil {
			return options{}, err
		}
	}
	opts.from = opts.to.AddDate(0, 0, -29)
	if *from != "" {
		if opts.from, err = parseDay(*from); err != nil {
			return options{}, err
		}
	}
	if opts.from.After(opts.to) {
		return options{}, problemf("-from must not be after -to")
	}
	return opts, nil
}

// listBrands writes each brand's id, name and slug.
func listBrands(c *client, out io.Writer) error {
	obj, err := c.get("brands", nil)
	if err != nil {
		return err
	}
	brands := records(obj, "brands")
	if len(brands) == 0 {
		fmt.Fprintln(out, "No brands in this organization.")
		return nil
	}
	fmt.Fprintln(out, "Pass one of these ids as -brand-id:")
	for _, brand := range brands {
		fmt.Fprintf(out, "  %s  %s  (%s)\n", cell(brand["id"]), cell(brand["name"]), cell(brand["slug"]))
	}
	return nil
}

// exportBrand writes both CSV files and reports how many rows each has.
func exportBrand(c *client, opts options, out io.Writer) error {
	if err := os.MkdirAll(opts.outDir, 0o755); err != nil {
		return problemf("cannot create %s: %v", opts.outDir, err)
	}
	params := func(extra url.Values) url.Values {
		v := url.Values{}
		v.Set("brand_id", opts.brandID)
		v.Set("date_from", opts.from.Format(dayLayout))
		v.Set("date_to", opts.to.Format(dayLayout))
		for key, values := range extra {
			v[key] = values
		}
		return v
	}

	trend, err := c.get("visibility-trend", params(url.Values{"granularity": {"day"}}))
	if err != nil {
		return err
	}
	trendPath := filepath.Join(opts.outDir, "visibility-trend.csv")
	trendRows := records(trend, "buckets")
	if err := writeCSV(trendPath, trendColumns, trendRows); err != nil {
		return err
	}

	prompts, err := c.get("prompt-performance", params(url.Values{
		"sort_by": {"visibility"},
		"order":   {"desc"},
		"limit":   {strconv.Itoa(promptLimit)},
	}))
	if err != nil {
		return err
	}
	promptPath := filepath.Join(opts.outDir, "prompt-performance.csv")
	promptRows := records(prompts, "prompts")
	if err := writeCSV(promptPath, promptColumns, promptRows); err != nil {
		return err
	}

	fmt.Fprintf(out, "Wrote %d row(s) to %s\n", len(trendRows), trendPath)
	fmt.Fprintf(out, "Wrote %d row(s) to %s\n", len(promptRows), promptPath)
	return nil
}

// writeCSV writes a header row and one line per record, taking only the named columns.
func writeCSV(path string, columns []string, rows []map[string]any) error {
	file, err := os.Create(path)
	if err != nil {
		return problemf("cannot write %s: %v", path, err)
	}
	w := csv.NewWriter(file)
	if err := w.Write(columns); err != nil {
		file.Close()
		return err
	}
	for _, row := range rows {
		line := make([]string, len(columns))
		for i, column := range columns {
			line[i] = cell(row[column])
		}
		if err := w.Write(line); err != nil {
			file.Close()
			return err
		}
	}
	w.Flush()
	if err := w.Error(); err != nil {
		file.Close()
		return err
	}
	return file.Close()
}

// cell formats one JSON value for a CSV field. Missing values become empty.
func cell(v any) string {
	switch t := v.(type) {
	case nil:
		return ""
	case json.Number:
		return t.String()
	case string:
		return t
	case bool:
		return strconv.FormatBool(t)
	default:
		return fmt.Sprint(t)
	}
}

// run does the work of main and returns the exit code. It is separate so the tests can call it.
func run(args []string, httpClient *http.Client, stdout, stderr io.Writer) int {
	opts, err := parseOptions(args, stderr)
	if errors.Is(err, flag.ErrHelp) {
		return 0
	}
	if err != nil {
		fmt.Fprintf(stderr, "error: %v\n", err)
		return 2
	}

	apiKey := strings.TrimSpace(os.Getenv("ANSVISOR_API_KEY"))
	if apiKey == "" {
		fmt.Fprintln(stderr, "ANSVISOR_API_KEY is not set. Create a key under Settings → MCP & API Keys, "+
			"then export it, for example: export ANSVISOR_API_KEY=ans_...")
		return 1
	}
	baseURL := strings.TrimRight(os.Getenv("ANSVISOR_BASE_URL"), "/")
	if baseURL == "" {
		baseURL = defaultBaseURL
	}
	c := &client{baseURL: baseURL, apiKey: apiKey, httpClient: httpClient}

	if opts.brandID == "" {
		err = listBrands(c, stdout)
	} else {
		err = exportBrand(c, opts, stdout)
	}
	if err != nil {
		fmt.Fprintf(stderr, "error: %v\n", err)
		return 1
	}
	return 0
}

func main() {
	httpClient := &http.Client{Timeout: 60 * time.Second}
	os.Exit(run(os.Args[1:], httpClient, os.Stdout, os.Stderr))
}
