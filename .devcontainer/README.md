# Dev Container

Open the repo in [GitHub Codespaces](https://codespaces.new/ansvisor/ansvisor?quickstart=1)
or in VS Code with the Dev Containers extension. When the container is created,
`post-create.sh` runs `bash scripts/quickstart.sh --detach`:

1. A local Supabase starts in Docker (docker-in-docker) with every migration and
   the demo data from `supabase/seed.sql`.
2. `web/.env.local` and `server/.env` are written for that local database.
3. The web app starts on port 3000 and the API server on port 8080.

Sign in with **demo@ansvisor.local** / **demo123**. Logs are in `.quickstart/`.

## Ports

| Port  | What                                    |
| ----- | --------------------------------------- |
| 3000  | Web app                                 |
| 8080  | API server started by the quickstart    |
| 54321 | Supabase API: the browser signs in here |
| 54323 | Supabase Studio                         |
| 80    | API server when you run `npm run dev`   |

Signing in calls the local Supabase API from your browser at
`http://127.0.0.1:54321`, so port 54321 must be on your own `localhost`.
VS Code (desktop) connected to the Codespace forwards it that way. In the
browser editor, forward the ports from your own terminal instead:

```bash
gh codespace ports forward 3000:3000 54321:54321 8080:8080
```

and open http://localhost:3000. Keep the ports private: the demo uses local
development keys.

## After a restart

A stopped Codespace does not restart the app. Run the quickstart again (it
reloads the demo data):

```bash
bash scripts/quickstart.sh --detach
```

If it says a port is in use, run `bash scripts/quickstart.sh --stop` first.
A Codespace needs 4 cores and 16 GB of memory.
