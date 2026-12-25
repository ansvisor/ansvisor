import { IMPORT_TOOLS } from '@/lib/import-tools';
import { describe, expect, it } from 'vitest';
import { parseCsv, previewRows, waitingRowsOf } from '@/lib/prompt-import';
import {
  OTHER_TOOL,
  TOOL_PRESETS,
  competitorSite,
  matchColumns,
  parseCountryCell,
  readToolRows,
  setColumnField,
} from './tool-import';

/** A tool's file as its documentation lists the columns; the rows are made up. */
const read = (tool: string, csv: string, brandName = '') => {
  const sheet = parseCsv(csv);
  const match = matchColumns(sheet, tool);
  return { match, ...readToolRows(sheet, match, { brandName }) };
};
const brief = (rows: ReturnType<typeof read>) =>
  rows.prompts.map((p) => [p.text, p.topic, p.tags, p.regions]);

const FIXTURES: { name: string; tool: string; csv: string; prompts: unknown[] }[] = [
  {
    name: 'Otterly export',
    tool: 'otterly',
    csv: `Prompt,Country,Tags,Intent Volume,Total Citations,Your Brand Mentioned,Your Brand Rank,Your Domain Cited,Brand Sentiment,Brand Coverage,Ads,Shopping Cards,Competitor Mentioned,Competitor Cited
best chai,US,"hot,drinks",90,4,Yes,2,No,80,50,0,0,Yes,No`,
    prompts: [['best chai', null, ['hot', 'drinks'], ['US']]],
  },
  {
    name: 'Scrunch export',
    tool: 'scrunch',
    csv: `Prompt,Stage,Persona Name,Key Topics,Tags,Branded,Platforms,Created
best chai,Awareness,Buyer,"Tea, Spices",hot,false,"ChatGPT, Gemini",2026-10-01`,
    prompts: [['best chai', 'Tea', ['hot', 'Spices'], []]],
  },
  {
    name: 'Profound export',
    tool: 'profound',
    csv: `Prompt,Topic,Tags,Visibility,Average Position,Citation Share,Citation Ranks,Executions
best chai,Tea,hot,50%,2,10%,3,90`,
    prompts: [['best chai', 'Tea', ['hot'], []]],
  },
  {
    name: 'Profound upload file',
    tool: 'profound',
    csv: `Topic,Prompt,Tags,Regions,Language,Analysis Types
Tea,best chai,hot,"US,GB",en,visibility`,
    prompts: [['best chai', 'Tea', ['hot'], ['US', 'GB']]],
  },
  {
    name: 'AirOps export',
    tool: 'airops',
    csv: `Prompt,Topic,Tags,Query Fanouts,Prompt Type,Prompt Intent,Prompt Volume,Mention Rate,Positive Answer Rate,Citation Rate
best chai,Tea,hot,3,Organic,Commercial,100,20%,10%,5%`,
    prompts: [['best chai', 'Tea', ['hot'], []]],
  },
  {
    name: 'GetCito prompts export',
    tool: 'getcito',
    csv: `text,topic_id,category,platforms,models,regions,is_active,created_at
'=best chai,8f1,Tea,chatgpt,gpt,"US,DE",true,2026-10-01`,
    prompts: [['=best chai', 'Tea', [], ['US', 'DE']]],
  },
  {
    name: 'Promptwatch responses export',
    tool: 'promptwatch',
    csv: `Date,Prompt,Prompt Topics,Prompt Tags,Prompt Type,Intent,Monitor,Visibility Score,Response,Model
2026-10-01,best chai,Tea,hot,Organic,Buy,US,40,"Try Rival, it is good.",gpt
2026-10-02,best chai,Tea,cold,Organic,Buy,US,45,Another answer,gemini`,
    prompts: [['best chai', 'Tea', ['hot', 'cold'], []]],
  },
  {
    name: 'Peec AI upload file',
    tool: 'peec-ai',
    csv: `Prompts;Location;Topic;Tag 1;Tag 2;Persona (also a tag)
best chai;US;Tea;hot;spiced;Buyer`,
    prompts: [['best chai', 'Tea', ['hot', 'spiced', 'Buyer'], ['US']]],
  },
  {
    name: 'Searchable upload file',
    tool: 'searchable',
    csv: `prompt,topic,type,intent,country,city,state,language
best chai,Tea;Spices,organic,commercial,United States,,,en`,
    prompts: [['best chai', 'Tea', ['Spices'], ['US']]],
  },
  {
    name: 'LLM Pulse upload file',
    tool: 'llm-pulse',
    csv: `prompt,country,language,location,tags
best chai,ES,es,Madrid office,hot|spiced`,
    prompts: [['best chai', null, ['hot', 'spiced'], ['ES']]],
  },
  {
    name: 'Maya AI upload file',
    tool: 'maya-ai',
    csv: `prompt,country,language,labels
best chai,uk,en,hot`,
    prompts: [['best chai', null, ['hot'], ['GB']]],
  },
  {
    name: 'Opttab upload file',
    tool: 'opttab',
    csv: `Prompt Text,AI Models,Location,Refresh Cycle,Topic,Language,Intent,Tag,Sub-tag,Target Audience,Scope
best chai,ChatGPT,Turkey,Daily,Tea,English,Buy,hot,spiced,Everyone,Brand`,
    prompts: [['best chai', 'Tea', ['hot', 'spiced'], ['TR']]],
  },
];

