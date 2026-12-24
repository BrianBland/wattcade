"""Check that a build carries a valid preview picture for every baked Dynamo level."""
from pathlib import Path
import argparse
import json

ROOT = Path(__file__).resolve().parents[1]


def check_built_previews(build_dir):
    folder = build_dir / 'td/previews'
    expected = {'outpost-cover.webp'}
    for name in ['campaignLevels', 'starterLevels']:
        levels = json.loads((ROOT / f'src/games/towerdefense/sim/{name}.json').read_text())
        expected.update(level['id'] + '.webp' for level in levels.values())
    found = {p.name for p in folder.glob('*.webp')}
    assert found == expected, f'Preview mismatch in {folder}: missing {expected - found}, extra {found - expected}'
    for name in expected:
        data = (folder / name).read_bytes()
        assert (len(data) > 20 and data[:4] == b'RIFF' and data[8:12] == b'WEBP'
                and int.from_bytes(data[4:8], 'little') + 8 == len(data)), f'Invalid WebP: {name}'
    print(f'{len(expected)} generated Dynamo previews verified in {folder}.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--build-dir', type=Path, required=True)
    check_built_previews(parser.parse_args().build_dir)
