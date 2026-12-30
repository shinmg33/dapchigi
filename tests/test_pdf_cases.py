"""Run the same transfer cases through unattended intake and the editor."""
from collections import defaultdict
import json
from pathlib import Path
import sys
import unittest

HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from tools import exam_editor as editor, pdf_extraction as pdf


class TransferCases(unittest.TestCase):
    def test_casebook(self):
        cases=json.loads((HERE/'pdf-cases.json').read_text(encoding='utf-8'))
        self.assertEqual(len({c['case'] for c in cases}),len(cases))
        for c in cases:
            with self.subTest(case=c['case']):
                lines,keys=c['lines'],c['key']
                entry=defaultdict(list,question=lines,questionDraft=lines,answer=keys,answerDraft=keys,
                                  questionPages=[{'page':1}],answerPages=[{'page':1}])
                item=editor.candidate('1',entry)
                draft=item['draft']
                if c.get('hold'):
                    with self.assertRaises(ValueError):
                        pdf.classify(lines,keys)
                    self.assertFalse(draft['answer'])
                    self.assertTrue(item['notes'])
                    continue
                result=pdf.classify(lines,keys)
                for key in ('stem','answer','choices'):
                    self.assertEqual(draft[key],result[key])
                    if key in c:
                        self.assertEqual(result[key],c[key])
                self.assertEqual(draft['kind'],c.get('kind','choice'))
                final=editor.confirmed(dict(documentId='test',source='Test'),'1',entry,dict(draft,reviewed=True))
                self.assertEqual(final['originalQuestionText'],'\n'.join(lines))
                self.assertEqual(final['originalAnswerText'],'\n'.join(keys))
                self.assertEqual(final['answer'],c['answer'])

    def test_shared_answer_is_never_a_prompt(self):
        with self.assertRaisesRegex(ValueError,'shared passage'):
            pdf.make_question({},'1',dict(shared=['Key: 2']),{})

    def test_unknown_mark_cannot_enter_from_editor(self):
        lines=['Which?', '① A','② B']
        entry=defaultdict(list,questionDraft=lines,question=lines,answer=['답: ②'])
        draft=editor.candidate('1',entry)['draft']
        with self.assertRaisesRegex(ValueError,'판독되지'):
            editor.confirmed({},'1',entry,dict(draft,stem='Unknown \uf788',reviewed=True))

    def test_key_continuation_cannot_be_approved_as_a_single_key(self):
        lines=['Which?', '① A','② B']
        entry=defaultdict(list,questionDraft=lines,question=lines,answer=['정답:', '①', '또는 ②'],answerPages=[{'page':1}])
        draft=editor.candidate('1',entry)['draft']
        with self.assertRaisesRegex(ValueError,'채점을 보류'):
            editor.confirmed({},'1',entry,dict(draft,answer=[1],reviewed=True))


if __name__=='__main__':
    unittest.main()
