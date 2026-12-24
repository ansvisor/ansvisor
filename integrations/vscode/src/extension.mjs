// The VS Code side: checks the open HTML or Markdown file on save and on the
// "Ansvisor: Check AI readiness" command, lists what to fix in the Problems
// panel and shows the score in the status bar. build.mjs bundles it, with the
// audit rules and the Markdown parser, into dist/extension.js.
import * as vscode from "vscode";
import { checkDocument, formatOf, pageUrl } from "./check.mjs";

const COMMAND = "ansvisor.checkAiReadiness";

/** @param {vscode.ExtensionContext} context */
export function activate(context) {
  const diagnostics = vscode.languages.createDiagnosticCollection("ansvisor");
  const status = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    100,
  );
  status.command = COMMAND;
  /** The last score of each checked file, by URI. */
  const scores = new Map();

  const showStatus = () => {
    const editor = vscode.window.activeTextEditor;
    const document = editor?.document;
    if (!document || !formatOf(document.languageId, document.fileName))
      return status.hide();
    const score = scores.get(document.uri.toString());
    if (score === undefined) {
      status.text = vscode.l10n.t("$(checklist) AI readiness");
      status.tooltip = vscode.l10n.t("Check this file for AI readiness");
    } else if (score === null) {
      status.text = vscode.l10n.t("$(checklist) AI readiness: –");
      status.tooltip = vscode.l10n.t("Nothing could be scored in this file");
    } else {
      status.text = vscode.l10n.t("$(checklist) AI readiness: {0}/100", score);
      status.tooltip = vscode.l10n.t(
        "Ansvisor AI readiness score for this file. What to fix is in the Problems panel. Click to check again.",
      );
    }
    status.show();
  };

  /** @param {vscode.TextDocument} document */
  const check = async (document) => {
    const format = formatOf(document.languageId, document.fileName);
    if (!format) return false;
    const siteUrl = vscode.workspace
      .getConfiguration("ansvisor", document)
      .get("siteUrl");
    const relative = vscode.workspace
      .asRelativePath(document.uri, false)
      .replace(/\\/g, "/");
    try {
      const { score, findings } = await checkDocument({
        text: document.getText(),
        format,
        url: pageUrl(siteUrl, relative),
      });
      diagnostics.set(
        document.uri,
        findings.map((finding) => {
          const line = document.lineAt(
            Math.min(finding.line, document.lineCount - 1),
          );
          const range = new vscode.Range(
            line.lineNumber,
            line.firstNonWhitespaceCharacterIndex,
            line.lineNumber,
            line.range.end.character,
          );
          const item = new vscode.Diagnostic(
            range,
            finding.message,
            finding.severity === "warning"
              ? vscode.DiagnosticSeverity.Warning
              : vscode.DiagnosticSeverity.Information,
          );
          item.source = "Ansvisor";
          item.code = finding.key;
          return item;
        }),
      );
      scores.set(document.uri.toString(), score);
    } catch (error) {
      diagnostics.delete(document.uri);
      scores.delete(document.uri.toString());
      vscode.window.showErrorMessage(
        vscode.l10n.t(
          "Ansvisor could not check this file: {0}",
          String(error?.message ?? error),
        ),
      );
    }
    showStatus();
    return true;
  };

  context.subscriptions.push(
    diagnostics,
    status,
    vscode.commands.registerCommand(COMMAND, async () => {
      const document = vscode.window.activeTextEditor?.document;
      if (!document || !(await check(document)))
        vscode.window.showInformationMessage(
          vscode.l10n.t(
            "Open an HTML or Markdown file to check its AI readiness.",
          ),
        );
    }),
    vscode.workspace.onDidSaveTextDocument((document) => {
      if (
        vscode.workspace
          .getConfiguration("ansvisor", document)
          .get("checkOnSave", true)
      )
        check(document);
    }),
    vscode.workspace.onDidCloseTextDocument((document) => {
      diagnostics.delete(document.uri);
      scores.delete(document.uri.toString());
    }),
    vscode.window.onDidChangeActiveTextEditor(showStatus),
  );
  showStatus();
}

export function deactivate() {}
