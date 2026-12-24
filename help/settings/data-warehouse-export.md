---
title: Send your data to your warehouse every day
route: /dashboard/settings/integrations
keywords: [data warehouse export, s3 export, gcs export, bucket, snowflake, bigquery, daily export]
synonyms: [export to s3, export to google cloud storage, warehouse sync, databricks, redshift, send data to my bucket]
plan: enterprise
updated: 2026-12-24
last_checked: 2026-12-24
owner: Cihan
app_version: 0.4.0
approved: false
sources: [web/src/components/settings/warehouse-export-card.tsx, web/src/components/settings/warehouse-export-dialog.tsx, docs/guides/warehouse-export.mdx]
---
**Data warehouse export** writes each brand's day to your own Amazon S3 or Google Cloud Storage bucket every morning, after its daily tracking. Snowflake, BigQuery, Databricks or Redshift read the files from there. It comes with the Enterprise plan; on other plans the card shows what it does, with **Contact sales**.

## Connect a bucket

Admins open **Settings › Integrations** and click the **Data warehouse export** card, under **Data**. Click **Connect a bucket** and pick **Amazon S3** or **Google Cloud Storage**.

- **Amazon S3**: enter the bucket and its region. In your AWS console, create a role for another AWS account with the account ID and External ID shown, add the permission policy shown, then paste the role's ARN.
- **Google Cloud Storage**: enter the bucket, then give the service account shown the **Storage Object Creator** role on it, with the IAM condition shown. The condition keeps Ansvisor to your workspace's own folder, so no other workspace can write to your bucket. The bucket's access control must be **Uniform**.

No key or password is shared: Ansvisor can only add files. Click **Send test file**, then **Start daily export**.

## What each day's files hold

One file per brand per day with every AI answer: the prompt, platform, model, region, the answer text, whether the brand was named and where, sentiment, competitors (each with how the answer treats it: positive, neutral or negative) and sources. Each answer also lists the web searches the AI ran for it (fan-outs) and, for ChatGPT, the follow-up questions it suggested. A second, small file holds the day's summary per platform. Files are NDJSON by default, or CSV, both gzipped.

Tick **Also send the last 30 days** to start with history. **Column guide** in the panel lists every column.

## Check the files

The panel shows the last file, where files go, and every file of the last 30 days by day and brand. **No tracking** means the brand had no answers that day. **Write a past day…** writes a day again.

## When a file fails

If your bucket refuses a file, the card says **Needs attention** and the panel says why and what to check. On Google Cloud Storage, Ansvisor writes nothing to a bucket that also accepts files outside your workspace's folder: add the IAM condition, then try again. Fix the access, then click **Try again now**: the missed days, up to 7 back, are written. **Pause** stops new files; **Disconnect** removes the connection. Files already in your bucket stay.
