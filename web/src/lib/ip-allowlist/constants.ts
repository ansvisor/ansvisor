/** The IP allowlist (#3491): what the proxy, the API/MCP auth and the settings card share. */

/** The page a person sees when their workspace doesn't allow their network. */
export const IP_BLOCKED_PATH = '/network-blocked';

/** The code of a refused API, MCP or server-action request (403). */
export const IP_REFUSED_CODE = 'ip_not_allowed';

/** The most addresses and ranges a workspace may list. */
export const IP_RULES_MAX = 100;

/** The longest label an address may have (the table's check says the same). */
export const IP_LABEL_MAX = 60;
