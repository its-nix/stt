import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import processor as p

UID = '12345678-1234-4234-8234-123456789abc'


class WorkerTests(unittest.TestCase):
    def test_gemini_content_title_keeps_application_length_validation(self):
        with patch.object(p,'SUMMARY_PROVIDER','gemini'), \
             patch('gemini.generate_json',return_value={'title':'בדיקת הפיילוט'}) as model:
            self.assertEqual(p.meeting_topic(p.empty_summary('הפיילוט'),'PDM'),'בדיקת הפיילוט')
            model.return_value={'title':'א'*101}
            with self.assertRaises(ValueError):p.meeting_topic(p.empty_summary('הפיילוט'),'PDM')

    def test_gemini_response_schema_does_not_grow_with_meeting_length(self):
        with patch.object(p,'SUMMARY_PROVIDER','gemini'), \
             patch('gemini.generate_json',return_value=p.empty_summary('סיכום')) as model:
            p.generate_summary([],{'s0001'})
            short_schema=json.dumps(model.call_args.args[2],sort_keys=True)
            p.generate_summary([],{f's{i:04d}' for i in range(1,801)})
            long_schema=json.dumps(model.call_args.args[2],sort_keys=True)
        self.assertEqual(short_schema,long_schema)
        self.assertLess(len(long_schema),2500)

    def test_gemini_uses_full_context_and_rejects_unknown_source_references(self):
        segments=[{'id':f's{i:04d}','text':'דיון בפרויקט ' * 40,'speaker':None} for i in range(1,11)]
        with patch.object(p,'SUMMARY_PROVIDER','gemini'), \
             patch('gemini.generate_json',return_value=p.empty_summary('כל הישיבה')) as model, \
             patch.object(p,'ollama_summary') as local:
            self.assertEqual(p.summarize(segments)['overview'],'כל הישיבה')
            self.assertEqual(model.call_count,1)
            self.assertEqual(len(model.call_args.args[1]['source_data']),10)
            local.assert_not_called()
            model.return_value={**p.empty_summary('טיוטה'),'decisions':[{'text':'הוחלט','segment_ids':['s9999']}]}
            with self.assertRaises(ValueError):p.summarize(segments)

    def test_gemini_completed_checkpoint_is_published_with_correct_provenance(self):
        (self.root/'uploads').mkdir()
        (self.root/'uploads'/(UID+'.audio')).write_bytes(b'abc')
        saved={'upload_id':UID,'revision':1,'duration':30,
               'segments':[{'id':'s0001','text':'דיון','speaker':None}],
               'summary':p.empty_summary('טרם הוכן'),'summary_method':'unavailable',
               'speaker_status':'complete','warnings':[]}
        p.atomic_json(self.root/'results'/(UID+'.json'),saved)
        with patch.object(p,'SUMMARY_PROVIDER','gemini'), \
             patch('gemini.generate_json',return_value=p.empty_summary('סיכום')), \
             patch.object(p,'subprocess_stage') as asr, patch.object(p,'update_meeting_title'):
            p.process(self.db,self.root,p.claim(self.db))
        asr.assert_not_called()
        result=json.loads((self.root/'results'/(UID+'.json')).read_text(encoding='utf-8'))
        self.assertEqual(result['summary_method'],'gemini:gemini-3.8-flash')
        self.assertEqual(result['segments'],saved['segments'])
        self.assertEqual(self.db.execute('select state from jobs').fetchone()[0],'complete')

    def test_truncated_model_response_retries_with_a_different_compression_request(self):
        captured=[]
        class Response:
            def __enter__(self):return self
            def __exit__(self,*args):pass
            def read(self):
                return json.dumps({'done_reason':'length' if len(captured)==1 else 'stop',
                    'message':{'content':json.dumps(p.empty_summary('תקציר שלם'))}}).encode()
        def fake_open(request,**kwargs):
            captured.append(json.loads(request.data));return Response()
        with patch.object(p.urllib.request,'urlopen',side_effect=fake_open):
            self.assertEqual(p.ollama_summary([{'id':'s0001','text':'דיון','speaker':None}],{'s0001'})['overview'],'תקציר שלם')
        self.assertNotEqual(captured[0]['messages'],captured[1]['messages'])
        self.assertLess(captured[1]['format']['properties']['overview']['maxLength'],captured[0]['format']['properties']['overview']['maxLength'])

    def test_summary_cache_reuses_validated_batches_and_invalidates_changed_transcript(self):
        segments=[{'id':'s0001','text':'הישיבה עסקה בפיילוט','speaker':None}]
        with patch.object(p,'ollama_summary',return_value=p.empty_summary('פיילוט')) as model:
            a=p.summarize(segments,cache_dir=self.root/'cache')
            self.assertEqual(p.summarize(segments,cache_dir=self.root/'cache'),a)
            self.assertEqual(model.call_count,1)
            p.summarize([{**segments[0],'text':'תמלול ששונה'}],cache_dir=self.root/'cache')
            self.assertEqual(model.call_count,2)

    def test_cache_write_failure_does_not_discard_validated_summary(self):
        segments=[{'id':'s0001','text':'דיון בפיילוט','speaker':None}]
        with patch.object(p,'ollama_summary',return_value=p.empty_summary('פיילוט')), \
             patch.object(p,'atomic_json',side_effect=OSError('disk unavailable')):
            self.assertEqual(p.summarize(segments,cache_dir=self.root/'cache')['overview'],'פיילוט')

    def test_progress_survives_reload_and_stage_change_resets_old_counters(self):
        progress=p.JobProgress(self.root,UID)
        progress.update('transcribing',duration=120,done=30,total=120)
        loaded=p.JobProgress(self.root,UID)
        self.assertEqual(loaded.value['done'],30)
        loaded.update('summarizing',done=1,total=4,phase='title')
        loaded.update('failed')
        loaded.update('summarizing')
        self.assertEqual(loaded.value['done'],0)
        self.assertIsNone(loaded.value['phase'])
        self.assertEqual(loaded.value['duration'],120)

    def test_model_empty_optional_lists_are_normalized_but_bad_content_is_rejected(self):
        class Response:
            value = {'overview': 'דיון בפיילוט', 'decisions': None}
            def __enter__(self): return self
            def __exit__(self, *args): pass
            def read(self): return json.dumps({'message': {'content': json.dumps(self.value)}}).encode()
        with patch.object(p.urllib.request, 'urlopen', return_value=Response()):
            self.assertEqual(p.ollama_summary([], set())['questions'], [])
            self.assertEqual(p.ollama_summary([], set())['decisions'], [])
            Response.value = {'overview':'דיון', 'decisions': ['טקסט ללא מקור'], 'questions': []}
            with self.assertRaises(ValueError): p.ollama_summary([], set())

    def test_summary_retry_reuses_saved_transcript_without_running_asr(self):
        (self.root / 'uploads').mkdir()
        (self.root / 'uploads' / (UID + '.audio')).write_bytes(b'abc')
        saved = {'schema':1, 'upload_id':UID, 'revision':1, 'duration':30,
                 'segments':[{'id':'s0001','start':0,'end':30,'text':'תמלול שמור','speaker':'דובר 1','overlap':False}],
                 'summary':p.empty_summary('הסיכום עדיין אינו זמין.'), 'summary_method':'unavailable',
                 'speaker_status':'complete', 'warnings':[]}
        p.atomic_json(self.root / 'results' / (UID + '.json'), saved)
        with patch.object(p, 'subprocess_stage') as stage, \
             patch.object(p, 'summarize', return_value=p.empty_summary('סיכום מוצלח')), \
             patch.object(p, 'update_meeting_title'):
            p.process(self.db, self.root, p.claim(self.db))
        stage.assert_not_called()
        result=json.loads((self.root / 'results' / (UID+'.json')).read_text(encoding='utf-8'))
        self.assertEqual(result['segments'],saved['segments'])
        self.assertEqual(result['summary']['overview'],'סיכום מוצלח')

    def test_content_title_uses_project_and_overview_and_rejects_invalid_output(self):
        captured = []
        response_title = ['תכנון פיילוט התמלול בעברית']
        class Response:
            def __enter__(self): return self
            def __exit__(self, *args): pass
            def read(self):
                return json.dumps({'message': {'content': json.dumps({'title': response_title[0]})}}).encode()
        def fake_open(request, **kwargs):
            captured.append(json.loads(request.data))
            return Response()
        with patch.object(p.urllib.request, 'urlopen', side_effect=fake_open):
            self.assertEqual(p.meeting_topic(p.empty_summary('דנו בפיילוט תמלול בעברית'), 'PDM'), response_title[0])
            payload = json.loads(captured[0]['messages'][1]['content'])
            self.assertEqual(payload['project'], 'PDM')
            self.assertIn('פיילוט', payload['overview'])
            for invalid in ['', 'א' * 101, ['wrong type'], 'כותרת\nנוספת']:
                response_title[0] = invalid
                with self.assertRaises(ValueError):
                    p.meeting_topic(p.empty_summary('תוכן'), 'PDM')

    def test_smart_title_preserves_manual_names_and_meeting_number(self):
        self.db.executescript('ALTER TABLE uploads ADD COLUMN title TEXT;'
                             'ALTER TABLE uploads ADD COLUMN auto_title INTEGER DEFAULT 0;'
                             'ALTER TABLE uploads ADD COLUMN meeting_number INTEGER;'
                             'ALTER TABLE uploads ADD COLUMN project_id TEXT;'
                             'CREATE TABLE projects(id TEXT PRIMARY KEY,name TEXT);'
                             "INSERT INTO projects VALUES('p','PDM');")
        self.db.execute("UPDATE uploads SET title='שם ידני',meeting_number=7,project_id='p'")
        self.db.commit()
        with patch.object(p, 'meeting_topic', return_value='תכנון הפיילוט') as topic:
            p.update_meeting_title(self.db, UID, p.empty_summary('תוכן'))
            topic.assert_not_called()
            self.assertEqual(self.db.execute('SELECT title FROM uploads').fetchone()[0], 'שם ידני')
            self.db.execute('UPDATE uploads SET auto_title=1')
            self.db.commit()
            p.update_meeting_title(self.db, UID, p.empty_summary('תוכן'))
            self.assertEqual(self.db.execute('SELECT title FROM uploads').fetchone()[0], 'PDM · ישיבה 7 · תכנון הפיילוט')

    def test_new_model_summaries_do_not_extract_follow_up_tasks(self):
        class Response:
            def __enter__(self):return self
            def __exit__(self,*args):pass
            def read(self):return json.dumps({'message':{'content':json.dumps({
                **p.empty_summary('סקירת השיחה'),
                'tasks':[{'text':'בדיקת API','owner':'דנה','due':'מחר','segment_ids':['s0001']}]
            })}}).encode()
        with patch.object(p.urllib.request,'urlopen',return_value=Response()):
            result=p.ollama_summary([{'id':'s0001','text':'דנה תבדוק מחר','speaker':None}],{'s0001'})
        self.assertEqual(result['tasks'],[])

    def test_title_failure_does_not_fail_or_erase_successful_summary(self):
        (self.root / 'uploads').mkdir()
        (self.root / 'uploads' / (UID + '.audio')).write_bytes(b'abc')
        def fake_stage(stage, source, output):
            p.atomic_json(output, [] if stage == '--diarize' else {'duration': 2, 'segments': [
                {'id': 's0001', 'start': 0, 'end': 2, 'text': 'פיילוט תמלול', 'speaker': None, 'overlap': False}]})
        with patch.object(p, 'subprocess_stage', side_effect=fake_stage), \
             patch.object(p, 'summarize', return_value=p.empty_summary('תכנון פיילוט')), \
             patch.object(p, 'update_meeting_title', side_effect=ValueError('invalid title')), \
             self.assertLogs('nix.worker', level='WARNING'):
            p.process(self.db, self.root, p.claim(self.db))
        result = json.loads((self.root / 'results' / (UID + '.json')).read_text(encoding='utf-8'))
        self.assertEqual(result['summary']['overview'], 'תכנון פיילוט')
        self.assertEqual(self.db.execute('SELECT state FROM jobs').fetchone()[0], 'complete')
        self.assertTrue(any('כותרת' in warning for warning in result['warnings']))

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(dir=Path(__file__).parent)
        self.root = Path(self.tmp.name)
        self.db = sqlite3.connect(self.root / 'nix.sqlite')
        self.db.row_factory = sqlite3.Row
        self.db.executescript('CREATE TABLE uploads(id TEXT PRIMARY KEY,size INTEGER,status TEXT,created TEXT);'
                             'CREATE TABLE jobs(upload_id TEXT PRIMARY KEY,state TEXT,error TEXT,updated TEXT);')
        self.db.execute('INSERT INTO uploads VALUES(?,3,\'ready\',\'2026-01-01\')', (UID,))
        self.db.execute('INSERT INTO jobs VALUES(?,\'queued\',NULL,\'2026-01-01\')', (UID,))
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def test_claim_is_exclusive_and_restart_recovers(self):
        self.assertEqual(p.claim(self.db)['id'], UID)
        peer = sqlite3.connect(self.root / 'nix.sqlite')
        peer.row_factory = sqlite3.Row
        try:
            self.assertIsNone(p.claim(peer))
        finally:
            peer.close()
        self.db.close()
        self.db = sqlite3.connect(self.root / 'nix.sqlite')
        self.db.row_factory = sqlite3.Row
        p.recover(self.db)
        self.assertEqual(p.claim(self.db)['id'], UID)

    def test_not_ready_is_never_claimed(self):
        self.db.execute("UPDATE uploads SET status='uploading'")
        self.db.commit()
        self.assertIsNone(p.claim(self.db))

    def test_source_rejects_traversal_size_and_symlink(self):
        (self.root / 'uploads').mkdir()
        with self.assertRaises(ValueError):
            p.source_file(self.root, {'id': '../evil', 'size': 3})
        (self.root / 'uploads' / (UID + '.audio')).write_bytes(b'ab')
        with self.assertRaises(ValueError):
            p.source_file(self.root, {'id': UID, 'size': 3})
        (self.root / 'uploads' / (UID + '.audio')).write_bytes(b'abc')
        self.assertTrue(p.source_file(self.root, {'id': UID, 'size': 3}).is_file())
        with patch.object(Path, 'is_symlink', return_value=True), self.assertRaises(ValueError):
            p.source_file(self.root, {'id': UID, 'size': 3})

    def test_atomic_write_failure_preserves_previous_result(self):
        target = self.root / 'result.json'
        p.atomic_json(target, {'revision': 1})
        with patch.object(p.os, 'replace', side_effect=OSError('disk error')):
            with self.assertRaises(OSError):
                p.atomic_json(target, {'revision': 2})
        self.assertEqual(json.loads(target.read_text())['revision'], 1)
        self.assertEqual(list(self.root.glob('*.tmp')), [])

    def test_summary_rejects_missing_or_unknown_citations(self):
        base = {'overview': 'meeting', 'decisions': [], 'tasks': [], 'questions': []}
        for refs in [[], ['s9999']]:
            with self.assertRaises(ValueError):
                p.validate_summary({**base, 'decisions': [{'text': 'do it', 'segment_ids': refs}]}, {'s0001'})
        valid = p.validate_summary({**base, 'tasks': [{'text': 'do it', 'owner': None, 'due': None,
                                                      'segment_ids': ['s0001']}]}, {'s0001'})
        self.assertIsNone(valid['tasks'][0]['owner'])
        normalized = p.validate_summary({**base,
            'decisions':[{'text':'לא התקבלה החלטה לגבי אלגואה','segment_ids':['s0001']},{'text':'התקציב עדיין לא אושר','segment_ids':['s0001']}],
            'tasks':[{'text':'בדיקה','owner':'דובר 2','due':None,'segment_ids':['s0001']}]}, {'s0001'})
        self.assertEqual(normalized['decisions'], [])
        self.assertIsNone(normalized['tasks'][0]['owner'])

    def test_overlap_requires_simultaneous_distinct_speakers(self):
        segments = [{'start': 0, 'end': 4, 'speaker': None, 'overlap': False}]
        p.assign_speakers(segments, [(0, 2, 0), (2, 4, 1)])
        self.assertFalse(segments[0]['overlap'])
        self.assertIsNone(segments[0]['speaker'])
        p.assign_speakers(segments, [(0, 4, 0), (1, 2, 1)])
        self.assertTrue(segments[0]['overlap'])

    def test_transcript_survives_optional_stage_failures(self):
        (self.root / 'uploads').mkdir()
        (self.root / 'uploads' / (UID + '.audio')).write_bytes(b'abc')
        def fake_stage(stage, source, output):
            if stage == '--diarize':
                raise RuntimeError('models missing')
            p.atomic_json(output, {'duration': 2, 'segments': [{'id': 's0001', 'start': 0,
                'end': 2, 'text': 'hello', 'speaker': None, 'overlap': False}]})
        upload = p.claim(self.db)
        with patch.object(p, 'subprocess_stage', side_effect=fake_stage), \
             patch.object(p, 'summarize', side_effect=ValueError('bad citations')), \
             self.assertLogs('nix.worker', level='WARNING'):
            p.process(self.db, self.root, upload)
        result = json.loads((self.root / 'results' / (UID + '.json')).read_text(encoding='utf-8'))
        self.assertEqual(result['segments'][0]['text'], 'hello')
        self.assertIsNone(result['segments'][0]['speaker'])
        self.assertEqual(result['summary_method'], 'unavailable')
        self.assertEqual(result['summary']['tasks'], [])
        self.assertEqual(self.db.execute('SELECT state FROM jobs').fetchone()[0], 'failed')

    def test_summary_batches_preserve_all_source_ids(self):
        segments = [{'id': f's{i:04}', 'text': 'a' * 1000, 'speaker': None} for i in range(20)]
        seen = []
        calls = []
        def fake_summary(data, ids, *, opening=None):
            calls.append((data, ids, opening))
            if data and 'id' in data[0]:
                seen.extend(x['id'] for x in data)
            return p.empty_summary('short')
        with patch.object(p, 'ollama_summary', side_effect=fake_summary):
            summary = p.summarize(segments)
        self.assertEqual(seen, [x['id'] for x in segments])
        self.assertEqual(summary['status'], 'draft')
        self.assertGreater(len(calls), 5)  # Map batches and at least one reduction.
        self.assertTrue(all(opening == ' '.join(s['text'] for s in segments[:3])[:500]
                            for _, _, opening in calls))
        self.assertTrue(all(sum(len(json.dumps(item, ensure_ascii=False)) for item in data) <= 4500
                            for data, _, _ in calls))

    def test_summary_request_keeps_opening_separate_from_citable_batch(self):
        opening = 'אז אנחנו ממשיכים בראשית פרק כא.'
        batch = [{'id': 's0004', 'text': 'אזכור של פרק יז', 'speaker': None}]
        captured = []
        class Response:
            def __enter__(self):
                return self
            def __exit__(self, *args):
                pass
            def read(self):
                return json.dumps({'message': {'content': json.dumps({
                    **p.empty_summary('סקירה'),
                    'decisions': [{'text': 'בדיקה', 'segment_ids': ['s0001']}]
                })}}).encode()
        def fake_open(request, **kwargs):
            captured.append(json.loads(request.data))
            return Response()
        with patch.object(p.urllib.request, 'urlopen', side_effect=fake_open):
            with self.assertRaisesRegex(ValueError, 'invalid source references'):
                p.ollama_summary(batch, {'s0004'}, opening=opening + 'א' * 1000)
        payload = json.loads(captured[0]['messages'][1]['content'])
        self.assertEqual(payload['opening_context'], (opening + 'א' * 1000)[:500])
        self.assertEqual(payload['source_data'], batch)
        self.assertIn('chronological', captured[0]['messages'][0]['content'])

    def test_exact_opening_reaches_maps_and_reductions_with_original_citations(self):
        opening = 'אז אנחנו ממשיכים בראשית פרק כא.'
        segments = [{'id': f's{i:04}', 'text': opening if i == 0 else 'אזכור של פרק יז ' + 'א' * 1100,
                     'speaker': None} for i in range(12)]
        calls = []
        def fake_summary(data, ids, *, opening=None):
            calls.append((data, ids, opening))
            refs = [s['id'] for s in data] if 'id' in data[0] else [
                ref for summary in data for item in summary['questions'] for ref in item['segment_ids']]
            self.assertEqual(ids, set(refs))
            return {**p.empty_summary('סקירה'),
                    'questions': [{'text': 'שאלה פתוחה', 'segment_ids': refs}]}
        with patch.object(p, 'ollama_summary', side_effect=fake_summary):
            summary = p.summarize(segments)
        self.assertTrue(all(anchor.startswith(opening) for _, _, anchor in calls))
        self.assertTrue(any('overview' in data[0] for data, _, _ in calls))
        self.assertEqual(summary['questions'][0]['segment_ids'], [s['id'] for s in segments])


if __name__ == '__main__':
    unittest.main()
