---
title: Export a filtered view to Google Sheets
route: /dashboard/settings/integrations
keywords: [google sheets, export, spreadsheet, filtered rows]
synonyms: [export prompts, export citations, export opportunities, send to sheets]
plan: all
updated: 2026-12-26
last_checked: 2026-12-26
owner: Cihan
app_version: 0.4.0
approved: false
sources: [web/src/components/google-sheets-export.tsx, web/src/lib/sheets-table.ts]
---

Send the rows and columns of a filtered Tracked Prompts, Citations or Content Opportunities view to Google Sheets. The export has the same rows as Export CSV, laid out for reading: column names and labels in your language, dates as dates, and a header row that stays in view.

## Connect your Google account

Each person connects their own Google account in **Settings > Integrations > Google Sheets**. It is yours alone: teammates see their own connection there, and no one else can use or disconnect yours. Anyone who can see a brand can export its reports this way. Ansvisor asks Google only for access to the spreadsheets it creates for you, not to the rest of your Drive. On a self-hosted installation, the card says when Google Sheets needs setting up.

## Export a report

Apply the filters you want and choose the **Export to Google Sheets** icon beside Export CSV. Leave the address empty to create a new spreadsheet in your Drive, named after the report in your language. To add to a spreadsheet an earlier export made, paste its address. Each export adds a new tab, and your other tabs stay as they are. Choose **Open exported sheet** to see it. Next time, the same view offers the last spreadsheet you used in this browser. One export takes up to 10,000 rows.
