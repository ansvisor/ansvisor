// Every AI answer of the last AnswersDaysBack days, one row each, with the
// brand's mentions in it: GET /api/v1/answers. The endpoint is cursor-paged:
// this reads pages of 500 and follows next_cursor until it is null.
// The full answer text is left out (Power BI cuts long text); add
// "response" to the column list below if you need it.
let
    Today = DateTime.Date(DateTimeZone.UtcNow()),
    From = Date.AddDays(Today, -Number.RoundDown(AnswersDaysBack) + 1),
    Filters = [
        brand_id = BrandId,
        date_from = Date.ToText(From, [Format = "yyyy-MM-dd", Culture = "en-US"]),
        date_to = Date.ToText(Today, [Format = "yyyy-MM-dd", Culture = "en-US"]),
        limit = 500
    ],
    GetPage = (Cursor as nullable text) as record =>
        AnsvisorGet("api/v1/answers", Filters & [cursor = Cursor]),
    Pages = List.Generate(
        () => GetPage(null),
        each _ <> null,
        each if _[next_cursor] = null then null else GetPage(_[next_cursor]),
        each _[answers]
    ),
    Answers = List.Combine(Pages),
    Rows = List.Transform(
        Answers,
        each [
            answer_id = _[id],
            prompt_id = _[prompt][id],
            prompt_text = _[prompt][text],
            platform = _[platform],
            model = _[model],
            region = _[region],
            created_at = _[created_at],
            run = _[run],
            brand_mentions = _[brand][mention_count],
            brand_position = _[brand][position],
            brands_named = _[brand][brands_named],
            citations = List.Count(_[citations]),
            competitors_named = List.Count(_[competitors]),
            visibility_score = _[visibility_score],
            sentiment = _[sentiment]
        ]
    ),
    Table = Table.FromRecords(
        Rows,
        {"answer_id", "prompt_id", "prompt_text", "platform", "model", "region", "created_at", "run", "brand_mentions", "brand_position", "brands_named", "citations", "competitors_named", "visibility_score", "sentiment"},
        MissingField.UseNull
    ),
    Typed = Table.TransformColumnTypes(
        Table,
        {
            {"answer_id", type text},
            {"prompt_id", type text},
            {"prompt_text", type text},
            {"platform", type text},
            {"model", type text},
            {"region", type text},
            {"created_at", type datetimezone},
            {"run", Int64.Type},
            {"brand_mentions", Int64.Type},
            {"brand_position", Int64.Type},
            {"brands_named", Int64.Type},
            {"citations", Int64.Type},
            {"competitors_named", Int64.Type},
            {"visibility_score", type number},
            {"sentiment", type text}
        }
    )
in
    Typed
