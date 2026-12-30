import { type ReactNode } from 'react';
import { Document, Font, Image, Page, pdf, StyleSheet, Text, View } from '@react-pdf/renderer';
import { withInter } from '@/lib/pdf-font';
import { pdfCanPrint } from '@/lib/reports/comment';
import type { ReportBar, SimulationReport } from '@/lib/simulation/download';
import type { PromptTable } from '@/lib/simulation/history';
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
  section: { marginTop: 18 },
  heading: { fontSize: 13, fontWeight: 700, marginBottom: 6 },
  small: { fontSize: 11, fontWeight: 700, marginTop: 12, marginBottom: 6 },
  share: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, marginBottom: 2 },
  number: { fontSize: 26, fontWeight: 700 },
  numberLabel: { fontSize: 11, marginBottom: 4 },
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
  block: { marginTop: 22, borderTopWidth: 1.5, borderTopColor: TEXT, paddingTop: 10 },
  band: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f3f4f6',
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  column: { fontSize: 8, color: MUTED },
  cell: { alignItems: 'center', textAlign: 'center' },
  last: { width: 64, textAlign: 'right' },
  pill: { borderRadius: 8, paddingVertical: 2, paddingHorizontal: 7, fontSize: 9 },
  head: { fontSize: 8, fontWeight: 700, color: MUTED },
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
  questions: string;
  question: string;
  share: string;
  rival: string;
  tries: string;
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

/** A heading that never stays alone at the bottom of a page. */
const Small = ({ children }: { children: ReactNode }) => (
  <Text style={styles.small} minPresenceAhead={40}>
    {children}
  </Text>
);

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
  const report = printable(given, labels.notHere);
  const look = reportLook(branding);
  return (
    <Frame {...report} branding={branding} fontFamily={fontFamily}>
      {report.sections.map((section) => (
        <View key={section.heading} style={styles.section}>
          <View wrap={false}>
            <Text style={styles.heading}>{section.heading}</Text>
            <View style={styles.share}>
              <Text style={[styles.number, { color: look.textAccent }]}>{section.share}</Text>
              <Text style={styles.numberLabel}>{section.shareLabel}</Text>
            </View>
            <Text style={[styles.note, { marginBottom: 8 }]}>{section.note}</Text>
            <Bars bars={section.brands} accent={look.accent} />
          </View>
          {section.reasons.length > 0 && (
            <View wrap={false}>
              <Small>{labels.reasons}</Small>
              <Bars bars={section.reasons} accent={look.accent} />
            </View>
          )}
          <Small>{labels.questions}</Small>
          <View style={styles.row} minPresenceAhead={30}>
            <Text style={[styles.head, { flex: 1 }]}>{labels.question}</Text>
            <Text style={[styles.head, { width: 60, textAlign: 'right' }]}>{labels.share}</Text>
            <Text style={[styles.head, { width: 170, paddingLeft: 16 }]}>{labels.rival}</Text>
          </View>
          {section.questions.map((q, i) => (
            <View key={i} style={styles.row} wrap={false}>
              <Text style={{ flex: 1 }}>{q.text}</Text>
              <Text style={{ width: 60, textAlign: 'right', fontWeight: 700 }}>{q.share}</Text>
              <Text style={{ width: 170, paddingLeft: 16, color: MUTED }}>{q.rival}</Text>
            </View>
          ))}
        </View>
      ))}

      {report.tries.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.heading} minPresenceAhead={60}>
            {labels.tries}
          </Text>
          {report.tries.map((made, i) => (
            <View key={i} style={styles.row} wrap={false}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text>{made.question}</Text>
                <Text style={[styles.note, { marginTop: 2 }]}>{made.changes}</Text>
              </View>
              <View style={{ width: 170 }}>
                <Text style={{ fontWeight: 700 }}>{made.result}</Text>
                <Text style={[styles.note, { marginTop: 2 }]}>{made.verdict}</Text>
              </View>
            </View>
          ))}
        </View>
      )}
    </Frame>
  );
}

/** A stronger tint: chosen more often. */
const tint = (share: number) =>
  share >= 40 ? '#fcd34d' : share >= 20 ? '#fde68a' : share >= 5 ? '#fef3c7' : '#f3f4f6';

/** Platforms an upright page has room for. */
const UPRIGHT = 5;
/** A platform's column: all the same, however many there are. */
const cellWidth = (count: number) => (count > UPRIGHT ? Math.min(58, 480 / count) : 58);

/** Prompts with a column for each platform. */
function PromptTableView({ table, question }: { table: PromptTable; question: string }) {
  const width = cellWidth(table.platforms.length);
  return (
    <View style={styles.block}>
      <View wrap={false} minPresenceAhead={60}>
        <Text style={styles.heading}>{table.heading}</Text>
        <Text style={[styles.note, { marginBottom: 6 }]}>{table.note}</Text>
        <View style={styles.band}>
          <Text style={[styles.column, { flex: 1 }]}>{question}</Text>
          {table.platforms.map((name) => (
            <Text key={name} style={[styles.column, styles.cell, { width }]}>
              {name}
            </Text>
          ))}
          <Text style={[styles.column, styles.last]}>{table.last}</Text>
        </View>
      </View>
      {table.rows.map((row, i) => (
        <View key={i} style={[styles.row, { paddingHorizontal: 6 }]} wrap={false}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text>{row.text}</Text>
            {row.scope !== '' && (
              <Text style={[styles.note, { fontSize: 8, marginTop: 1 }]}>{row.scope}</Text>
            )}
          </View>
          {row.cells.map((cell, at) => (
            <View key={at} style={[styles.cell, { width }]}>
              {cell ? (
                <Text style={[styles.pill, { backgroundColor: tint(cell.share) }]}>
                  {cell.value}
                </Text>
              ) : (
                <Text style={styles.note}>–</Text>
              )}
            </View>
          ))}
          <Text style={[styles.last, styles.note]}>{row.last}</Text>
        </View>
      ))}
    </View>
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
  labels: { question: string; notHere: string },
  branding: ReportBranding | null,
  fontDir = '/fonts',
): Promise<Blob> =>
  withInter('SimulationInter', fontDir, (fontFamily) => {
    const { tables, ...report } = printable(given, labels.notHere);
    return pdf(
      <Frame
        {...report}
        branding={branding}
        fontFamily={fontFamily}
        wide={tables.some((table) => table.platforms.length > UPRIGHT)}
      >
        {tables.map((table) => (
          <PromptTableView key={table.heading} table={table} question={labels.question} />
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
