"""Reviewed standalone explanations, retaining original text and highlight offsets."""
import html
from .answer_resolutions import fingerprint


def apply_revisions(items, revisions):
    by_id = {str(q['no']): q for q in items}
    hashes = {no: fingerprint(q) for no, q in by_id.items()}
    # Validate the entire overlay before changing any question or its source.
    for no, entry in revisions.items():
        if hashes.get(no) != entry['sourceHash']:
            raise ValueError(f'{no}: explanation source changed; review before rebuilding')
        for source in entry.get('sources', []):
            if hashes.get(source['id']) != source['sourceHash']:
                raise ValueError(f'{no}: referenced explanation {source["id"]} changed')
        choices = entry.get('choices', by_id[no]['choices'])
        answer = entry.get('answer', by_id[no]['answer'])
        if 'answer' in entry and (len(set(answer)) != len(answer) or any(type(n) is not int or not 1 <= n <= len(choices) for n in answer)):
            raise ValueError(f'{no}: invalid revised answer')
        if not entry.get('html') and not entry.get('paragraphs'):
            raise ValueError(f'{no}: empty revised explanation')
        if any(not url.startswith('https://') for url in entry.get('references', [])):
            raise ValueError(f'{no}: invalid reference URL')
    for no, entry in revisions.items():
        q = by_id[no]
        q['explanationRevision'] = {
            'html': entry.get('html') or ''.join('<p>' + html.escape(p) + '</p>' for p in entry['paragraphs']),
            'sources': [s['id'] for s in entry.get('sources', [])],
            'references': entry.get('references', []),
        }
        if 'answer' in entry:
            q['answerResolution'] = {'note': entry.get('answerNote', '원문 해설과 보기 순서에 맞춰 채점 기준을 정리했습니다.'), 'previousAnswer': q['answer']}
            q['answer'] = entry['answer']
            q['manualReview'] = not bool(q['answer'])
            q['flag'] = not bool(q['answer'])
        if 'choices' in entry:
            q['choices'] = entry['choices']
