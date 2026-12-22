// Most cited domains, from CitationsRaw[top_domains]. category is "you" for
// the brand's own domain, "competitor", "forum", "social", "review",
// "institutional", "editorial" or "other".
let
    Rows = Table.FromRecords(
        CitationsRaw[top_domains],
        {"domain", "category", "total_citations", "results_citing", "usage_pct", "models"},
        MissingField.UseNull
    ),
    Models = Table.TransformColumns(
        Rows,
        {{"models", each if _ = null then null else Text.Combine(_, ", "), type text}}
    ),
    Typed = Table.TransformColumnTypes(
        Models,
        {
            {"domain", type text},
            {"category", type text},
            {"total_citations", Int64.Type},
            {"results_citing", Int64.Type},
            {"usage_pct", type number}
        }
    )
in
    Typed
