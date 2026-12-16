"""Apply verified paper dates, missing items and shared explanations after legacy imports."""
import json
from pathlib import Path

SOURCE = Path(__file__).resolve().parents[1] / 'content/exam-repairs.json'


def apply_exam_repairs(subjects):
    data = json.loads(SOURCE.read_text(encoding='utf8'))
    index = {s['id']: s for s in subjects}
    for sid, changes in data['updates'].items():
        old = {q['no']: q for q in index[sid]['items']}
        for no, patch in changes.items():
            item = old[no]
            item.update(patch)
            if 'stem' in patch or 'choices' in patch:
                item['originalQuestionText'] = '\n'.join([item['stem']] + [
                    f'{i}. {v}' for i, v in enumerate(item['choices'], 1)])
    for sid, items in data['new'].items():
        group = index[sid]['items']
        group.extend(items)
        if len(group) != len({q['no'] for q in group}):
            raise ValueError('Duplicate repaired question in ' + sid)
    for subject in subjects:
        for i, q in enumerate(subject['items'], 1):
            if q['no'].startswith('extra-'):
                q['displayNo'] = str(i)
