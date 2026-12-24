// Parameter: the brand to report on. Load the Brands query once and copy the
// id of the brand you want (or read it from GET /api/v1/brands).
"" meta [
    IsParameterQuery = true,
    IsParameterQueryRequired = true,
    Type = "Text"
]
