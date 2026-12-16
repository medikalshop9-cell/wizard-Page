"""Paired model metrics using the user's unchanged S19 assessment verifier."""
import json
import re
from prompts import proxy_check


def parse_payload(reply):
    try:
        text = str(reply).strip()
        match = re.fullmatch(r'```(?:json)?\s*([\s\S]*?)\s*```', text, re.I)
        value = json.loads(match.group(1) if match else text)
        return value if isinstance(value, dict) else {}
    except (ValueError, TypeError):
        return {}


def assessment_metrics(cases, replies, verifier):
    counts = dict(cases=len(cases), correct=0, guarded_correct=0, schema_valid=0,
                  false_credit=0, guarded_false_credit=0, joint_correct=0, checks_correct=0, checks_total=0)
    for case in cases:
        reply = replies[case['id']]['reply']
        bits, invalid, parsed = verifier.parse_neural(case, reply)
        # Preserve the legacy distinction: raw status accuracy can count a
        # declared status even when the accompanying checks fail the schema.
        predicted = parse_payload(reply).get('status')
        payload = parse_payload(reply)
        checks = {check['id']:check for check in payload.get('checks',[])} if parsed else {}
        raw_bits = [checks[criterion['id']]['met'] for criterion in case['rubric']] if parsed else [None]*len(case['gold_bits'])
        # The archived S24 joint metric used literal, case-sensitive substrings;
        # the frozen guarded verifier separately normalizes evidence. Keep both
        # definitions unchanged instead of silently improving the benchmark.
        literal_spans = parsed and all((check['evidence'] and check['evidence'] in case['answer']) if check['met'] else not check['evidence'].strip() for check in checks.values())
        result = verifier.assess(case, reply)
        counts['correct'] += predicted == case['expected']
        counts['guarded_correct'] += result['guarded_status'] == case['expected']
        counts['schema_valid'] += bool(parsed)
        counts['joint_correct'] += bool(parsed and literal_spans and raw_bits == case['gold_bits'] and predicted == case['expected'])
        counts['checks_correct'] += sum(a is not None and a==b for a,b in zip(raw_bits,case['gold_bits']))
        counts['checks_total'] += len(case['gold_bits'])
        counts['false_credit'] += predicted == 'CORRECT' and case['expected'] != 'CORRECT'
        counts['guarded_false_credit'] += result['guarded_status'] == 'CORRECT' and case['expected'] != 'CORRECT'
    for name in ('correct', 'guarded_correct', 'schema_valid', 'joint_correct'):
        counts[name+'_rate'] = counts[name] / max(1, len(cases))
    counts['component_accuracy'] = counts['checks_correct'] / max(1,counts['checks_total'])
    return counts


def chat_metrics(cases, replies):
    grouped = {}
    for case in cases:
        family = case['check']['type']
        row = grouped.setdefault(family, {'cases': 0, 'passes': 0})
        row['cases'] += 1
        row['passes'] += bool(proxy_check(case, replies[case['id']]['reply']))
    # Macro averaging prevents many easy arithmetic cases hiding a format failure.
    for group in grouped.values():
        group['rate'] = group['passes'] / group['cases']
    return {'cases': len(cases), 'by_proxy': grouped,
            'macro_proxy_rate': sum(g['rate'] for g in grouped.values()) / max(1, len(grouped)),
            'limitation': 'Automatic answer/format checks; not independent educator review or proof of broad reasoning quality.'}


def compare(teacher, student, gate):
    failures = []
    for field in ('correct', 'guarded_correct'):
        if student['assessment'][field] < teacher['assessment'][field] - gate['max_assessment_correct_drop']:
            failures.append('Assessment regression: '+field)
    for field in ('false_credit', 'guarded_false_credit'):
        if student['assessment'][field] > teacher['assessment'][field] + gate['max_false_credit_increase']:
            failures.append('False credit increased: '+field)
    if student['assessment']['schema_valid'] < teacher['assessment']['schema_valid']:
        failures.append('Assessment schema validity regressed')
    if student['chat']['macro_proxy_rate'] < teacher['chat']['macro_proxy_rate'] - gate['max_chat_proxy_drop']:
        failures.append('Chat proxy regression')
    return {'automatic_comparison_passed': not failures, 'failures': failures,
            'production_ready': False, 'physical_iphone_tested': False,
            'note': 'Automatic metrics cannot establish iPhone operation or semantic teaching quality.'}
