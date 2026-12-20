# SPDX-License-Identifier: GPL-3.0-only
"""Build deterministic release archives. Run from the unpacked source with Node 22+ and jsdom installed."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import zipfile

root = Path(__file__).resolve().parent
out = root.parent / 'artifacts'
out.mkdir(exist_ok=True)
version = json.loads((root / 'package.json').read_text(encoding='utf-8'))['version']
if not re.fullmatch(r'\d+\.\d+\.\d+(?:-[\w.-]+)?', version):
    raise ValueError('Invalid version')
node = os.environ.get('NODE_EXE', 'node')
for args in [['build.cjs'], ['--test', 'tests/rows.test.cjs']]:
    subprocess.run([node, *args], cwd=root, check=True)
control = root / 'control'
manifest = json.loads((control / 'manifest.json').read_text(encoding='utf-8'))
names = {'manifest.json', manifest['icon']}
for key in ['runtimeScriptFileNames', 'runtimeStyleFileNames', 'designtimeScriptFileNames', 'designtimeStyleFileNames']:
    names.update(manifest[key])
if names != {p.name for p in control.iterdir()} or len(names) != 6:
    raise ValueError('Unexpected or missing runtime file')
files = [control / name for name in names]
source = files + [root / p for p in ('build.cjs','package.json','README.md','LICENSE','release.py','K2ReleaseCompatibilityTest.ps1','tests/rows.test.cjs')]
source.extend((root / 'src').glob('*.js'))
for path in source:
    if path.suffix in {'.js', '.cjs', '.py', '.css', '.svg'} and 'SPDX-License-Identifier: GPL-3.0-only' not in path.read_text(encoding='utf8').splitlines()[0]:
        raise ValueError('Missing GPL notice in ' + str(path))
if json.loads((root / 'package.json').read_text())['license'] != 'GPL-3.0-only':
    raise ValueError('Unexpected package license')
packages = []
for suffix, entries, base in [('', files, control), ('-source', source, root.parent), ('-distribution', packages, None)]:
    target = out / ('NTX-Repeating-Section-' + version + suffix + '.zip')
    if base is None:
        entries = packages + [root / 'LICENSE']
    def member(path):
        return path.relative_to(base).as_posix() if base else path.name
    with zipfile.ZipFile(target, 'w') as archive:
        for path in sorted(entries):
            if path.is_symlink() or not path.resolve().is_relative_to(out if path in packages else root):
                raise ValueError('Unsafe archive entry')
            entry = zipfile.ZipInfo(member(path))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(target) as archive:
        if archive.testzip() or any(archive.read(member(p)) != p.read_bytes() for p in entries):
            raise ValueError('Archive integrity error')
    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    target.with_suffix('.zip.sha256').write_text(digest + '  ' + target.name + '\n', encoding='ascii')
    packages.append(target)
    print(target.name, digest)
