"""Read-only Python interface to the local Reader companion. Requires Node.js."""
import json
from pathlib import Path
import subprocess


class Reader:
    def __init__(self, data, *, node="node", network=False):
        self.command = [str(node), str(Path(__file__).with_suffix(".mjs")),
                        "--data", str(Path(data).resolve())]
        if network:
            self.command.append("--network")

    def call(self, name, **arguments):
        result = subprocess.run(
            self.command + ["--call", name], check=True,
            input=json.dumps(arguments) + "\n", capture_output=True,
            encoding="utf-8", timeout=45,
        )
        return json.loads(result.stdout)
