// Helper function: one GET request to the Ansvisor Public Metrics API.
//   path  - the endpoint without a leading slash, e.g. "api/v1/brands"
//   query - a record of query parameters (text values), or null
// Returns the parsed JSON. Waits and retries (up to 3 times) when the key's
// per-minute limit answers 429, and turns other errors into readable ones.
//
// BaseUrl stays the first argument of Web.Contents and the path goes in
// RelativePath, so the Power BI service can refresh the query on a schedule.
let
    AnsvisorGet = (path as text, optional query as nullable record) as any =>
        let
            Key = Text.Trim(ApiKey),
            CheckedKey =
                if Key = "" then
                    error Error.Record(
                        "Ansvisor API key missing",
                        "Enter your API key (ans_...) in the ApiKey parameter."
                    )
                else if Text.StartsWith(Key, "ans_oat_") or not Text.StartsWith(Key, "ans_") then
                    error Error.Record(
                        "Not an Ansvisor API key",
                        "Use a key from Settings › MCP & API Keys; it starts with ans_."
                    )
                else
                    Key,
            // Query values must be text; fields set to null are left out.
            Given = if query = null then [] else query,
            Names = List.Select(Record.FieldNames(Given), each Record.Field(Given, _) <> null),
            QueryText = Record.FromList(
                List.Transform(Names, each Text.From(Record.Field(Given, _))),
                Names
            ),
            Fetch = (attempt as number) as any =>
                let
                    Response = Web.Contents(
                        BaseUrl,
                        [
                            RelativePath = path,
                            Query = QueryText,
                            Headers = [
                                Authorization = "Bearer " & CheckedKey,
                                Accept = "application/json"
                            ],
                            ManualStatusHandling = {400, 401, 403, 404, 429, 500, 503},
                            IsRetry = attempt > 0,
                            Timeout = #duration(0, 0, 2, 0)
                        ]
                    ),
                    Meta = Value.Metadata(Response),
                    Status = Meta[Response.Status],
                    Headers = Record.FieldOrDefault(Meta, "Headers", []),
                    RetryAfter = try Number.From(Record.FieldOrDefault(Headers, "Retry-After", "60")) otherwise 60,
                    Message = try Json.Document(Response)[error] otherwise "HTTP " & Text.From(Status),
                    Result =
                        if Status = 200 then
                            Json.Document(Response)
                        else if Status = 429 and attempt < 3 then
                            Function.InvokeAfter(() => @Fetch(attempt + 1), #duration(0, 0, 0, RetryAfter))
                        else
                            error Error.Record(
                                "Ansvisor API error " & Text.From(Status),
                                Message,
                                [path = path]
                            )
                in
                    Result
        in
            Fetch(0)
in
    AnsvisorGet
