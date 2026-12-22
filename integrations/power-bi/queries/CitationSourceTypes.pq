// Citations by source type, from CitationsRaw[source_type_breakdown].
let
    Rows = Table.FromRecords(
        CitationsRaw[source_type_breakdown],
        {"category", "count", "pct"},
        MissingField.UseNull
    ),
    Typed = Table.TransformColumnTypes(
        Rows,
        {{"category", type text}, {"count", Int64.Type}, {"pct", type number}}
    )
in
    Typed
