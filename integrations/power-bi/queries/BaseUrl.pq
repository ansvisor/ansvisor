// Parameter: the Ansvisor web app's address, without a trailing slash.
// Ansvisor Cloud is https://app.ansvisor.com; a self-hosted install uses its
// own web app's domain.
"https://app.ansvisor.com" meta [
    IsParameterQuery = true,
    IsParameterQueryRequired = true,
    Type = "Text"
]
