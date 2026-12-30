import { type ReactNode } from 'react';
import { Document, Font, Image, Page, pdf, StyleSheet, Text, View } from '@react-pdf/renderer';
import { withInter } from '@/lib/pdf-font';
import { pdfCanPrint } from '@/lib/reports/comment';
import type { ReportBar, SimulationReport } from '@/lib/simulation/download';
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
    <Document
      title={`${report.title} · ${report.brand}`}
      author={look.author}
      creator={look.author}
    >
      <Page size="A4" style={[styles.page, { fontFamily }]}>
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
        <Text style={styles.title}>{report.title}</Text>
        <Text style={styles.subtitle}>
          {report.brand} · {report.days}
        </Text>
        <View style={[styles.rule, { backgroundColor: look.accent }]} />
        {report.notes.map((note) => (
          <Text key={note} style={styles.note}>
            {note}
          </Text>
        ))}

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

        <View style={styles.footer} fixed>
          <Text>{look.footer ?? ''}</Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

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
