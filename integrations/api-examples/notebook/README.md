# Analyse stored AI answers (Jupyter notebook)

`ai-answers.ipynb` reads every AI answer Ansvisor stored for one brand in a date range, from the [Metrics API](https://docs.ansvisor.com/api-reference/metrics#ai-answers) `answers` endpoint, and shows:

- the mention rate per AI platform: the share of answers that name the brand
- the mention rate week by week, overall and per platform
- the competitors named most often
- the most cited domains

Every rate comes with the number of answers it rests on.

![Three charts: mention rate per platform, mention rate per week, and the competitors and domains found in most answers](charts.png)

_The charts above were made from invented data (`fake_api.py` in this folder), not from a real brand._

## Setup

It needs Python 3.9 or newer.

1. Install the packages, and Jupyter to open the notebook:

   ```bash
   pip install pandas matplotlib requests
   pip install notebook
   ```

2. Create an API key in Ansvisor under **Settings → MCP & API Keys**. The key starts with `ans_` and is shown only once.
3. Export the key and your brand's id in your shell:

   ```bash
   export ANSVISOR_API_KEY=ans_...
   export ANSVISOR_BRAND_ID=<brand-uuid>
   ```

   Don't know the id? Leave `ANSVISOR_BRAND_ID` out: the notebook stops and lists your brands with their ids.

## Environment variables

| Variable             | Required | Description                                                                                              |
| -------------------- | :------: | -------------------------------------------------------------------------------------------------------- |
| `ANSVISOR_API_KEY`   |   Yes    | Your API key (`ans_...`)                                                                                 |
| `ANSVISOR_BRAND_ID`  |   Yes    | The brand's UUID                                                                                         |
| `ANSVISOR_BASE_URL`  |    No    | Web app URL. Defaults to `https://app.ansvisor.com`. Set it to your own install's URL when self-hosting. |
| `ANSVISOR_DATE_FROM` |    No    | First day, inclusive, `YYYY-MM-DD` (UTC). Default: the Monday 7 weeks before the week of the last day.   |
| `ANSVISOR_DATE_TO`   |    No    | Last day, inclusive, `YYYY-MM-DD` (UTC). Default: yesterday (UTC).                                       |

The key is sent only to `ANSVISOR_BASE_URL`, in the `Authorization` header.

## Run it

From the same shell:

```bash
jupyter notebook integrations/api-examples/notebook/ai-answers.ipynb
```

Then choose **Run → Run All Cells**.

## Try it without a key

`fake_api.py` is a small local stand-in for the API with invented data. Start it, and paste the lines it prints into another terminal:

```bash
python integrations/api-examples/notebook/fake_api.py
```

## Errors

| Message                               | What to do                                                                                        |
| ------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `ANSVISOR_API_KEY is not set`         | Export the key, then start Jupyter again from the same shell.                                     |
| `ANSVISOR_BRAND_ID is not set`        | Set it to one of the ids in the message.                                                          |
| `No answers between ...`              | Choose a range in which the brand was tracked.                                                    |
| `401 Unauthorized`                    | The key is wrong, or it was revoked. Create a new one.                                            |
| `404 Not Found ... (Brand not found)` | The brand id is not in your organization.                                                         |
| `Too many requests: waiting ...`      | Nothing: the notebook waits as long as the API asks, then goes on. It gives up after 5 waits.     |
| `5xx server error`                    | Ansvisor failed to answer. Try again later.                                                       |
| `cannot reach <url>`                  | Check `ANSVISOR_BASE_URL` and your network.                                                       |
| `<url> redirects elsewhere`           | Set `ANSVISOR_BASE_URL` to the address the web app ends up at (for example `https`, not `http`).  |

## Tests

The test runs every code cell, top to bottom, against `fake_api.py`, so it needs neither a live install, a key nor Jupyter. It also fails if the notebook is committed with outputs:

```bash
python integrations/api-examples/notebook/test_ai_answers.py
```

Before you commit a change, choose **Edit → Clear Outputs of All Cells** and save: the outputs hold your brand's data.
