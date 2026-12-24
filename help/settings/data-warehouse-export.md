---
title: Send your data to your warehouse every day
route: /dashboard/settings/integrations
keywords: [data warehouse export, s3 export, gcs export, bigquery export, bucket, dataset, snowflake, bigquery, daily export]
synonyms: [export to s3, export to google cloud storage, export to bigquery, load into bigquery, warehouse sync, databricks, redshift, send data to my bucket]
plan: enterprise
updated: 2026-12-24
last_checked: 2026-12-24
owner: Cihan
app_version: 0.4.0
approved: false
sources: [web/src/components/settings/warehouse-export-card.tsx, web/src/components/settings/warehouse-export-dialog.tsx, docs/guides/warehouse-export.mdx]
---
**Data warehouse export** writes each brand's day to your own Amazon S3 or Google Cloud Storage bucket every morning, after its daily tracking, or loads it straight into your Google BigQuery dataset. Snowflake, BigQuery, Databricks or Redshift read the files from a bucket. It comes with the Enterprise plan; on other plans the card shows what it does, with **Contact sales**.

## Connect a bucket

Admins open **Settings › Integrations** and click the **Data warehouse export** card, under **Data**. Click **Connect** and pick **Amazon S3**, **Google Cloud Storage** or **Google BigQuery**.

- **Amazon S3**: enter the bucket and its region. In your AWS console, create a role for another AWS account with the account ID and External ID shown, add the permission policy shown, then paste the role's ARN.
- **Google Cloud Storage**: enter the bucket, then give the service account shown the **Storage Object Creator** role on it, with the IAM condition shown. The condition keeps Ansvisor to your workspace's own folder, so no other workspace can write to your bucket. The bucket's access control must be **Uniform**.

No key or password is shared: Ansvisor can only add files. Click **Send test file**, then **Start daily export**.

## Load into BigQuery

Pick **Google BigQuery** and enter your project ID and dataset ID. In your Google Cloud console, create the dataset (any location works), add the label shown with your workspace's id, and give the service account shown the **BigQuery Data Editor** role on that dataset. Only the dataset's owner can add labels, so the label proves the dataset is yours: Ansvisor loads nothing into a dataset without it.

Click **Check dataset**: it creates the tables **answers** and **summary**. Then click **Start daily export**. Each morning each brand's day is replaced in place, so a day loaded twice holds its rows once. The tables are split by day and grouped by brand. **Open in BigQuery** opens the dataset, and the copy button beside each day copies a query for it.

## What each day's files hold

One file per brand per day with every AI answer: the prompt, platform, model, region, the answer text, whether the brand was named and where, sentiment, competitors (each with how the answer treats it: positive, neutral or negative) and sources. Each answer also lists the web searches the AI ran for it (fan-outs) and, for ChatGPT, the follow-up questions it suggested. A second, small file holds the day's summary per platform. Files are NDJSON by default, or CSV, both gzipped.

Tick **Also send the last 30 days** to start with history. **Column guide** in the panel lists every column.

## Check the files

The panel shows the last file, where files go, and every file of the last 30 days by day and brand. On BigQuery it shows the last load and its rows, under **Loads**. **No tracking** means the brand had no answers that day. **Write a past day…** writes a day again.

## When a file fails

If your bucket or dataset refuses a day, the card says **Needs attention** and the panel says why and what to check. On Google Cloud Storage, Ansvisor writes nothing to a bucket that also accepts files outside your workspace's folder: add the IAM condition and remove any older grant without it, then try again. Fix the access, then click **Try again now**: the missed days, up to 7 back, are written. **Pause** stops new files; **Disconnect** removes the connection. Files already in your bucket, and tables in your dataset, stay.
