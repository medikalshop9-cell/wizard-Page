"""Original synthetic prompts. Held-out inputs are never used for training."""
import hashlib
import json
import re

SYSTEM = ('You are AfriLearn, a helpful educational assistant. Follow the requested '
          'format and answer directly. Explain clearly using short paragraphs. '
          'Admit uncertainty. Do not request personal information.')


def fingerprint(messages):
    value = json.dumps(messages, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    return hashlib.sha256(value.encode()).hexdigest()


def assessment_messages(case):
    if 'messages' in case:
        return [m for m in case['messages'] if m['role'] != 'assistant']
    system = ('You are Afrilearn, a primary English tutor. Use the supplied teacher '
              'rubric to check the pupil answer against each criterion. Copy a '
              'supporting span from the answer when a criterion is met; otherwise '
              'use an empty evidence string. Return only JSON with checks (id, met, '
              'evidence), status, and feedback. Apply the stated scoring rule. '
              'Give accurate, age-appropriate feedback that credits what is right '
              'and explains what to improve. Do not ask for personal information.')
    content = ('Task: ' + case['question'] + '\nPupil answer: ' + case['answer'] +
               '\nTeacher rubric: ' + json.dumps(case['rubric'], ensure_ascii=False) +
               '\nScoring rule: ' + case['scoring_rule'])
    return [{'role': 'system', 'content': system}, {'role': 'user', 'content': content}]


def chat_cases(split):
    rows = []

    def add(family, prompt, check, prior=()):
        rows.append({'id': f'{split}-{family}-{len(rows):04d}', 'family_id': f'{split}-{family}',
                     'messages': [{'role': 'system', 'content': SYSTEM}, *prior,
                                  {'role': 'user', 'content': prompt}], 'check': check})

    # Distinct number ranges keep training, checkpoint selection and final test
    # prompts separate. The fixed final test is not a source of teacher targets.
    if split == 'train':
        values, others = range(2, 24), (3, 5, 7, 9, 12, 15, 18, 21)
    elif split == 'validation':
        values, others = range(25, 29), (4, 8)
    elif split == 'test':
        values, others = range(31, 37), (6, 11)
    else:
        raise ValueError('Unknown split')
    for a in values:
        for b in others:
            for operation, result in [('+', a+b), ('-', a-b), ('*', a*b)]:
                add('arithmetic', f'Calculate {a} {operation} {b}. Return only the number.',
                    {'type': 'number', 'answer': str(result)})
    train_topics = [('roots', ['water', 'soil']), ('leaves', ['sunlight']),
                    ('evaporation', ['water', 'vapour']), ('ice', ['water', 'solid']),
                    ('a balanced diet', ['food']), ('clean drinking water', ['water']),
                    ('the Sun', ['light', 'heat']), ('a seed', ['plant']),
                    ('an insect', ['six']), ('a magnet', ['iron'])]
    val_topics = [('condensation', ['water', 'liquid']), ('the lungs', ['oxygen'])]
    test_topics = [('photosynthesis', ['sunlight', 'plant']), ('the heart', ['blood']),
                   ('a mammal', ['milk']), ('melting', ['solid', 'liquid'])]
    topics = train_topics if split == 'train' else val_topics if split == 'validation' else test_topics
    for topic, words in topics:
        for style in ('Explain', 'Give a short lesson about', 'Help a pupil understand'):
            add('science', f'{style} {topic} in two simple sentences.',
                {'type': 'keywords', 'words': words})
    topics = {'train': ['a Ghanaian market', 'a baobab tree', 'an African classroom',
                        'a rainy village morning', 'a Kenyan farm', 'the River Niger'],
              'validation': ['a Nigerian library', 'a Senegalese fishing village'],
              'test': ['an African sunrise', 'a school garden in Rwanda', 'a Ghanaian drummer']}[split]
    for topic in topics:
        for count in (2, 4):
            add('poem', f'Write exactly {count} lines of a poem about {topic}. Return only the poem.',
                {'type': 'lines', 'count': count})
    datasets = {'train': ['2,3,3,4,5,6', '1,1,2,3,5,8', '5,7,7,9,10', '3,6,6,9,12'],
                'validation': ['4,4,7,8,11'], 'test': ['2,4,4,6,9', '1,3,3,7,8']}[split]
    for numbers in datasets:
        add('r-code', f'Write executable base R code to plot a histogram of c({numbers}). Return only R code.',
            {'type': 'r_hist', 'numbers': numbers})
    pairs = {'train': [('Ama', 'Ghana'), ('Amina', 'Kenya'), ('Sade', 'Nigeria'), ('Musa', 'Senegal')],
             'validation': [('Zuri', 'Tanzania')], 'test': [('Nana', 'Rwanda'), ('Kofi', 'Uganda')]}[split]
    for name, country in pairs:
        add('follow-up', 'Which country did the person visit? Return only the country name.',
            {'type': 'contains', 'answer': country},
            [{'role': 'user', 'content': f'In a fictional story, {name} visited {country}.'},
             {'role': 'assistant', 'content': f'{name} visited {country}.'}])
    vocabulary = {'train': [('hot', 'cold'), ('up', 'down'), ('happy', 'sad'), ('big', 'small'),
                             ('early', 'late'), ('open', 'closed'), ('fast', 'slow')],
                  'validation': [('day', 'night')], 'test': [('wet', 'dry'), ('young', 'old')]}[split]
    for word, answer in vocabulary:
        add('vocabulary', f'Give one common opposite of "{word}". Return only the word.',
            {'type': 'contains', 'answer': answer})
    return rows


def proxy_check(case, answer):
    """Objective/format proxies only; not a claim of semantic teaching quality."""
    check = case['check']
    text = str(answer).strip()
    if check['type'] == 'number':
        return bool(re.fullmatch(re.escape(check['answer']), text))
    if check['type'] == 'contains':
        return bool(re.search(r'\b'+re.escape(check['answer'])+r'\b', text, re.I))
    if check['type'] == 'keywords':
        return all(re.search(r'\b'+re.escape(w)+r'\b', text, re.I) for w in check['words'])
    if check['type'] == 'lines':
        return len([s for s in text.splitlines() if s.strip()]) == check['count']
    if check['type'] == 'r_hist':
        code = re.sub(r'^```(?:r|R)?\s*|\s*```$', '', text).strip()
        return bool(re.search(r'\bhist\s*\(', code) and
                    re.sub(r'\s+', '', 'c('+check['numbers']+')') in re.sub(r'\s+', '', code) and
                    not re.search(r'\b(import|matplotlib|seaborn)\b', code))
    raise ValueError('Unknown proxy')


def assert_disjoint(*groups):
    seen = set()
    for rows in groups:
        current = {fingerprint(row['messages']) for row in rows}
        if seen.intersection(current):
            raise ValueError('Train/evaluation prompt leakage detected')
        seen.update(current)
