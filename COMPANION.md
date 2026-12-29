# Omnivoir Companion 1.0

Run local searches from another app without opening the reader. This folder contains an MCP stdio server and a Python wrapper. Both use the Reader's JavaScript modules. They require Node.js 22.13 or later and no npm packages. The Windows build includes `runtime/node.exe`.

## Connect a client

Choose one existing data folder. An empty folder works for trying the built-in recommendations. In a client that accepts a JSON server configuration, adapt both absolute paths to your computer.

```json
{
  "mcpServers": {
    "reader": {
      "command": "node",
      "args": ["/absolute/path/to/tools/companion.mjs", "--data", "/absolute/path/to/data"]
    }
  }
}
```

The process reads `discovery.json`, `studio.json`, `radar.json` and `research.json` in the selected folder. It never starts the scheduler, modifies Reader files or opens a PDF. A connected client can request questions, paper metadata and saved text excerpts. Use a separate data directory for demonstrations. Only connect clients you trust with that material. A client may forward tool results to a model. The reader's private conversation switch has no effect on another process.

| Tool | Query |
| --- | --- |
| `search_papers` | Optional literal substring in the library |
| `get_open_questions` | Optional substring in unresolved map questions |
| `recommend_papers` | Topic or question. Optional `mode` is `best`, `recent`, `questions`, `bridge`, `outside`, `basics` or `counter` |
| `get_paper_evidence` | A title, reference, topic or excerpt |
| `get_related_concepts` | Exact concept or alias |
| `learning_path` | Exact concept or alias |
| `find_research_gaps` | Optional substring in a table, field or project name |

`limit` defaults to 15, from 1 to 50. Only `--network` adds `search_catalog`. It sends `query` to `source` (`Crossref`, `OpenAlex` or `arXiv`). With this flag a connected client can initiate a lookup. No model account is needed. Table gaps describe the selected collection only.

## Query from Python

Run from the folder containing `tools`. Supply a path to Node with `node=...` if it is outside your PATH.

```python
from tools.companion import Reader

reader = Reader("./data")
for paper in reader.call("recommend_papers", query="warp parallelism", limit=3):
    print(paper["title"], paper["ref"])
```

Each Python call starts a short-lived Node process. The same interface can be used from a shell by sending a single JSON object on stdin.

```sh
echo '{"query":"warp parallelism","limit":3}' | node tools/companion.mjs --data ./data --call recommend_papers
```
