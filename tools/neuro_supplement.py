"""Keep previously published question keys while attaching additional exam papers."""
import json
from pathlib import Path

SOURCE = Path(__file__).resolve().parents[1] / 'content/neuro-supplement.json'


def apply_neuro_supplement(subjects, catalog):
    source = json.loads(SOURCE.read_text(encoding='utf8'))
    if catalog.keys() & source['catalog'].keys():
        raise ValueError('Supplement document already registered')
    catalog.update(source['catalog'])
    surgery = next(s for s in subjects if s['id'] == 'ns')
    old = {q['no']: q for q in surgery['items']}
    for no, changes in source['updates'].items():
        if 'answer' in changes and old[no]['answer']:
            raise ValueError(f'Unexpected existing key for ns:{no}')
        old[no].update(changes)
        old[no]['mode'] = 'A'
    surgery['items'].extend(source['new']['ns'])
    subjects.append(dict(id='neuro', title='신경과', hasPdf=False, items=source['new']['neuro']))
    keys = [s['id']+':'+q['no'] for s in subjects for q in s['items']]
    if len(keys) != len(set(keys)):
        raise ValueError('Duplicate question keys after supplement')
    known = set(keys)
    for paper in source['papers'].values():
        for entry in paper['entries'].values():
            if entry['kind'] != 'missing' and entry['id'] not in known:
                raise ValueError(f'Unmapped paper question {entry}')
