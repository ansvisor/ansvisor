# Public Metrics API examples

Small programs that call the [Public Metrics API](https://docs.ansvisor.com/api-reference/metrics). Each one uses only its language's standard library, except the notebook, which needs pandas, matplotlib and requests. They all read `ANSVISOR_API_KEY` (and optional `ANSVISOR_BASE_URL`), and have their own tests that run against a local fake of the API.

| Folder                   | Language              | What it does                                                                                       |
| ------------------------ | --------------------- | -------------------------------------------------------------------------------------------------- |
| [`python/`](python/)     | Python 3.9+           | Lists your brands, and exports `visibility-trend` and `prompt-performance` to CSV.                 |
| [`php/`](php/)           | PHP 8.1+ (curl)       | The same CSV export as the Python example.                                                         |
| [`go/`](go/)             | Go 1.22+              | The same CSV export as the Python example.                                                         |
| [`node/`](node/)         | Node.js               | Prints a Markdown summary of one brand's week against the week before.                             |
| [`notebook/`](notebook/) | Jupyter (Python 3.9+) | Charts from the stored AI answers: mention rate per platform and week, competitors, cited domains. |

Create an API key in Ansvisor under **Settings → MCP & API Keys**. Set `ANSVISOR_BASE_URL` to your own install's web app URL when you self-host (for example `http://localhost:3000` for the [quickstart](https://docs.ansvisor.com/self-host/quickstart)).
