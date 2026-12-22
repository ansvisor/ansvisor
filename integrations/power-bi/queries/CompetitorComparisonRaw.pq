// Staging query (disable load): GET /api/v1/competitor-comparison.
// Competitors and ShareOfVoiceByPlatform read from it.
AnsvisorGet("api/v1/competitor-comparison", DateWindow & [brand_id = BrandId])
