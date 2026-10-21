import json
import os
import unittest
import urllib.error
from unittest.mock import patch

import gemini


class GeminiTests(unittest.TestCase):
    def response(self, value=None, reason='STOP'):
        envelope={'candidates':[{'finishReason':reason,'content':{'parts':[
            {'thought':True,'text':'not the answer'},
            {'text':json.dumps(value or {'overview':'סיכום'})}]}}]}
        class Response:
            def __enter__(self):return self
            def __exit__(self,*args):pass
            def read(self):return json.dumps(envelope).encode()
        return Response()

    def test_key_is_in_header_only_and_response_is_structured(self):
        with patch.dict(os.environ,{'GEMINI_API_KEY':'secret-test-key'}), \
             patch.object(gemini.urllib.request,'urlopen',return_value=self.response()) as send:
            value=gemini.generate_json('instructions',{'source_data':[]},{'type':'object'},'gemini-3.8-flash')
        self.assertEqual(value['overview'],'סיכום')
        request=send.call_args.args[0]
        self.assertNotIn('secret-test-key',request.full_url)
        self.assertNotIn(b'secret-test-key',request.data)
        self.assertEqual(request.get_header('X-goog-api-key'),'secret-test-key')
        self.assertEqual(json.loads(request.data)['generationConfig']['responseFormat']['text']['mimeType'],'APPLICATION_JSON')

    def test_missing_key_makes_no_network_call(self):
        with patch.dict(os.environ,{},clear=True), patch.object(gemini.urllib.request,'urlopen') as send:
            with self.assertRaisesRegex(RuntimeError,'not configured'):
                gemini.generate_json('x',{}, {},'gemini-3.8-flash')
        send.assert_not_called()

    def test_truncation_or_safety_block_is_never_a_complete_answer(self):
        for reason in ('MAX_TOKENS','SAFETY'):
            with self.subTest(reason=reason), patch.dict(os.environ,{'GEMINI_API_KEY':'key'}), \
                 patch.object(gemini.urllib.request,'urlopen',return_value=self.response(reason=reason)):
                with self.assertRaises(ValueError):gemini.generate_json('x',{}, {},'gemini-3.8-flash')

    def test_transient_failure_retries_but_does_not_expose_provider_body(self):
        error=urllib.error.HTTPError('https://generativelanguage.googleapis.com',503,'private provider details',{},None)
        with patch.dict(os.environ,{'GEMINI_API_KEY':'secret-test-key'}), \
             patch.object(gemini.urllib.request,'urlopen',side_effect=[error,self.response()]) as send, \
             patch.object(gemini.time,'sleep'):
            self.assertEqual(gemini.generate_json('x',{}, {},'gemini-3.8-flash')['overview'],'סיכום')
            self.assertEqual(send.call_count,2)
        with patch.dict(os.environ,{'GEMINI_API_KEY':'secret-test-key'}), \
             patch.object(gemini.urllib.request,'urlopen',side_effect=error), patch.object(gemini.time,'sleep'):
            with self.assertRaisesRegex(RuntimeError,'HTTP 503') as caught:
                gemini.generate_json('x',{}, {},'gemini-3.8-flash')
        self.assertNotIn('private provider details',str(caught.exception))


if __name__=='__main__':unittest.main()
