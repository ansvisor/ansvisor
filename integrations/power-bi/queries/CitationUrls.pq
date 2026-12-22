// Most cited pages, from CitationsRaw[top_urls].
let
    Rows = Table.FromRecords(
        CitationsRaw[top_urls],
        {"url", "domain", "category", "title", "article_type", "total_citations", "results_citing", "usage_pct"},
        MissingField.UseNull
    ),
    Typed = Table.TransformColumnTypes(
        Rows,
        {
            {"url", type text},
            {"domain", type text},
            {"category", type text},
            {"title", type text},
            {"article_type", type text},
            {"total_citations", Int64.Type},
            {"results_citing", Int64.Type},
            {"usage_pct", type number}
        }
    )
in
    Typed
