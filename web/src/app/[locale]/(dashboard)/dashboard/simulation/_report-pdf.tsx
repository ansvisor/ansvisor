import { Fragment, type ReactNode } from 'react';
import { Document, Font, Image, Page, pdf, StyleSheet, Text, View } from '@react-pdf/renderer';
import { withInter } from '@/lib/pdf-font';
import { pdfCanPrint } from '@/lib/reports/comment';
import type { ReportBar, SimulationReport } from '@/lib/simulation/download';
import type { PromptTable, TableLine } from '@/lib/simulation/prompt-table';
import { reportLook, type ReportBranding } from '@/lib/white-label/kit';

/**
 * A simulation's report as a PDF, in the look of the Reports page's: the
 * white label kit's logo, color and footer when one is in use. It draws the
 * words it is given (simulationReport) and works nothing out.
 */

// Word-splitting hyphenation looks broken in tables; wrap whole words only.
Font.registerHyphenationCallback((word) => [word]);

const TEXT = '#111827';
const MUTED = '#6b7280';
const BORDER = '#e5e7eb';
const RIVAL = '#cbd5e1';

const styles = StyleSheet.create({
  page: { fontSize: 10, color: TEXT, paddingTop: 40, paddingHorizontal: 40, paddingBottom: 56 },
  logos: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 14 },
  logo: { height: 28, maxWidth: 160, objectFit: 'contain' },
  company: { fontSize: 11, fontWeight: 700 },
  title: { fontSize: 18, fontWeight: 700 },
  subtitle: { color: MUTED, marginTop: 4 },
  rule: { height: 2, marginTop: 10, marginBottom: 12 },
  note: { fontSize: 9, color: MUTED, lineHeight: 1.45 },
  heading: { fontSize: 15, fontWeight: 700, marginBottom: 4 },
  small: { fontSize: 11, fontWeight: 700, marginBottom: 3 },
  headline: { fontSize: 13, fontWeight: 700, marginTop: 4, marginBottom: 3 },
  bar: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  barLabel: { width: 190, paddingRight: 8 },
  track: { flex: 1, height: 6, backgroundColor: '#f3f4f6', borderRadius: 3 },
  fill: { height: 6, borderRadius: 3 },
  value: { width: 40, textAlign: 'right', fontWeight: 700 },
  row: {
    flexDirection: 'row',
    borderBottomWidth: 0.5,
    borderBottomColor: BORDER,
    paddingVertical: 5,
  },
  /** On what can't be broken: on more, its line could end a page alone. */
  block: { marginTop: 26, borderTopWidth: 1.5, borderTopColor: TEXT, paddingTop: 12 },
  inside: { marginTop: 18 },
  scope: { marginTop: 14, backgroundColor: '#f9fafb', borderRadius: 6, padding: 10 },
  scopeLine: { flexDirection: 'row', marginVertical: 2 },
  scopeLabel: { width: 90, color: MUTED },
  columns: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f3f4f6',
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  column: { fontSize: 8, color: MUTED },
  band: {
    fontSize: 9,
    fontWeight: 700,
    backgroundColor: '#e5e7eb',
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  cell: { alignItems: 'center', textAlign: 'center' },
  last: { width: 110, paddingLeft: 8, textAlign: 'left' },
  pill: { borderRadius: 8, paddingVertical: 2, paddingHorizontal: 7, fontSize: 9 },
  footer: {
    position: 'absolute',
    bottom: 24,
    left: 40,
    right: 40,
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 0.5,
    borderTopColor: BORDER,
    paddingTop: 6,
    fontSize: 7,
    color: MUTED,
  },
});

/** The report's own headings. */
export interface ReportPdfLabels {
  reasons: string;
  jobs: string;
  jobsHelp: string;
  tries: string;
  how: string;
  /** Stands for a text whose letters the font has no shapes for. */
  notHere: string;
}

