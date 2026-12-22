// Per-prompt results for the window: GET /api/v1/prompt-performance.
// The endpoint returns at most 100 prompts and has no further pages, so this
// reads the 100 prompts with the most answers. PromptsWithAnswers in the
// README's measures uses the response's total to show how many there are.
let
    Source = AnsvisorGet(
        "api/v1/prompt-performance",
        DateWindow & [brand_id = BrandId, sort_by = "appearances", order = "desc", limit = 100]
    ),
    Rows = Table.FromRecords(
        Source[prompts],
        {"prompt_id", "prompt_text", "topic_name", "result_count", "avg_visibility", "total_mentions", "total_citations", "avg_competitor_score"},
        MissingField.UseNull
    ),
    WithTotal = Table.AddColumn(Rows, "prompts_in_window", each Source[total], Int64.Type),
    Renamed = Table.RenameColumns(WithTotal, {{"result_count", "answers"}}),
    Typed = Table.TransformColumnTypes(
        Renamed,
        {
            {"prompt_id", type text},
            {"prompt_text", type text},
            {"topic_name", type text},
            {"answers", Int64.Type},
            {"avg_visibility", type number},
            {"total_mentions", Int64.Type},
            {"total_citations", Int64.Type},
            {"avg_competitor_score", type number}
        }
    )
in
    Typed
