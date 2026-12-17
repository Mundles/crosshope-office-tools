"""Morning check 0.6.2 (review 17 Dec 2026): Tamara's list loaded before Christy changed the mark or the reason. Her pick
must write nothing and say the row changed. Made-up people only (the practice copy in mock_morning.py)."""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mock_morning as M
from playwright.sync_api import sync_playwright
ABS = M.ABS
def run():
    R = {}
    with sync_playwright() as pw:
        ch = os.environ.get('CHROME', '/usr/bin/google-chrome')
        b = pw.chromium.launch(**({'executable_path': ch} if os.path.exists(ch) else {}), args=['--no-sandbox'])
        ctx = b.new_context(viewport={'width': 1300, 'height': 900}, timezone_id='America/Chicago')
        ctx.route('https://chtc.lightningstep.com/**', M.handle)
        pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('dialog', lambda d: d.accept())
        pg.goto('https://chtc.lightningstep.com/home'); pg.add_script_tag(content=M.SCRIPT); pg.wait_for_timeout(1500)
        pg.click('#chot-mc-btn'); pg.wait_for_selector('#chot-mc-day', timeout=15000); pg.wait_for_timeout(500)
        R['cal_before'] = M.status_of(pg, 'Cal M.')
        # Case A: after Tamara's list loaded, Christy's panel changes Cal to Absent unexcused and writes her reason.
        M.S['marks'][23] = 3; M.S['notes'][7003]['data'] = ABS + ' (unexcused). Reason: No call, no show.'
        pg.select_option('#chot-mc select[data-reason="cal|mockperson"]', 'Hospital'); pg.wait_for_timeout(2500)
        R['A_roster_mark'] = M.S['marks'][23]; R['A_note'] = M.S['notes'][7003]['data']
        R['A_msg'] = pg.inner_text('#chot-mc-msg') if pg.query_selector('#chot-mc-msg') else ''
        # Case B: same mark, Christy puts her reason on after Tamara's list loaded.
        M.S['marks'][23] = 2; M.S['notes'][7003]['data'] = ABS + ' (excused).'
        pg.click('#chot-mc-again'); pg.wait_for_timeout(2500)
        M.S['notes'][7003]['data'] = ABS + ' (excused). Reason: Court or legal.'
        pg.select_option('#chot-mc select[data-reason="cal|mockperson"]', 'Transportation'); pg.wait_for_timeout(2500)
        R['B_note'] = M.S['notes'][7003]['data']
        R['B_msg'] = pg.inner_text('#chot-mc-msg') if pg.query_selector('#chot-mc-msg') else ''
        # Case C: Christy changed Cal to Here (note still has the absence line); Tamara's stale row still says absent.
        M.S['marks'][23] = 2; M.S['notes'][7003]['data'] = ABS + ' (excused).'; M.S['notes'][7003]['part'] = 'N/A'
        pg.click('#chot-mc-again'); pg.wait_for_timeout(2500)
        M.S['marks'][23] = 1
        pg.select_option('#chot-mc select[data-reason="cal|mockperson"]', 'Sick or medical'); pg.wait_for_timeout(2500)
        R['C_roster_mark'] = M.S['marks'][23]; R['C_note'] = M.S['notes'][7003]['data']; R['C_part'] = M.S['notes'][7003]['part']
        R['errs'] = errs; b.close()
    print(json.dumps(R, indent=1))
    bad = []
    if R.get('errs'): bad.append('page errors %s' % R['errs'])
    if R.get('A_note') != ABS + ' (unexcused). Reason: No call, no show.': bad.append('A: wrote over the changed mark: %r' % R.get('A_note'))
    if 'changed by someone else' not in (R.get('A_msg') or ''): bad.append('A: no changed message: %r' % R.get('A_msg'))
    if R.get('B_note') != ABS + ' (excused). Reason: Court or legal.': bad.append("B: wrote over Christy's newer reason: %r" % R.get('B_note'))
    if 'changed by someone else' not in (R.get('B_msg') or ''): bad.append('B: no changed message: %r' % R.get('B_msg'))
    if R.get('C_note') != ABS + ' (excused).' or R.get('C_roster_mark') != 1: bad.append('C: wrote on a Here row: %r' % R.get('C_note'))
    print('VERIFY:', 'PASS' if not bad else 'FAIL ' + '; '.join(bad))
    if bad: sys.exit(1)
run()
