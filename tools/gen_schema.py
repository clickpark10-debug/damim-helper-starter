"""tools/schema_spec.py 로 src/schema.gs 와 docs/data-structure.md 를 만들어요."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from schema_spec import SPEC, FILES

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
from schema_spec import N, B, D, DT
schema = {f: {} for f, _, _ in FILES}
later = []
nontext = {}
for f, tab, phase, use, who, cols in SPEC:
    schema[f][tab] = [c[0] for c in cols]
    nontext[tab] = ['createdAt'] + [c[0] for c in cols if c[2] in (N, B, D, DT)]
    if phase not in ('1', '2', '3'):
        later.append(tab)

js = ('/**\n * 담임 도우미 - 데이터 구조 (자동 생성: tools/gen_schema.py)\n'
      ' * 모든 탭의 앞에는 id, createdAt, createdBy 열이 자동으로 붙어요.\n */\n'
      'var SCHEMA = ' + json.dumps(schema, ensure_ascii=False, indent=1) + ';\n\n'
      '// 아직 쓰지 않는 탭 (2.5·3단계, 탭 색을 회색으로 표시)\nvar LATER_TABS = ' + json.dumps(later) + ';\n\n'
      '// 글자가 아닌 열 (숫자, 참/거짓, 날짜). 나머지 열은 모두 "일반 텍스트" 형식으로 둬요.\nvar NONTEXT_COLS = ' + json.dumps(nontext) + ';\n')
open(os.path.join(root, 'src', 'schema.gs'), 'w', encoding='utf-8').write(js)

out = ['# 데이터 구조\n',
       '> 이 문서는 `tools/schema_spec.py` 에서 자동으로 만들어져요. 고칠 때는 그 파일을 고치고 `python3 tools/gen_schema.py` 를 실행해요.\n',
       '모든 탭의 첫 세 열은 `id`, `createdAt`, `createdBy` 이고, 아래 표에는 그 뒤의 열만 적었어요.\n',
       '학생은 이름이 아니라 **학생 ID(= 로그인 아이디, 예: 50207)** 로 연결해요. 이름은 비공개 DB의 `roster` 에만 있어요.\n',
       '인증키와 초기 비밀번호, 비밀번호 섞는 값(pepper)은 시트가 아니라 **스크립트 속성**에 저장해요.\n',
       '단계: 1 = 지금, 2 = 학생 지도와 기록, 2.5 = 학생 활동, 3 = 학부모\n']
for f, label, desc in FILES:
    out.append(f'\n## {label}\n\n{desc}\n')
    for ff, tab, phase, use, who, cols in SPEC:
        if ff != f:
            continue
        ph = phase if not phase[0].isdigit() else phase + '단계'
        out.append(f'\n### {tab}  ·  {ph}\n\n{use}. 볼 수 있는 사람: {who}\n\n| 열 | 뜻 | 형식 | 예시 |\n|---|---|---|---|')
        for c in cols:
            out.append(f'| `{c[0]}` | {c[1]} | {c[2]} | {c[3]} |')
        out.append('')
open(os.path.join(root, 'docs', 'data-structure.md'), 'w', encoding='utf-8').write('\n'.join(out))
print('tabs:', {f: len(v) for f, v in schema.items()}, 'later:', len(later))
