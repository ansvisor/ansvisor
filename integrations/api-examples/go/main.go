// Command ansvisor-export exports AI visibility data for one brand from the
// Ansvisor Public Metrics API to CSV.
//
// It writes two files into -out-dir:
//
//	visibility-trend.csv    one row per day    (GET /api/v1/visibility-trend)
//	prompt-performance.csv  one row per prompt (GET /api/v1/prompt-performance)
//
// Standard library only: Go 1.22 or newer, no third-party modules.
//
//	export ANSVISOR_API_KEY=ans_...
//	go run .                                     # list your brands and their ids
//	go run . -brand-id <uuid> -from 2026-12-01 -to 2026-12-07 -out-dir out
//
// Environment:
//
//	ANSVISOR_API_KEY    required, your API key (starts with ans_)
//	ANSVISOR_BASE_URL   optional, default https://app.ansvisor.com
package main

import (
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
	requestTimeout = 60 * time.Second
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

// exportError is a problem the user can fix. Its message is printed as is.
type exportError struct{ msg string }

func (e *exportError) Error() string { return e.msg }

func newExportError(format string, args ...any) error {
	return &exportError{msg: fmt.Sprintf(format, args...)}
}

type options struct {
	brandID string
	from    time.Time
	to      time.Time
	outDir  string
}

type client struct {
	baseURL string
	apiKey  string
	http    *http.Client
}

func main() {
	os.Exit(run(os.Args[1:], os.Getenv, os.Stdout, os.Stderr, time.Now()))
}

// run is the whole program. It returns the exit code: 0 on success, 1 on an
// API or setup problem, 2 on a bad flag.
func run(args []string, getenv func(string) string, stdout, stderr io.Writer, now time.Time) int {
	opts, err := parseFlags(args, stderr, now)
	if err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	apiKey := strings.TrimSpace(getenv("ANSVISOR_API_KEY"))
	if apiKey == "" {
		fmt.Fprintln(stderr, "ANSVISOR_API_KEY is not set. Create a key under Settings → MCP & API Keys, "+
			"then export it, for example: export ANSVISOR_API_KEY=ans_...")
		return 1
	}
	baseURL := strings.TrimRight(getenv("ANSVISOR_BASE_URL"), "/")
	if baseURL == "" {
		baseURL = defaultBaseURL
	}
	c := &client{baseURL: baseURL, apiKey: apiKey, http: &http.Client{Timeout: requestTimeout}}

	if opts.brandID == "" {
		err = listBrands(c, stdout)
	} else {
		err = export(c, opts, stdout)
	}
	if err != nil {
		fmt.Fprintf(stderr, "error: %v\n", err)
		return 1
	}
	return 0
}

func parseFlags(args []string, stderr io.Writer, now time.Time) (options, error) {
	fs := flag.NewFlagSet("ansvisor-export", flag.ContinueOnError)
	fs.SetOutput(stderr)
	fs.Usage = func() {
		fmt.Fprintln(stderr, "Export Ansvisor AI visibility data (visibility trend and prompt performance) to CSV.")
		fmt.Fprintln(stderr, "Run without -brand-id to list your brands and their ids.")
		fmt.Fprintln(stderr)
		fs.PrintDefaults()
	}
	brandID := fs.String("brand-id", "", "the brand's id (UUID) from the brand list. Leave out to list your brands.")
	from := fs.String("from", "", "first day to export, inclusive, YYYY-MM-DD (UTC). Default: 29 days before -to.")
	to := fs.String("to", "", "last day to export, inclusive, YYYY-MM-DD (UTC). Default: yesterday (UTC).")
	outDir := fs.String("out-dir", ".", "folder for visibility-trend.csv and prompt-performance.csv.")
	if err := fs.Parse(args); err != nil {
		return options{}, err
	}

	opts := options{brandID: strings.TrimSpace(*brandID), outDir: *outDir}
	today := time.Date(now.UTC().Year(), now.UTC().Month(), now.UTC().Day(), 0, 0, 0, 0, time.UTC)
	opts.to = today.AddDate(0, 0, -1)
	if *to != "" {
		day, err := parseDay("-to", *to, stderr)
		if err != nil {
			return options{}, err
		}
		opts.to = day
	}
	opts.from = opts.to.AddDate(0, 0, -29)
	if *from != "" {
		day, err := parseDay("-from", *from, stderr)
		if err != nil {
			return options{}, err
		}
		opts.from = day
	}
	if opts.from.After(opts.to) {
		fmt.Fprintln(stderr, "-from must not be after -to")
		return options{}, errors.New("bad date range")
	}
	return opts, nil
}

func parseDay(name, value string, stderr io.Writer) (time.Time, error) {
	day, err := time.Parse(dayLayout, value)
	if err != nil {
		fmt.Fprintf(stderr, "%s: use a date as YYYY-MM-DD, for example 2026-12-01\n", name)
		return time.Time{}, err
	}
	return day, nil
}

// get calls one endpoint and decodes the JSON body into target.
func (c *client) get(path string, params url.Values, target any) error {
	endpoint := c.baseURL + "/api/v1/" + path
	if len(params) > 0 {
		endpoint += "?" + params.Encode()
	}
	req, err := http.NewRequest(http.MethodGet, endpoint, nil)
	if err != nil {
		return newExportError("cannot build a request for %s: %v. Check ANSVISOR_BASE_URL.", c.baseURL, err)
	}
	req.Header.Set("Authorization", "Bearer "+c.apiKey)
	req.Header.Set("Accept", "application/json")

	resp, err := c.http.Do(req)
	if err != nil {
		return newExportError("cannot reach %s: %v. Check ANSVISOR_BASE_URL.", c.baseURL, err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return newExportError("cannot read the answer from %s: %v", path, err)
	}

	switch {
	case resp.StatusCode == http.StatusUnauthorized:
		return newExportError("401 Unauthorized: the API key was rejected. Check ANSVISOR_API_KEY, " +
			"or create a new key under Settings → MCP & API Keys.")
	case resp.StatusCode >= 500:
		return newExportError("%d server error from %s: Ansvisor failed to answer. "+
			"Try again later, or check the server logs.", resp.StatusCode, path)
	case resp.StatusCode >= 400:
		var problem struct {
			Error string `json:"error"`
		}
		suffix := ""
		if json.Unmarshal(body, &problem) == nil && problem.Error != "" {
			suffix = " (" + problem.Error + ")"
		}
		return newExportError("%d %s from %s%s", resp.StatusCode, http.StatusText(resp.StatusCode), path, suffix)
	}

	decoder := json.NewDecoder(strings.NewReader(string(body)))
	// Keep numbers exactly as the API sent them, so 21.4 is written as 21.4.
	decoder.UseNumber()
	if err := decoder.Decode(target); err != nil {
		return newExportError("%s did not return JSON. Check ANSVISOR_BASE_URL.", path)
	}
	return nil
}

func listBrands(c *client, stdout io.Writer) error {
	var answer struct {
		Brands []map[string]any `json:"brands"`
	}
	if err := c.get("brands", nil, &answer); err != nil {
		return err
	}
	if len(answer.Brands) == 0 {
		fmt.Fprintln(stdout, "No brands in this organization.")
		return nil
	}
	fmt.Fprintln(stdout, "Pass one of these ids as -brand-id:")
	for _, brand := range answer.Brands {
		fmt.Fprintf(stdout, "  %s  %s  (%s)\n", cell(brand["id"]), cell(brand["name"]), cell(brand["slug"]))
	}
	return nil
}

func export(c *client, opts options, stdout io.Writer) error {
	params := func() url.Values {
		return url.Values{
			"brand_id":  {opts.brandID},
			"date_from": {opts.from.Format(dayLayout)},
			"date_to":   {opts.to.Format(dayLayout)},
		}
	}
	if err := os.MkdirAll(opts.outDir, 0o755); err != nil {
		return newExportError("cannot create %s: %v", opts.outDir, err)
	}

	var trend struct {
		Buckets []map[string]any `json:"buckets"`
	}
	trendParams := params()
	trendParams.Set("granularity", "day")
	if err := c.get("visibility-trend", trendParams, &trend); err != nil {
		return err
	}
	trendPath := filepath.Join(opts.outDir, "visibility-trend.csv")
	if err := writeCSV(trendPath, trendColumns, trend.Buckets); err != nil {
		return err
	}

	var prompts struct {
		Prompts []map[string]any `json:"prompts"`
	}
	promptParams := params()
	promptParams.Set("sort_by", "visibility")
	promptParams.Set("order", "desc")
	promptParams.Set("limit", strconv.Itoa(promptLimit))
	if err := c.get("prompt-performance", promptParams, &prompts); err != nil {
		return err
	}
	promptsPath := filepath.Join(opts.outDir, "prompt-performance.csv")
	if err := writeCSV(promptsPath, promptColumns, prompts.Prompts); err != nil {
		return err
	}

	fmt.Fprintf(stdout, "Wrote %d row(s) to %s\n", len(trend.Buckets), trendPath)
	fmt.Fprintf(stdout, "Wrote %d row(s) to %s\n", len(prompts.Prompts), promptsPath)
	return nil
}

func writeCSV(path string, columns []string, rows []map[string]any) error {
	file, err := os.Create(path)
	if err != nil {
		return newExportError("cannot write %s: %v", path, err)
	}
	defer file.Close()

	writer := csv.NewWriter(file)
	if err := writer.Write(columns); err != nil {
		return newExportError("cannot write %s: %v", path, err)
	}
	for _, row := range rows {
		record := make([]string, len(columns))
		for i, column := range columns {
			record[i] = cell(row[column])
		}
		if err := writer.Write(record); err != nil {
			return newExportError("cannot write %s: %v", path, err)
		}
	}
	writer.Flush()
	if err := writer.Error(); err != nil {
		return newExportError("cannot write %s: %v", path, err)
	}
	return nil
}

// cell turns one JSON value into CSV text. A missing value or null is empty.
func cell(value any) string {
	switch v := value.(type) {
	case nil:
		return ""
	case string:
		return v
	case json.Number:
		return v.String()
	case bool:
		return strconv.FormatBool(v)
	default:
		encoded, err := json.Marshal(v)
		if err != nil {
			return fmt.Sprint(v)
		}
		return string(encoded)
	}
}
