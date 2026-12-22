// Helper: the report window as the API's date_from / date_to (YYYY-MM-DD, UTC,
// date_to included). Built from DaysBack on every refresh.
let
    Today = DateTime.Date(DateTimeZone.UtcNow()),
    From = Date.AddDays(Today, -Number.RoundDown(DaysBack) + 1),
    DateWindow = [
        date_from = Date.ToText(From, [Format = "yyyy-MM-dd", Culture = "en-US"]),
        date_to = Date.ToText(Today, [Format = "yyyy-MM-dd", Culture = "en-US"])
    ]
in
    DateWindow
