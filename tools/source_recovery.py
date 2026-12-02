"""Source transcription repairs are separate from existing highlight text."""
import hashlib
import json
from .answer_resolutions import fingerprint


def apply_source_repairs(items, repairs):
    by_id = {str(q['no']): q for q in items}
    for no, entry in repairs.items():
        q = by_id.get(no)
        if q is None or fingerprint(q) != entry['sourceHash']:
            raise ValueError(f'{no}: source repair no longer matches question')
        digest = hashlib.sha256(json.dumps(q.get('sourceAnswerPages', []), sort_keys=True).encode()).hexdigest()
        if digest != entry['regionHash']:
            raise ValueError(f'{no}: source repair regions changed')
    for no, entry in repairs.items():
        q = by_id[no]
        q['recoveredExplanation'] = entry['text']
        if 'sourceAnswerPages' in entry:
            q['sourceAnswerPages'] = entry['sourceAnswerPages']


def source_file(item, sid):
    pages = item.get('sourcePages') or item.get('sourceAnswerPages') or []
    if pages:
        key = pages[0]['src'].split('/')[2]
        return (key.replace('pm-', 'pm/', 1) if key.startswith('pm-') else key) + '.pdf'
    return item.get('pdfFile', sid + '.pdf')
