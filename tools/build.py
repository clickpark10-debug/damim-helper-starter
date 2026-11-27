"""src 폴더의 파일을 Apps Script에 붙여넣기 쉬운 2개 파일(dist/Code.gs, dist/Index.html)로 합쳐요.
코드를 고친 뒤에는 항상 이 스크립트를 실행해서 dist 를 새로 만들어요:  python3 tools/build.py"""
import os, re
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = os.path.join(root, 'src'); dist = os.path.join(root, 'dist')
os.makedirs(dist, exist_ok=True)
order = ['Code.gs', 'auth.gs', 'db.gs', 'settings.gs', 'schema.gs', 'setup.gs']
extra = sorted(f for f in os.listdir(src) if f.endswith('.gs') and f not in order)
parts = ['/**\n * 담임 도우미 - 서버 코드 (자동으로 합친 파일이에요. 고치지 말고 src 폴더를 고친 뒤 다시 합쳐요)\n */\n']
for f in order + extra:
    parts.append('\n// ==================== ' + f + ' ====================\n' + open(os.path.join(src, f), encoding='utf-8').read())
code = ''.join(parts)
# 2개 파일 버전에서는 include 대신 Index.html 안에 모두 들어 있어요.
open(os.path.join(dist, 'Code.gs'), 'w', encoding='utf-8').write(code)
index = open(os.path.join(src, 'Index.html'), encoding='utf-8').read()
def inc(m):
    return open(os.path.join(src, m.group(1) + '.html'), encoding='utf-8').read()
index = re.sub(r"<\?!= include\('(\w+)'\); \?>", inc, index)
open(os.path.join(dist, 'Index.html'), 'w', encoding='utf-8').write(index)
print('dist/Code.gs', len(code), 'chars;', 'dist/Index.html', len(index), 'chars')
