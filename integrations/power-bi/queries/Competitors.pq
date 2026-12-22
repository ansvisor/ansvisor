// The brand and each tracked competitor, one row each, from
// CompetitorComparisonRaw. is_brand marks the brand's own row, so a share of
// voice chart can colour it apart. Every row shares the same prompt_count.
let
    Source = CompetitorComparisonRaw,
    Brand = Source[brand],
    BrandRow = [
        competitor_id = null,
        name = Brand[name],
        is_brand = true,
        type = null,
        ai_visibility_score = Brand[ai_visibility_score],
        total_mentions = Brand[total_mentions],
        total_citations = Brand[total_citations],
        appearance_count = Brand[appearance_count],
        visible_prompts = Brand[visible_prompts],
        prompt_count = Brand[prompt_count]
    ],
    CompetitorRows = List.Transform(
        Source[competitors],
        each [
            competitor_id = _[competitor_id],
            name = _[name],
            is_brand = false,
            type = Record.FieldOrDefault(_, "type", null),
            ai_visibility_score = _[ai_visibility_score],
            total_mentions = _[total_mentions],
            total_citations = _[total_citations],
            appearance_count = _[appearance_count],
            visible_prompts = _[visible_prompts],
            prompt_count = _[prompt_count]
        ]
    ),
    Table = Table.FromRecords({BrandRow} & CompetitorRows),
    Typed = Table.TransformColumnTypes(
        Table,
        {
            {"competitor_id", type text},
            {"name", type text},
            {"is_brand", type logical},
            {"type", type text},
            {"ai_visibility_score", type number},
            {"total_mentions", Int64.Type},
            {"total_citations", Int64.Type},
            {"appearance_count", Int64.Type},
            {"visible_prompts", Int64.Type},
            {"prompt_count", Int64.Type}
        }
    )
in
    Typed
