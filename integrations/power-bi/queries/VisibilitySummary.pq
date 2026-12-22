// One row of KPIs for the window: GET /api/v1/visibility-summary.
let
    Source = AnsvisorGet("api/v1/visibility-summary", DateWindow & [brand_id = BrandId]),
    Totals = Source[totals],
    Row = [
        brand_id = Source[brand][id],
        brand_name = Source[brand][name],
        date_from = DateWindow[date_from],
        date_to = DateWindow[date_to],
        ai_visibility_score = Totals[aiVisibilityScore],
        answers = Totals[resultCount],
        mention_answers = Totals[mentionAnswers],
        citation_answers = Totals[citationAnswers],
        total_mentions = Totals[totalMentions],
        total_citations = Totals[totalCitations],
        visible_prompts = Totals[visiblePrompts],
        prompt_count = Totals[promptCount],
        position_factor = Totals[positionFactor],
        note = Record.FieldOrDefault(Source, "note", null)
    ],
    Table = Table.FromRecords({Row}),
    Typed = Table.TransformColumnTypes(
        Table,
        {
            {"brand_id", type text},
            {"brand_name", type text},
            {"date_from", type date},
            {"date_to", type date},
            {"ai_visibility_score", type number},
            {"answers", Int64.Type},
            {"mention_answers", Int64.Type},
            {"citation_answers", Int64.Type},
            {"total_mentions", Int64.Type},
            {"total_citations", Int64.Type},
            {"visible_prompts", Int64.Type},
            {"prompt_count", Int64.Type},
            {"position_factor", type number},
            {"note", type text}
        }
    )
in
    Typed
