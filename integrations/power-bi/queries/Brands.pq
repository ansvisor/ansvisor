// Brands the key may read: GET /api/v1/brands. Use it to find BrandId.
let
    Source = AnsvisorGet("api/v1/brands", null),
    Rows = Table.FromRecords(
        Source[brands],
        {"id", "name", "slug", "industry", "region", "created_at", "is_demo"},
        MissingField.UseNull
    ),
    Typed = Table.TransformColumnTypes(
        Rows,
        {
            {"id", type text},
            {"name", type text},
            {"slug", type text},
            {"industry", type text},
            {"region", type text},
            {"created_at", type datetimezone},
            {"is_demo", type logical}
        }
    )
in
    Typed
