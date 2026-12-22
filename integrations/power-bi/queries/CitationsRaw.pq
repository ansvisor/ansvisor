// Staging query (disable load): GET /api/v1/citations, the 200 most cited
// domains and URLs (the API's maximum). CitationDomains, CitationUrls and
// CitationSourceTypes read from it.
AnsvisorGet("api/v1/citations", DateWindow & [brand_id = BrandId, source_filter = "all", limit = 200])
