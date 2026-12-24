// Parameter: how many days back from today (UTC) the window starts. Every
// refresh moves the window forward, so a scheduled refresh always shows the
// latest DaysBack days. 90 matches the dashboard's longest default view.
90 meta [
    IsParameterQuery = true,
    IsParameterQueryRequired = true,
    Type = "Number"
]
