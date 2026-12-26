export interface ImportTool {
  /** Its short name in an address, for a link that picks it (`?from=`). */
  id: string;
  name: string;
}

/** The tools on our compare page, A to Z. Names stay as their makers write them. */
export const IMPORT_TOOLS: readonly ImportTool[] = [
  { id: 'ahrefs', name: 'Ahrefs' },
  { id: 'airops', name: 'AirOps' },
  { id: 'athenahq', name: 'AthenaHQ' },
  { id: 'bluefish', name: 'Bluefish' },
  { id: 'brantial', name: 'Brantial' },
  { id: 'cognizo', name: 'Cognizo' },
  { id: 'conductor', name: 'Conductor' },
  { id: 'evertune', name: 'Evertune' },
  { id: 'gauge', name: 'Gauge' },
  { id: 'geogenie', name: 'GeoGenie' },
  { id: 'getcito', name: 'GetCito' },
  { id: 'llm-pulse', name: 'LLM Pulse' },
  { id: 'maya-ai', name: 'Maya AI' },
  { id: 'opttab', name: 'Opttab' },
  { id: 'otterly', name: 'Otterly' },
  { id: 'peec-ai', name: 'Peec AI' },
  { id: 'profound', name: 'Profound' },
  { id: 'promptwatch', name: 'Promptwatch' },
  { id: 'ranketta', name: 'Ranketta' },
  { id: 'scrunch', name: 'Scrunch' },
  { id: 'searchable', name: 'Searchable' },
  { id: 'semrush', name: 'Semrush' },
  { id: 'similarweb', name: 'Similarweb' },
  { id: 'surfer', name: 'Surfer' },
  { id: 'visby-ai', name: 'Visby AI' },
];
