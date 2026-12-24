// Share of voice per AI platform, from CompetitorComparisonRaw
// (share_of_voice.by_platform). sov_pct = brand mentions / all mentions × 100.
let
    Source = CompetitorComparisonRaw[share_of_voice][by_platform],
    Rows = Table.FromRecords(
        Source,
        {"platform", "model_used", "brand_mentions", "competitor_mentions", "sov_pct"},
        MissingField.UseNull
    ),
    Typed = Table.TransformColumnTypes(
        Rows,
        {
            {"platform", type text},
            {"model_used", type text},
            {"brand_mentions", Int64.Type},
            {"competitor_mentions", Int64.Type},
            {"sov_pct", type number}
        }
    )
in
    Typed
