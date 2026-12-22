// Parameter: the window of the Answers query, in days. Answers are read one
// page of 500 at a time, so a long window on a large brand means many
// requests; keep it short (7 by default) unless you need more history.
7 meta [
    IsParameterQuery = true,
    IsParameterQueryRequired = true,
    Type = "Number"
]
