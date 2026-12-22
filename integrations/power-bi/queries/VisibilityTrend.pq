// One row per UTC day: GET /api/v1/visibility-trend (granularity=day).
// ai_visibility_score is the dashboard's Visibility number for that day;
// total_mentions is the day's brand mentions.
let
    Source = AnsvisorGet(
        "api/v1/visibility-trend",
        DateWindow & [brand_id = BrandId, granularity = "day"]
    ),
    Rows = Table.FromRecords(
        Source[buckets],
        {"date", "ai_visibility_score", "result_count", "total_mentions", "total_citations"},
        MissingField.UseNull
    ),
    Renamed = Table.RenameColumns(Rows, {{"result_count", "answers"}}),
    Typed = Table.TransformColumnTypes(
        Renamed,
        {
            {"date", type date},
            {"ai_visibility_score", type number},
            {"answers", Int64.Type},
            {"total_mentions", Int64.Type},
            {"total_citations", Int64.Type}
        }
    )
in
    Typed
