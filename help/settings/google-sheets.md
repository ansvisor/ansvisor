---
title: Export a filtered view to Google Sheets
route: /dashboard/settings/integrations
keywords: [google sheets, export, spreadsheet, filtered rows]
synonyms: [export prompts, export citations, export opportunities]
plan: all
updated: 2026-11-26
last_checked: 2026-11-26
owner: Cihan
app_version: 0.3.0
approved: false
sources: [web/src/components/google-sheets-export.tsx]
---

Export the rows and columns of a filtered Tracked Prompts, Citations or Content Opportunities report to Google Sheets.

## Connect Google Sheets

An admin or manager can connect their Google account in **Settings > Integrations**. In **Brand settings > Integrations**, choose the sign-in for this brand. The person who authorized that sign-in can use it to export reports for brands they can see. A sign-in from before personal authorization was available must be reconnected. On a self-hosted installation, the card shows when Google Sheets needs configuration.

## Export a report

Apply filters and choose **Export to Google Sheets**. Export up to 10,000 data rows at a time. Leave the address empty to create a spreadsheet in your Drive, or paste the address of a spreadsheet you can edit. Each export makes a new tab. Choose **Open exported sheet** to see the result. The next export from the same view offers the last spreadsheet used in this browser for this brand and sign-in.
