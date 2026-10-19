"""Real local-model regression: explicit Hebrew outcomes versus historical narration."""
import json
import sys
sys.path.insert(0,'/app')
import processor

positive = [
 {'id':'s0001','text':'בישיבת PDM החלטנו שהפיילוט יהיה ביום שני. התקציב עדיין לא אושר.','speaker':'speaker_1'},
 {'id':'s0002','text':'דנה תבדוק את ה-API עד יום ראשון. זה לא אומר שכבר סיימנו את האינטגרציה.','speaker':'speaker_2'},
 {'id':'s0003','text':'השאלה שנשארה פתוחה היא האם השרת עומד בעומס. לא התקבלה החלטה לגבי אלגואה.','speaker':'speaker_1'}]
negative = [
 {'id':'s0001','text':'הנמל היה אתר סכסוך ימי מפורסם בשנת 1889. אוניות מגרמניה, ארצות הברית ובריטניה סירבו לעזוב אותו.','speaker':'speaker_1'},
 {'id':'s0002','text':'סולטאן מרוקו בנה את העיר מחדש. סוחרים ספרדים הקימו בה מרכזי סחר וקראו לה קזבלנקה.','speaker':'speaker_2'}]
for label,segments in [('explicit_outcomes',positive),('historical_narration',negative)]:
    result=processor.summarize(segments)
    print(json.dumps({'case':label,'model':processor.SUMMARY_MODEL,'result':result},ensure_ascii=False),flush=True)
    if label=='historical_narration':
        assert all(not result[key] for key in ['decisions','tasks','questions']), 'Historical facts were misclassified as meeting outcomes'
    else:
        assert any('פיילוט' in item['text'] for item in result['decisions']), 'Missing explicit pilot decision'
        assert len(result['decisions'])==1, 'Undecided topic was misclassified as a decision'
        assert any(item.get('owner')=='דנה' and 'ראשון' in (item.get('due') or '') for item in result['tasks']), 'Missing explicit owner/due'
        assert result['questions'], 'Missing explicitly open server question'
        assert all(not str(item.get('owner') or '').startswith('speaker') for item in result['tasks']), 'Anonymous voice label invented as owner'
print('SUMMARY_ACCEPTANCE_PASSED',flush=True)
