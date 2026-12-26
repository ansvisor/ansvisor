package main

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const (
	testAPIKey  = "ans_test_key"
	testBrandID = "11111111-2222-3333-4444-555555555555"
)

var testNow = time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)

// fakeAPI answers like the Metrics API for one brand. No network.
func fakeAPI(t *testing.T) *httptest.Server {
	t.Helper()
	send := func(w http.ResponseWriter, status int, body any) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(body)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+testAPIKey {
			send(w, http.StatusUnauthorized, map[string]string{"error": "Unauthorized"})
			return
		}
		query := r.URL.Query()
		switch {
		case r.URL.Path == "/api/v1/brands":
			send(w, http.StatusOK, map[string]any{"brands": []map[string]string{
				{"id": testBrandID, "name": "Acme", "slug": "acme"},
			}})
		case query.Get("brand_id") == "boom":
			send(w, http.StatusInternalServerError, map[string]string{"error": "Internal"})
		case query.Get("brand_id") != testBrandID:
			send(w, http.StatusNotFound, map[string]string{"error": "Brand not found"})
		case r.URL.Path == "/api/v1/visibility-trend" && query.Get("granularity") == "day":
			send(w, http.StatusOK, json.RawMessage(`{"granularity":"day","buckets":[
				{"date":"2026-12-01","result_count":4,"ai_visibility_score":21.4,"total_mentions":3,
				 "total_citations":1,"avg_competitor_score":39}]}`))
		case r.URL.Path == "/api/v1/prompt-performance" && query.Get("limit") == "100":
			send(w, http.StatusOK, json.RawMessage(`{"total":1,"prompts":[
				{"prompt_id":"p1","prompt_text":"best running shoes, flat feet","topic_name":null,
				 "result_count":4,"avg_visibility":50,
				 "total_mentions":3,"total_citations":1,"avg_competitor_score":20}]}`))
		default:
			send(w, http.StatusNotFound, map[string]string{"error": "Not found"})
		}
	}))
	t.Cleanup(server.Close)
	return server
}

func runWith(t *testing.T, args []string, env map[string]string) (int, string, string) {
	t.Helper()
	var stdout, stderr bytes.Buffer
	code := run(args, func(key string) string { return env[key] }, &stdout, &stderr, testNow)
	return code, stdout.String(), stderr.String()
}

func readCSV(t *testing.T, path string) [][]string {
	t.Helper()
	file, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	rows, err := csv.NewReader(file).ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	return rows
}

func TestWritesTrendAndPromptCSVFiles(t *testing.T) {
	server := fakeAPI(t)
	outDir := t.TempDir()
	code, stdout, stderr := runWith(t,
		[]string{"-brand-id", testBrandID, "-from", "2026-12-01", "-to", "2026-12-01", "-out-dir", outDir},
		map[string]string{"ANSVISOR_API_KEY": testAPIKey, "ANSVISOR_BASE_URL": server.URL + "/"})
	if code != 0 {
		t.Fatalf("exit %d, stderr: %s", code, stderr)
	}
	if !strings.Contains(stdout, "Wrote 1 row(s)") {
		t.Errorf("stdout = %q", stdout)
	}

	trend := readCSV(t, filepath.Join(outDir, "visibility-trend.csv"))
	if got := strings.Join(trend[0], ","); got != strings.Join(trendColumns, ",") {
		t.Errorf("trend header = %q", got)
	}
	if got := strings.Join(trend[1], ","); got != "2026-12-01,21.4,4,3,1,39" {
		t.Errorf("trend row = %q", got)
	}

	prompts := readCSV(t, filepath.Join(outDir, "prompt-performance.csv"))
	if got := prompts[1][1]; got != "best running shoes, flat feet" {
		t.Errorf("prompt_text = %q", got)
	}
	if got := prompts[1][2]; got != "" {
		t.Errorf("a null topic_name should be empty, got %q", got)
	}
	if got := prompts[1][4]; got != "50" {
		t.Errorf("avg_visibility = %q", got)
	}
}

func TestListsBrandsWithoutBrandID(t *testing.T) {
	server := fakeAPI(t)
	code, stdout, stderr := runWith(t, nil,
		map[string]string{"ANSVISOR_API_KEY": testAPIKey, "ANSVISOR_BASE_URL": server.URL})
	if code != 0 {
		t.Fatalf("exit %d, stderr: %s", code, stderr)
	}
	if !strings.Contains(stdout, testBrandID+"  Acme  (acme)") {
		t.Errorf("stdout = %q", stdout)
	}
}

func TestErrors(t *testing.T) {
	server := fakeAPI(t)
	cases := []struct {
		name string
		args []string
		key  string
		want string
	}{
		{"missing key", []string{"-brand-id", testBrandID}, "", "ANSVISOR_API_KEY is not set"},
		{"rejected key", []string{"-brand-id", testBrandID}, "ans_wrong", "401 Unauthorized"},
		{"unknown brand", []string{"-brand-id", "not-a-brand"}, testAPIKey,
			"404 Not Found from visibility-trend (Brand not found)"},
		{"server error", []string{"-brand-id", "boom"}, testAPIKey, "500 server error from visibility-trend"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			code, _, stderr := runWith(t, append(tc.args, "-out-dir", t.TempDir()),
				map[string]string{"ANSVISOR_API_KEY": tc.key, "ANSVISOR_BASE_URL": server.URL})
			if code != 1 {
				t.Errorf("exit = %d, want 1", code)
			}
			if !strings.Contains(stderr, tc.want) {
				t.Errorf("stderr = %q, want it to contain %q", stderr, tc.want)
			}
		})
	}
}

func TestUnreachableServerIsReported(t *testing.T) {
	code, _, stderr := runWith(t, nil,
		map[string]string{"ANSVISOR_API_KEY": testAPIKey, "ANSVISOR_BASE_URL": "http://127.0.0.1:1"})
	if code != 1 || !strings.Contains(stderr, "cannot reach http://127.0.0.1:1") {
		t.Errorf("exit = %d, stderr = %q", code, stderr)
	}
}

func TestDateFlags(t *testing.T) {
	var stderr bytes.Buffer
	opts, err := parseFlags(nil, &stderr, testNow)
	if err != nil {
		t.Fatal(err)
	}
	if opts.to.Format(dayLayout) != "2026-12-07" || opts.from.Format(dayLayout) != "2026-11-08" {
		t.Errorf("default range = %s to %s", opts.from.Format(dayLayout), opts.to.Format(dayLayout))
	}

	if _, err := parseFlags([]string{"-from", "2026-12-05", "-to", "2026-12-01"}, &stderr, testNow); err == nil {
		t.Error("-from after -to should be rejected")
	}
	if _, err := parseFlags([]string{"-to", "12/01/2026"}, &stderr, testNow); err == nil {
		t.Error("a date that is not YYYY-MM-DD should be rejected")
	}
}