describe("files known by their headers: each preset's own columns", () => {
  it.each(FIXTURES)('$name', ({ tool, csv, prompts }) => {
    const rows = read(tool, csv);
    expect(rows.match.preset?.tool).toBe(tool);
    expect(brief(rows)).toEqual(prompts);
    expect(rows.competitors).toEqual([]);
  });

  it("GetCito's competitors export, without your own brand's row", () => {
    const rows = read(
      'getcito',
      `name,is_own_brand,visibility_score,visible_prompts\nMe,true,50,4\nRival,false,40,3`,
    );
    expect(rows.match.preset?.tool).toBe('getcito');
    expect(rows.prompts).toEqual([]);
    expect(rows.competitors).toEqual([{ name: 'Rival', domain: '' }]);
  });

  it('every preset has a fixture, a listed tool, and requires no header twice', () => {
    const tested = [...FIXTURES.map((f) => matchColumns(parseCsv(f.csv), f.tool).preset)];
    const untested = TOOL_PRESETS.filter((p) => !tested.includes(p));
    expect(untested.map((p) => p.requires[1])).toEqual(['is_own_brand']);
    for (const preset of TOOL_PRESETS) {
      expect(IMPORT_TOOLS.map((tool) => tool.id)).toContain(preset.tool);
      expect(preset.source).toMatch(/^https:\/\//);
    }
  });
});

describe('any other file', () => {
  it('unknown columns: nothing matched by name, the person picks and it imports', () => {
    const sheet = parseCsv('Soru,Puan,Pazar\nbest chai,40,Türkiye');
    const match = matchColumns(sheet, OTHER_TOOL);
    expect(match.preset).toBeNull();
    expect(match.fields).toEqual([null, null, null]);
    const picked = setColumnField(setColumnField(match, 0, 'prompt'), 2, 'country');
    expect(readToolRows(sheet, picked).prompts).toMatchObject([
      { text: 'best chai', regions: ['TR'] },
    ]);
  });

  it('reads known names in any tool, a title above the header, and no score column', () => {
    const rows = read(
      'semrush',
      'My report,,,\nQuestion,Cluster,Competitor Mentions,Competitors\nbest chai,Tea,4,"Rival, Acme, Inc."',
    );
    expect(rows.match.headerRow).toBe(1);
    expect(brief(rows)).toEqual([['best chai', 'Tea', [], []]]);
    expect(rows.competitors.map((c) => c.name)).toEqual(['Rival', 'Acme, Inc.']);
  });

  it("another tool's file with a preset not picked is matched by name", () => {
    expect(read('semrush', FIXTURES[0].csv).match.preset).toBeNull();
    expect(brief(read('semrush', FIXTURES[0].csv))).toEqual(FIXTURES[0].prompts);
  });

  it('one column with no name is a list of prompts', () => {
    expect(read(OTHER_TOOL, 'best chai\nbest oolong').prompts.map((p) => p.text)).toEqual([
      'best chai',
      'best oolong',
    ]);
  });

  it('a field moves to the column picked; tags may stay on several', () => {
    const match = matchColumns(parseCsv('Prompt,Tag 1,Tag 2,Text\na,b,c,d'), OTHER_TOOL);
    expect(match.fields).toEqual(['prompt', 'tags', 'tags', null]);
    expect(setColumnField(match, 3, 'prompt').fields).toEqual([null, 'tags', 'tags', 'prompt']);
  });

  it('a file of competitors: names, sites, no own brand, no repeat', () => {
    const rows = read(
      OTHER_TOOL,
      'Name,Website\nMe,me.com\nRival,https://www.rival.com/pricing?x=1\nrival,\nOther,n/a',
      'me',
    );
    expect(rows.competitors).toEqual([
      { name: 'Rival', domain: competitorSite('https://www.rival.com/') },
      { name: 'Other', domain: '' },
    ]);
  });
});

describe('countries', () => {
  it.each([
    ['US', ['US'], false],
    ['uk', ['GB'], false],
    ['Turkey', ['TR'], false],
    ['US | Germany', ['US', 'DE'], false],
    ['US; Atlantis', ['US'], true],
    ['Global', [], true],
    ['', [], false],
  ])('%s', (cell, regions, unknown) => {
    expect(parseCountryCell(cell)).toEqual({ regions, unknown });
  });

  it("reads a name in the reader's language", () => {
    expect(parseCountryCell('Almanya', 'tr').regions).toEqual(['DE']);
  });

  it('counts the prompts naming a place we can not track once each', () => {
    const rows = read(OTHER_TOOL, 'Prompt,Country\na,Global\na,Mars\nb,US');
    expect(rows.unknownCountries).toBe(1);
    expect(rows.joined).toBe(1);
  });
});

describe('waitingRowsOf', () => {
  it('takes a place per country; once one does not fit, all after it wait', () => {
    const { prompts } = read(OTHER_TOOL, 'Prompt,Country\na,US\nb,"US,DE"\nc,US');
    const { rows } = previewRows(
      prompts,
      { existingTexts: [], freeSlots: -1 },
      { truncated: 0, extraColumns: false },
    );
    expect([...waitingRowsOf(rows, 2)]).toEqual([2, 3]);
    expect(waitingRowsOf(rows, 4).size).toBe(0);
    expect(waitingRowsOf(rows, -1).size).toBe(0);
  });
});
