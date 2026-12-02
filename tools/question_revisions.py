"""Reviewed question-only transcriptions, independent of immutable source imports.

No runtime guessing or global removal of O/X: those can be legitimate clinical
findings. Each change is keyed to an exact, reviewed source fingerprint.
"""
import copy
import hashlib
import json


def fingerprint(q):
    fields = {k: q.get(k) for k in ['stem', 'choices', 'answer', 'originalQuestionText']}
    return hashlib.sha256(json.dumps(fields, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def apply_question_revisions(items, revisions):
    by_id = {str(q['no']): q for q in items}
    allowed = {'stem', 'choices', 'answer', 'questionNotice', 'hideQuestionFigures',
               'sourcePages', 'sourceAnswerPages', 'sourceImages', 'sourceAnswerImages',
               'sourceDocument', 'pdfPage', 'questionSourceAfterAnswer', 'images', 'questionExplanation',
               'sourceCombined', 'sourcePageFallback'}
    for no, entry in revisions.items():
        q = by_id.get(no)
        if q is None or fingerprint(q) != entry['sourceHash']:
            raise ValueError(f'{no}: question source changed; review transcription again')
        changes = entry['changes']
        if set(changes) - allowed:
            raise ValueError(f'{no}: unsupported question revision fields')
        choices = changes.get('choices', q['choices'])
        answer = changes.get('answer', q['answer'])
        if not changes.get('stem', q['stem']).strip() or any(not c.strip() for c in choices):
            raise ValueError(f'{no}: empty question or option')
        if len(set(answer)) != len(answer) or any(type(n) is not int or not 1 <= n <= len(choices) for n in answer):
            raise ValueError(f'{no}: answer outside restored choices')
    for no, entry in revisions.items():
        q = by_id[no]
        # Exact old strings preserve previously saved highlight offsets.
        q['previousQuestion'] = {k: copy.deepcopy(q[k]) for k in ['stem', 'choices']}
        q['questionRevision'] = entry['reason']
        q.update(copy.deepcopy(entry['changes']))
        # Source regions can contain author annotations / older question variants.
        # Only explicitly reviewed clean crops remain accessible before reveal.
        q.setdefault('questionSourceAfterAnswer', True)
        if 'answer' in entry['changes']:
            q['manualReview'] = not bool(q['answer'])
            q['flag'] = not bool(q['answer'])
