#!/usr/bin/env python3
"""Export AI visibility data for one brand from the Ansvisor Public Metrics API to CSV.

Writes two files into --out-dir:

  visibility-trend.csv    one row per day   (GET /api/v1/visibility-trend)
  prompt-performance.csv  one row per prompt (GET /api/v1/prompt-performance)

Standard library only: Python 3.9 or newer, no pip install.

  export ANSVISOR_API_KEY=ans_...
  python ansvisor_export.py                       # list your brands and their ids
  python ansvisor_export.py --brand-id <uuid> --from 2026-12-01 --to 2026-12-07 --out-dir out

Environment:
  ANSVISOR_API_KEY    required, your API key (starts with ans_)
  ANSVISOR_BASE_URL   optional, default https://app.ansvisor.com
"""

import argparse
import csv
import datetime as dt
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

DEFAULT_BASE_URL = "https://app.ansvisor.com"
TIMEOUT_SECONDS = 60
# The prompt-performance endpoint returns at most 100 prompts and has no paging.
PROMPT_LIMIT = 100

TREND_COLUMNS = [
    "date",
    "ai_visibility_score",
    "result_count",
    "total_mentions",
    "total_citations",
    "avg_competitor_score",
]
PROMPT_COLUMNS = [
    "prompt_id",
    "prompt_text",
    "topic_name",
    "result_count",
    "ai_visibility_score",
    "coverage_pct",
    "avg_visibility",
    "total_mentions",
    "total_citations",
    "avg_competitor_score",
]


class ExportError(Exception):
    """A problem the user can fix; its message is printed as is."""


def parse_day(value):
    try:
        return dt.datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError:
        raise argparse.ArgumentTypeError("use a date as YYYY-MM-DD, for example 2026-12-01")


def parse_args(argv):
    yesterday = dt.datetime.now(dt.timezone.utc).date() - dt.timedelta(days=1)
    parser = argparse.ArgumentParser(
        description="Export Ansvisor AI visibility data (visibility trend and prompt performance) to CSV.",
        epilog="Run without --brand-id to list your brands and their ids.",
    )
    parser.add_argument(
        "--brand-id",
        help="the brand's id (UUID) from the brand list. Leave out to list your brands.",
    )
    parser.add_argument(
        "--from",
        dest="date_from",
        type=parse_day,
        metavar="YYYY-MM-DD",
        help="first day to export, inclusive (UTC). Default: 29 days before --to.",
    )
    parser.add_argument(
        "--to",
        dest="date_to",
        type=parse_day,
        metavar="YYYY-MM-DD",
        help="last day to export, inclusive (UTC). Default: yesterday (UTC).",
    )
    parser.add_argument(
        "--out-dir",
        default=".",
        help="folder for visibility-trend.csv and prompt-performance.csv. Default: the current folder.",
    )
    args = parser.parse_args(argv)
    if args.date_to is None:
        args.date_to = yesterday
    if args.date_from is None:
        args.date_from = args.date_to - dt.timedelta(days=29)
    if args.date_from > args.date_to:
        parser.error("--from must not be after --to")
    return args


def api_get(base_url, api_key, path, params=None):
    """GET one endpoint and return the parsed JSON. Raises ExportError on failure."""
    query = urllib.parse.urlencode({k: v for k, v in (params or {}).items() if v is not None})
    url = f"{base_url}/api/v1/{path}" + (f"?{query}" if query else "")
    request = urllib.request.Request(
        url,
        headers={"Authorization": f"Bearer {api_key}", "Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            return json.load(response)
    except urllib.error.HTTPError as err:
        detail = ""
        try:
            detail = json.load(err).get("error", "")
        except (ValueError, AttributeError):
            pass
        if err.code == 401:
            raise ExportError(
                "401 Unauthorized: the API key was rejected. Check ANSVISOR_API_KEY, "
                "or create a new key under Settings → MCP & API Keys."
            )
        if err.code >= 500:
            raise ExportError(
                f"{err.code} server error from {path}: Ansvisor failed to answer. "
                "Try again later, or check the server logs."
            )
        suffix = f" ({detail})" if detail else ""
        raise ExportError(f"{err.code} {err.reason} from {path}{suffix}")
    except urllib.error.URLError as err:
        raise ExportError(f"cannot reach {base_url}: {err.reason}. Check ANSVISOR_BASE_URL.")
    except ValueError:
        raise ExportError(f"{path} did not return JSON. Check ANSVISOR_BASE_URL.")


def write_csv(path, columns, rows):
    with open(path, "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=columns, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def list_brands(base_url, api_key, out):
    brands = api_get(base_url, api_key, "brands").get("brands", [])
    if not brands:
        out.write("No brands in this organization.\n")
        return
    out.write("Pass one of these ids as --brand-id:\n")
    for brand in brands:
        out.write(f"  {brand['id']}  {brand.get('name', '')}  ({brand.get('slug', '')})\n")


def export(base_url, api_key, args, out):
    params = {"brand_id": args.brand_id, "date_from": args.date_from.isoformat(), "date_to": args.date_to.isoformat()}
    os.makedirs(args.out_dir, exist_ok=True)

    trend = api_get(base_url, api_key, "visibility-trend", dict(params, granularity="day"))
    trend_path = os.path.join(args.out_dir, "visibility-trend.csv")
    write_csv(trend_path, TREND_COLUMNS, trend.get("buckets", []))

    prompts = api_get(
        base_url,
        api_key,
        "prompt-performance",
        dict(params, sort_by="visibility", order="desc", limit=str(PROMPT_LIMIT)),
    )
    prompts_path = os.path.join(args.out_dir, "prompt-performance.csv")
    write_csv(prompts_path, PROMPT_COLUMNS, prompts.get("prompts", []))

    out.write(f"Wrote {len(trend.get('buckets', []))} row(s) to {trend_path}\n")
    out.write(f"Wrote {len(prompts.get('prompts', []))} row(s) to {prompts_path}\n")


def main(argv=None, out=sys.stdout, err=sys.stderr):
    args = parse_args(argv)
    api_key = os.environ.get("ANSVISOR_API_KEY", "").strip()
    if not api_key:
        err.write(
            "ANSVISOR_API_KEY is not set. Create a key under Settings → MCP & API Keys, "
            "then export it, for example: export ANSVISOR_API_KEY=ans_...\n"
        )
        return 1
    base_url = (os.environ.get("ANSVISOR_BASE_URL") or DEFAULT_BASE_URL).rstrip("/")
    try:
        if args.brand_id is None:
            list_brands(base_url, api_key, out)
        else:
            export(base_url, api_key, args, out)
    except ExportError as problem:
        err.write(f"error: {problem}\n")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