function Bars({ bars, accent }: { bars: ReportBar[]; accent: string }) {
  return bars.map((bar, i) => (
    <View key={i} style={styles.bar} wrap={false}>
      <Text style={[styles.barLabel, { fontWeight: bar.own ? 700 : 400 }]}>{bar.label}</Text>
      <View style={styles.track}>
        <View
          style={[
            styles.fill,
            { width: `${Math.min(100, bar.length)}%`, backgroundColor: bar.own ? accent : RIVAL },
          ]}
        />
      </View>
      <Text style={styles.value}>{bar.value}</Text>
    </View>
  ));
}

/** Every text of the report the font can draw; `instead` for the others. */
function printable<T>(value: T, instead: string): T {
  if (typeof value === 'string') return (pdfCanPrint(value) ? value : instead) as T;
  if (Array.isArray(value)) return value.map((v) => printable(v, instead)) as T;
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => [key, printable(v, instead)]),
    ) as T;
  return value;
}

/** The page every file has: the logos, the title, what it is, and the footer. */
function Frame({
  title,
  brand,
  days,
  notes,
  branding,
  fontFamily,
  wide = false,
  children,
}: {
  title: string;
  brand: string;
  days: string;
  notes: string[];
  branding: ReportBranding | null;
  fontFamily: string;
  /** On its side, for tables with many columns. */
  wide?: boolean;
  children: ReactNode;
}) {
  const look = reportLook(branding);
  return (
    <Document title={`${title} · ${brand}`} author={look.author} creator={look.author}>
      <Page
        size="A4"
        orientation={wide ? 'landscape' : 'portrait'}
        style={[styles.page, { fontFamily }]}
      >
        {branding && (
          <View style={styles.logos}>
            {branding.logo ? (
              // eslint-disable-next-line jsx-a11y/alt-text -- a PDF image has no alt text
              <Image src={branding.logo} style={styles.logo} />
            ) : (
              <Text style={styles.company}>{branding.companyName ?? ''}</Text>
            )}
            {branding.clientLogo && (
              // eslint-disable-next-line jsx-a11y/alt-text -- a PDF image has no alt text
              <Image src={branding.clientLogo} style={styles.logo} />
            )}
          </View>
        )}
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.subtitle}>
          {brand} · {days}
        </Text>
        <View style={[styles.rule, { backgroundColor: look.accent }]} />
        {notes.map((note) => (
          <Text key={note} style={styles.note}>
            {note}
          </Text>
        ))}

        {children}
        <View style={styles.footer} fixed>
          <Text>{look.footer ?? ''}</Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

/** A stronger tint: chosen more often. */
const tint = (share: number) =>
  share >= 40 ? '#fcd34d' : share >= 20 ? '#fde68a' : share >= 5 ? '#fef3c7' : '#f3f4f6';

/** Platforms an upright page has room for. */
const UPRIGHT = 4;
const isWide = (tables: PromptTable[]) => tables.some((t) => t.platforms.length > UPRIGHT);
/** A platform's column: all the same, however many there are. */
const cellWidth = (count: number) => (count > UPRIGHT ? Math.min(58, 480 / count) : 58);

/** Letters of the last column's width: an address is one long word, cut after a slash or a dash. */
const ADDRESS = 22;
function cutAddress(text: string): string {
  if (text.includes(' ') || text.length <= ADDRESS) return text;
  const lines = [''];
  for (const piece of text.match(/[^/-]+[/-]*|[/-]+/g) ?? []) {
    if (lines.at(-1)!.length + piece.length > ADDRESS && lines.at(-1)) lines.push('');
    let rest = lines.pop()! + piece;
    for (; rest.length > ADDRESS; rest = rest.slice(ADDRESS)) lines.push(rest.slice(0, ADDRESS));
    lines.push(rest);
  }
  return lines.join('\n');
}

/** The big heading of a part: a strong line over it, and what it tells under it. */
const PartHeading = ({ heading, note }: { heading: string; note?: string }) => (
  <>
    <Text style={styles.heading}>{heading}</Text>
    {note && <Text style={[styles.note, { marginBottom: 6 }]}>{note}</Text>}
  </>
);

function Line({ line, width, last }: { line: TableLine; width: number; last: boolean }) {
  return (
    <View style={[styles.row, { paddingHorizontal: 6 }]} wrap={false}>
      <View style={{ flex: 1, paddingRight: 8 }}>
        <Text>{line.text}</Text>
        {line.scope !== '' && (
          <Text style={[styles.note, { fontSize: 8, marginTop: 1 }]}>{line.scope}</Text>
        )}
      </View>
      {line.cells.map((cell, at) => (
        <View key={at} style={[styles.cell, { width }]}>
          {cell && cell.share !== null ? (
            <Text style={[styles.pill, { backgroundColor: tint(cell.share) }]}>{cell.value}</Text>
          ) : (
            <Text style={[styles.note, { fontSize: 8 }]}>{cell?.value ?? '–'}</Text>
          )}
        </View>
      ))}
      {last && (
        <Text style={[styles.last, styles.note, { fontSize: 8 }]}>{cutAddress(line.last)}</Text>
      )}
    </View>
  );
}

/** A table with a column for each platform: a part of its own, or inside one. */
function TableView({ table, inside = false }: { table: PromptTable; inside?: boolean }) {
  const width = cellWidth(table.platforms.length);
  const last = table.last !== null;
  const band = (text: string | null) => text !== null && <Text style={styles.band}>{text}</Text>;
  const line = (one: TableLine | undefined) => one && <Line line={one} width={width} last={last} />;
  return (
    <View>
      {/* The heading and its columns stay with the first line, and so does a band. */}
      <View style={inside ? styles.inside : styles.block} wrap={false}>
        {inside ? (
          <>
            <Text style={styles.small}>{table.heading}</Text>
            <Text style={[styles.note, { marginBottom: 6 }]}>{table.note}</Text>
          </>
        ) : (
          <PartHeading heading={table.heading} note={table.note} />
        )}
        <View style={styles.columns}>
          <Text style={[styles.column, { flex: 1 }]}>{table.first}</Text>
          {table.platforms.map((name) => (
            <Text
              key={name}
              style={[styles.column, styles.cell, { width, fontSize: width < 50 ? 6.5 : 8 }]}
            >
              {name}
            </Text>
          ))}
          {last && <Text style={[styles.column, styles.last]}>{table.last}</Text>}
        </View>
        {band(table.groups[0].band)}
        {line(table.groups[0].lines[0])}
      </View>
      {table.groups.map((group, i) => (
        <View key={i}>
          {i > 0 && (
            <View wrap={false}>
              {band(group.band)}
              {line(group.lines[0])}
            </View>
          )}
          {group.lines.slice(1).map((one, at) => (
            <Fragment key={at}>{line(one)}</Fragment>
          ))}
        </View>
      ))}
    </View>
  );
}

function ReportPdf({
  report: given,
  labels,
  branding,
  fontFamily,
}: {
  report: SimulationReport;
  labels: ReportPdfLabels;
  branding: ReportBranding | null;
  fontFamily: string;
}) {
  const { scope, sections, all, tries, how, ...frame } = printable(given, labels.notHere);
  const look = reportLook(branding);
  return (
    <Frame
      {...frame}
      branding={branding}
      fontFamily={fontFamily}
      wide={isWide(sections.flatMap((s) => s.tables))}
    >
      <View style={styles.scope} wrap={false}>
        {scope.map(({ label, value }) => (
          <View key={label} style={styles.scopeLine}>
            <Text style={styles.scopeLabel}>{label}</Text>
            <Text style={{ flex: 1 }}>{value}</Text>
          </View>
        ))}
      </View>

      {sections.map((section) => (
        <View key={section.heading}>
          <View style={styles.block} wrap={false}>
            <PartHeading heading={section.heading} note={section.note} />
            <Text style={[styles.headline, { color: look.textAccent }]}>{section.headline}</Text>
            <Text style={[styles.note, { marginBottom: 10 }]}>{section.detail}</Text>
            <Bars bars={section.brands} accent={look.accent} />
            <Text style={styles.note}>{section.brandsNote}</Text>
          </View>
          {section.reasons.length > 0 && (
            <View style={styles.inside} wrap={false}>
              <Text style={[styles.small, { marginBottom: 6 }]}>{labels.reasons}</Text>
              <Bars bars={section.reasons} accent={look.accent} />
            </View>
          )}
          {section.jobs.length > 0 && (
            <View style={styles.inside} wrap={false}>
              <Text style={styles.small}>{labels.jobs}</Text>
              {section.jobs.map((job, i) => (
                <View key={i} style={styles.row}>
                  <View style={{ flex: 1, paddingRight: 12 }}>
                    <Text>{`${i + 1}. ${job.text}`}</Text>
                    <Text style={[styles.note, { marginTop: 2 }]}>{job.where}</Text>
                    {job.steps.map((step) => (
                      <Text key={step} style={[styles.note, { marginTop: 2 }]}>
                        {step}
                      </Text>
                    ))}
                  </View>
                  <Text style={{ width: 90, textAlign: 'right' }}>{job.effect}</Text>
                </View>
              ))}
              <Text style={[styles.note, { marginTop: 4 }]}>{labels.jobsHelp}</Text>
            </View>
          )}
          {section.tables.map((table) => (
            <TableView key={table.heading} table={table} inside />
          ))}
        </View>
      ))}

      {all && <TableView table={all} />}

      {tries.length > 0 && (
        <View>
          {tries.map((made, i) => (
            <View key={i} style={i === 0 ? styles.block : {}} wrap={false}>
              {i === 0 && <PartHeading heading={labels.tries} />}
              <View style={styles.row}>
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <Text>{made.question}</Text>
                  <Text style={[styles.note, { marginTop: 2 }]}>{made.changes}</Text>
                </View>
                <View style={{ width: 170 }}>
                  <Text style={{ fontWeight: 700 }}>{made.result}</Text>
                  <Text style={[styles.note, { marginTop: 2 }]}>{made.verdict}</Text>
                </View>
              </View>
            </View>
          ))}
        </View>
      )}

      {how && (
        <View style={styles.block} wrap={false}>
          <PartHeading heading={labels.how} />
          <Text style={[styles.note, { color: TEXT }]}>{how}</Text>
        </View>
      )}
    </Frame>
  );
}

export interface TablesReport {
  title: string;
  brand: string;
  days: string;
  notes: string[];
  tables: PromptTable[];
}

/** A list of prompts as a PDF. */
export const tablesPdf = (
  given: TablesReport,
  /** Stands for a text whose letters the font has no shapes for. */
  notHere: string,
  branding: ReportBranding | null,
  fontDir = '/fonts',
): Promise<Blob> =>
  withInter('SimulationInter', fontDir, (fontFamily) => {
    const { tables, ...report } = printable(given, notHere);
    return pdf(
      <Frame {...report} branding={branding} fontFamily={fontFamily} wide={isWide(tables)}>
        {tables.map((table) => (
          <TableView key={table.heading} table={table} />
        ))}
      </Frame>,
    ).toBlob();
  });

/** The report's PDF. `fontDir` holds Inter: the app's /fonts in the browser. */
export const simulationPdf = (
  report: SimulationReport,
  labels: ReportPdfLabels,
  branding: ReportBranding | null,
  fontDir = '/fonts',
): Promise<Blob> =>
  withInter('SimulationInter', fontDir, (fontFamily) =>
    pdf(
      <ReportPdf report={report} labels={labels} branding={branding} fontFamily={fontFamily} />,
    ).toBlob(),
  );
