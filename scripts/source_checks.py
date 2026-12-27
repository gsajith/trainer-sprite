"""What running a script's self-test can't see. scripts/self-tests.sh runs this on each Python file,
on the oldest Python that file's header allows, so parsing it here shows that it parses there."""
import ast, sys
from pathlib import Path


def assigned_twice(tree):
    """Module constants (capitals) that a later line assigns again, with that line."""
    seen = set()
    for node in tree.body:
        if isinstance(node, ast.Assign):
            targets = node.targets
        elif isinstance(node, ast.AnnAssign) and node.value:
            targets = [node.target]
        else:
            continue
        for name in (part for target in targets for part in ast.walk(target)):
            if isinstance(name, ast.Name) and isinstance(name.ctx, ast.Store) and name.id.isupper():
                if name.id in seen:
                    yield name.id, node.lineno
                seen.add(name.id)


if __name__ == "__main__":
    version = ".".join(map(str, sys.version_info[:2]))
    try:
        tree = ast.parse(Path(sys.argv[1]).read_bytes(), sys.argv[1])
    except SyntaxError as error:
        sys.exit(f"{sys.argv[1]}:{error.lineno}: does not parse on Python {version}: {error.msg}")
    again = [f"{sys.argv[1]}:{line}: {name} is assigned twice" for name, line in assigned_twice(tree)]
    if again:
        sys.exit("\n".join(again))
