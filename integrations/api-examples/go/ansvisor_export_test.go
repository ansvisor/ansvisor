package main

import (
	"bytes"
	"encoding/csv"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const (
	testAPIKey = "ans_test_key"
	testBrand  = "11111111-2222-3333-4444-555555555555"
)

// fakeAPI answers the three endpoints the example calls. status overrides the answer for every path when non-zero.
func fakeAPI(t *testing.T, status int) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+testAPIKey {
			w.WriteHeader(http.StatusUnauthorized)
			w.Write([]byte(`{"error":"invalid api key"}`))
			return
		}
		if status != 0 {
			w.WriteHeader(status)
			w.Write([]byte(`{"error":"boom"}`))
			return
		}
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/api/v1/brands":
			w.Write([]byte(`{"brands":[{"id":"` + testBrand + `","name":"Acme","slug":"acme"}]}`))
		case "/api/v1/visibility-trend":
			if r.URL.Query().Get("brand_id") != testBrand || r.URL.Query().Get("granularity") != "day" {
				w.WriteHeader(http.StatusBadRequest)
				w.Write([]byte(`{"error":"bad query"}`))
				return
			}
			w.Write([]byte(`{"buckets":[{"date":"2026-12-01","ai_visibility_score":21.4,"result_count":4,"total_mentions":3,"total_citations":1,"avg_competitor_score":39}]}`))
		case "/api/v1/prompt-performance":
			w.Write([]byte(`{"prompts":[{"prompt_id":"p1","prompt_text":"best running shoes, flat feet","topic_name":"Running","result_count":4,"ai_visibility_score":33.3,"coverage_pct":75,"avg_visibility":50,"total_mentions":3,"total_citations":1,"avg_competitor_score":20}]}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
}

// runWith runs the example against srv and returns the exit code and both output streams.
func runWith(t *testing.T, srv *httptest.Server, key string, args ...string) (int, string, string) {
	t.Helper()
	t.Setenv("ANSVISOR_API_KEY", key)
	t.Setenv("ANSVISOR_BASE_URL", srv.URL)
	var stdout, stderr bytes.Buffer
	code := run(args, srv.Client(), &stdout, &stderr)
	return code, stdout.String(), stderr.String()
}

func TestMissingKey(t *testing.T) {
	srv := fakeAPI(t, 0)
	defer srv.Close()
	code, _, stderr := runWith(t, srv, "")
	if code != 1 || !strings.Contains(stderr, "ANSVISOR_API_KEY is not set") {
		t.Fatalf("want exit 1 and a missing-key message, got %d: %q", code, stderr)
	}
}

func TestUnauthorized(t *testing.T) {
	srv := fakeAPI(t, 0)
	defer srv.Close()
	code, _, stderr := runWith(t, srv, "ans_wrong")
	if code != 1 || !strings.Contains(stderr, "401 Unauthorized") {
		t.Fatalf("want exit 1 and 401 message, got %d: %q", code, stderr)
	}
}

func TestServerError(t *testing.T) {
	srv := fakeAPI(t, http.StatusInternalServerError)
	defer srv.Close()
	code, _, stderr := runWith(t, srv, testAPIKey)
	if code != 1 || !strings.Contains(stderr, "500 Internal Server Error") {
		t.Fatalf("want exit 1 and 500 message, got %d: %q", code, stderr)
	}
}

func TestClientErrorShowsAPIDetail(t *testing.T) {
	srv := fakeAPI(t, http.StatusBadRequest)
	defer srv.Close()
	code, _, stderr := runWith(t, srv, testAPIKey)
	if code != 1 || !strings.Contains(stderr, "400 Bad Request from brands (boom)") {
		t.Fatalf("want exit 1 and the API detail, got %d: %q", code, stderr)
	}
}

func TestListBrands(t *testing.T) {
	srv := fakeAPI(t, 0)
	defer srv.Close()
	code, stdout, _ := runWith(t, srv, testAPIKey)
	if code != 0 || !strings.Contains(stdout, testBrand+"  Acme  (acme)") {
		t.Fatalf("want brand list, got %d: %q", code, stdout)
	}
}

func TestExportWritesCSV(t *testing.T) {
	srv := fakeAPI(t, 0)
	defer srv.Close()
	dir := t.TempDir()
	code, stdout, stderr := runWith(t, srv, testAPIKey,
		"-brand-id", testBrand, "-from", "2026-12-01", "-to", "2026-12-01", "-out-dir", dir)
	if code != 0 {
		t.Fatalf("exit %d, stderr: %q", code, stderr)
	}
	if !strings.Contains(stdout, "Wrote 1 row(s)") {
		t.Fatalf("unexpected output: %q", stdout)
	}

	trend := readCSV(t, filepath.Join(dir, "visibility-trend.csv"))
	want := "date,ai_visibility_score,result_count,total_mentions,total_citations,avg_competitor_score\n2026-12-01,21.4,4,3,1,39\n"
	if got := strings.Join(joinRows(trend), "\n") + "\n"; got != want {
		t.Fatalf("visibility-trend.csv:\n got %q\nwant %q", got, want)
	}

	prompts := readCSV(t, filepath.Join(dir, "prompt-performance.csv"))
	if len(prompts) != 2 || prompts[1][1] != "best running shoes, flat feet" {
		t.Fatalf("prompt-performance.csv: %v", prompts)
	}
}

func readCSV(t *testing.T, path string) [][]string {
	t.Helper()
	f, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	rows, err := csv.NewReader(f).ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	return rows
}

func joinRows(rows [][]string) []string {
	lines := make([]string, len(rows))
	for i, row := range rows {
		lines[i] = strings.Join(row, ",")
	}
	return lines
}

func TestParseOptionsRejectsReversedRange(t *testing.T) {
	var stderr bytes.Buffer
	if _, err := parseOptions([]string{"-from", "2026-12-05", "-to", "2026-12-01"}, &stderr); err == nil {
		t.Fatal("want an error when -from is after -to")
	}
}

func TestParseOptionsRejectsBadDate(t *testing.T) {
	var stderr bytes.Buffer
	if _, err := parseOptions([]string{"-to", "01/12/2026"}, &stderr); err == nil || !strings.Contains(err.Error(), "YYYY-MM-DD") {
		t.Fatalf("want a YYYY-MM-DD hint, got %v", err)
	}
}
