# Ansvisor n8n Workflow Templates

Ready-to-import workflow JSON templates for the `n8n-nodes-ansvisor` community package. Every template ships inactive, contains no secrets or real webhook URLs, and includes sticky notes explaining each step.

## Workflows

| File | Trigger | Action | Credentials / Placeholders |
|---|---|---|---|
| [weekly-visibility-to-slack.json](./weekly-visibility-to-slack.json) | Schedule (Mondays, 09:00) | Reads 7-day `visibility.getSummary` and posts to Slack (optional email note) | `Ansvisor API`, `Slack API`, `REPLACE_WITH_BRAND_ID`, `REPLACE_WITH_SLACK_CHANNEL_ID` |
| [content-opportunity-to-notion.json](./content-opportunity-to-notion.json) | `Ansvisor Trigger` (`opportunity.sent`) | Creates a Notion database page with opportunity details | `Ansvisor Webhook Secret API`, `Notion API`, `REPLACE_WITH_NOTION_DATABASE_ID` |
| [tracking-run-to-google-sheets.json](./tracking-run-to-google-sheets.json) | `Ansvisor Trigger` (`tracking_run.completed`) | Appends a tracking run log row to Google Sheets | `Ansvisor Webhook Secret API`, `Google Sheets OAuth2`, `REPLACE_WITH_SPREADSHEET_ID`, `REPLACE_WITH_SHEET_NAME` |
| [daily-pulse-to-teams.json](./daily-pulse-to-teams.json) | Schedule (daily, 08:30) | Reads previous-day `visibility.getSummary` and posts JSON to Microsoft Teams | `Ansvisor API`, `https://REPLACE_WITH_TEAMS_INCOMING_WEBHOOK_URL`, `REPLACE_WITH_BRAND_ID` |

## Import steps

1. Install `n8n-nodes-ansvisor` in your n8n instance (see [`../README.md`](../README.md)).
2. Open n8n and create a new workflow.
3. Choose **... → Import from File** and select one of the JSON files above.
4. Configure the listed credentials and replace every `REPLACE_WITH_...` placeholder.
5. For webhook-triggered templates, activate the workflow, copy the **Ansvisor Trigger** Production URL, and paste it into **Content → Configure Webhook** for the matching brand with the corresponding event enabled (`opportunity.sent` or `tracking_run.completed`).
6. Test with a manual execution or **Test Webhook** before leaving the workflow active.

## Validation note

These templates were validated structurally against the `n8n-nodes-ansvisor` node definitions (`Ansvisor.node.ts`, `AnsvisorTrigger.node.ts`) and webhook payload documentation (`docs/api-reference/webhooks.mdx`): valid JSON, required top-level n8n keys, unique node IDs and names, valid connection targets, matching credential/event/parameter names, and no real credentials or URLs. They have not been executed inside a live Docker n8n instance in this environment, so verify node versions and credential bindings after importing.
