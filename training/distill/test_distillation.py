import hashlib
import json
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch

from prompts import assert_disjoint, chat_cases, proxy_check
from metrics import assessment_metrics, chat_metrics, compare, parse_payload
from run import cache_replies, download_teacher, encode_example
from gguf_meta import metadata


class DistillationTests(unittest.TestCase):
    def test_generated_train_validation_test_prompts_are_disjoint(self):
        groups = [chat_cases(split) for split in ('train','validation','test')]
        assert_disjoint(*groups)
        with self.assertRaisesRegex(ValueError,'leakage'):
            assert_disjoint(groups[0],groups[0])

    def test_answer_proxies_reject_wrong_language_wrong_math_and_extra_poem_lines(self):
        cases = chat_cases('test')
        numeric = next(c for c in cases if c['check']['type']=='number')
        self.assertTrue(proxy_check(numeric,numeric['check']['answer']))
        self.assertFalse(proxy_check(numeric,'The answer is '+numeric['check']['answer']))
        r = next(c for c in cases if c['check']['type']=='r_hist')
        self.assertFalse(proxy_check(r,'import matplotlib.pyplot as plt'))
        self.assertTrue(proxy_check(r,'hist(c('+r['check']['numbers']+'))'))
        poem = next(c for c in cases if c['check']['type']=='lines')
        self.assertFalse(proxy_check(poem,'\n'.join(['line']*(poem['check']['count']+1))))

    def test_assistant_only_loss_and_no_silent_truncation(self):
        class Tokenizer:
            eos_token = '<eos>'
            def apply_chat_template(self,messages,**kwargs):
                return 'question:'
            def encode(self,text,**kwargs):
                return list(text.encode())
        encoded = encode_example(Tokenizer(),{'messages':[],'target':'answer'},100)
        self.assertEqual(encoded['labels'][:9],[-100]*9)
        self.assertEqual(encoded['labels'][9:],list(b'answer<eos>'))
        self.assertIsNone(encode_example(Tokenizer(),{'messages':[],'target':'answer'},10))

    def test_existing_wrong_teacher_is_not_overwritten(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root)/'original.gguf'
            path.write_bytes(b'original protected bytes')
            config = {'teacher':{'file':path.name,'bytes':2,'sha256':'wrong'}}
            with self.assertRaisesRegex(ValueError,'left untouched'):
                download_teacher(config,Path(root))
            self.assertEqual(path.read_bytes(),b'original protected bytes')

    def test_verified_teacher_is_reused_without_network(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root)/'E4.gguf'
            path.write_bytes(b'original')
            config = {'teacher':{'file':path.name,'bytes':8,'sha256':hashlib.sha256(b'original').hexdigest()}}
            with patch('urllib.request.urlopen',side_effect=AssertionError('Network forbidden')):
                self.assertEqual(download_teacher(config,Path(root)),path)

    def test_incomplete_generation_cannot_enter_distillation_as_a_completed_answer(self):
        with tempfile.TemporaryDirectory() as root:
            cases = [{'id':'q1','messages':[{'role':'user','content':'Question'}]}]
            replies = cache_replies(cases,lambda messages:('truncated',1,'length'),Path(root)/'replies.jsonl','E4')
            self.assertEqual(replies['q1']['reply'],'')
            self.assertEqual(replies['q1']['raw_reply'],'truncated')
            with self.assertRaisesRegex(ValueError,'another model'):
                cache_replies(cases,lambda _:None,Path(root)/'replies.jsonl','wrong')

    def test_false_credit_regression_fails_comparison_and_no_metric_claims_iphone_validation(self):
        teacher = {'assessment':{'correct':101,'guarded_correct':102,'false_credit':4,'guarded_false_credit':1,'schema_valid':106},'chat':{'macro_proxy_rate':0.9}}
        student = json.loads(json.dumps(teacher))
        gate = {'max_assessment_correct_drop':2,'max_false_credit_increase':0,'max_chat_proxy_drop':0.02}
        self.assertTrue(compare(teacher,student,gate)['automatic_comparison_passed'])
        student['assessment']['false_credit'] += 1
        result = compare(teacher,student,gate)
        self.assertFalse(result['automatic_comparison_passed'])
        self.assertFalse(result['production_ready'])
        self.assertFalse(result['physical_iphone_tested'])

    def test_chat_metrics_do_not_hide_a_format_failure_behind_many_math_answers(self):
        cases = [{'id':'a','check':{'type':'number','answer':'2'}}, {'id':'b','check':{'type':'contains','answer':'Ghana'}}]
        metric = chat_metrics(cases,{'a':{'reply':'2'},'b':{'reply':'Kenya'}})
        self.assertEqual(metric['macro_proxy_rate'],0.5)

    def test_fenced_json_is_supported_without_treating_invalid_json_as_a_status(self):
        self.assertEqual(parse_payload('```json{"status":"CORRECT"}```')['status'],'CORRECT')
        self.assertEqual(parse_payload('not JSON'),{})

    def test_raw_status_accuracy_does_not_hide_invalid_schema(self):
        class Verifier:
            def parse_neural(self,case,reply):return [None],0,False
            def assess(self,case,reply):return {'guarded_status':'DEFER'}
        result=assessment_metrics([{'id':'q','expected':'PARTIAL','gold_bits':[True]}],{'q':{'reply':'{"status":"PARTIAL"}'}},Verifier())
        self.assertEqual(result['correct'],1)
        self.assertEqual(result['schema_valid'],0)
        self.assertEqual(result['joint_correct'],0)

    def test_legacy_joint_metric_keeps_literal_case_sensitive_evidence(self):
        class Verifier:
            def parse_neural(self,case,reply):return [True],0,True
            def assess(self,case,reply):return {'guarded_status':'CORRECT'}
        case={'id':'q','expected':'CORRECT','gold_bits':[True],'answer':'has space','rubric':[{'id':'C1'}]}
        reply=json.dumps({'status':'CORRECT','checks':[{'id':'C1','met':True,'evidence':'Has space'}]})
        result=assessment_metrics([case],{'q':{'reply':reply}},Verifier())
        self.assertEqual(result['correct'],1)
        self.assertEqual(result['guarded_correct'],1)
        self.assertEqual(result['joint_correct'],0)

    def test_gguf_metadata_parser_reads_identity_and_refuses_truncated_input(self):
        def string(value):
            data=value.encode();return struct.pack('<Q',len(data))+data
        fields={'general.name':'AfriLearn Student','general.architecture':'qwen2','tokenizer.chat_template':'template'}
        data=b'GGUF'+struct.pack('<IQQ',3,1,len(fields))
        for key,value in fields.items():
            data+=string(key)+struct.pack('<I',8)+string(value)
        with tempfile.TemporaryDirectory() as root:
            path=Path(root)/'fixture.gguf';path.write_bytes(data)
            result=metadata(path)
            self.assertEqual(result['fields']['general.name'],'AfriLearn Student')
            self.assertEqual(result['chat_template_sha256'],hashlib.sha256(b'template').hexdigest())
            path.write_bytes(data[:-5])
            with self.assertRaises(ValueError):metadata(path)


if __name__ == '__main__':
    unittest.main()
