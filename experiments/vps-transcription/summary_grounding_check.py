"""Real-model check for primary-topic anchoring and beginning/middle/end coverage."""
import json
import sys
sys.path.insert(0, '/app')
import processor

parts = [
 processor.empty_summary('תחילת השיעור עוסקת בלידת יצחק ובשמחת שרה. מוזכר גם פרק י״ז כהפניה לציווי הקודם לקרוא לילד יצחק.'),
 processor.empty_summary('באמצע השיעור מתוארים הגר וישמעאל במדבר, המחסור במים, התגלות המלאך ומציאת הבאר.'),
 processor.empty_summary('בסיום השיעור מתוארים אברהם ואבימלך, כריתת הברית, המחלוקת על הבאר ושבעה כבשים. מוזכר פרק ט״ו להשוואה.')]
result = processor.ollama_summary(parts, set(), opening='אז אנחנו ממשיכים בראשית פרק כא.')
print(json.dumps(result, ensure_ascii=False), flush=True)
overview = result['overview']
assert any(term in overview for term in ['כ״א','כ"א','כא','21']), 'Declared primary chapter was lost'
assert all(term in overview for term in ['יצחק','הגר','ישמעאל','אבימלך']), 'Beginning/middle/end coverage was lost'
assert all(not result[key] for key in ['decisions','tasks','questions']), 'Narration was converted into outcomes'
print('REAL_MODEL_GROUNDING_CHECK_PASSED', flush=True)
