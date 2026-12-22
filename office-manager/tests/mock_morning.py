"""Practice test for the Morning check button (0.6.0). Made-up people only, no real data, no network.
Runs the built office-manager.user.js against a fake LightningStep and checks: each person's status, saving a reason on
an unsigned absence note, marking someone nobody marked (on the group list, and not on it yet), the excused/unexcused
reason check, a signed note left alone, and practice mode sending nothing.
Usage: python3 tests/mock_morning.py [path/to/office-manager.user.js]   (needs Python Playwright and Chrome)"""
import json, os, re, sys, urllib.parse, html as H
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = open(sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', '..', 'office-manager.user.js')).read()
def prev_weekday(d):
    d = d - timedelta(days=1)
    while d.weekday() >= 5: d -= timedelta(days=1)
    return d
TODAY = datetime.now(ZoneInfo('America/Chicago')).date()
D = prev_weekday(TODAY); D1 = prev_weekday(D); D2 = prev_weekday(D1)
D, D1, D2 = D.isoformat(), D1.isoformat(), D2.isoformat()
SID = 9201
ABS = 'Client was absent from group today'
# cid, census id, name, mark, note id, attended, on roster
P = [(21, 701, 'Practice, Pat', 1, 7001, True, True), (22, 702, 'Sample, Bea', 1, 7002, True, True), (23, 703, 'Mockperson, Cal', 2, 7003, False, True),
     (24, 704, 'Testcase, Dee', 3, 7004, False, True), (25, 705, 'Example, Eve', 0, 0, False, True), (26, 706, 'Fixture, Fay', 0, 0, False, False),
     (27, 707, 'Probe, Gil', 0, 0, False, True), (28, 708, 'Dummy, Hal', 0, 0, True, True)]
S = {'marks': {p[0]: p[3] for p in P}, 'roster': {p[0] for p in P if p[6]}, 'notes': {
    7001: {'cid': 21, 'data': 'TEST group text.\n\nIndividual participation and response: TEST.', 'part': 'Active/Engaged', 'signed': True},
    7002: {'cid': 22, 'data': '', 'part': '', 'signed': False},
    7003: {'cid': 23, 'data': ABS + ' (excused).', 'part': 'N/A', 'signed': False},
    7004: {'cid': 24, 'data': ABS + ' (unexcused).', 'part': 'N/A', 'signed': True}}, 'noteOf': {21: 7001, 22: 7002, 23: 7003, 24: 7004}, 'next': 7101, 'calls': []}
name = {p[0]: p[2] for p in P}

def page_html(): return '<!doctype html><html><head><meta name="csrf-token" content="t0k"><title>Home</title></head><body><div id="header-middle"></div><h1>Home</h1></body></html>'
def roster_html():
    out = ''
    for cid in sorted(S['roster']):
        nid = S['noteOf'].get(cid, 0)
        out += '<tr id="mainrow%d"><td><script>var at = "%d"; var cid = "%d";</script><a href="/client/index/%d?section=notes">%s</a>' % (cid, S['marks'][cid], cid, cid, name[cid])
        out += '<input type="radio" data-client_id="%d" data-inquiry_id="%d">' % (cid, 100 + cid)
        out += ('<input type="hidden" id="note_id%d" name="note_id" value="%d">' % (cid, nid)) if nid else '<button id="btnpart%d" data-note_id="0"></button>' % cid
        out += '</td></tr>'
    return '<html><body><table>' + out + '</table></body></html>'
def note_html(nid):
    n = S['notes'][nid]
    return ('<html><body><form id="frmgroup" method="post" action="/groupnote/%d"><input name="_method" value="PUT"><input name="groupsession_id" value="%d">'
            '<input name="topic" value="PHP"><textarea name="ognote"></textarea><textarea name="data">%s</textarea><input name="participation" value="%s">%s</form>%s</body></html>') % (
        nid, SID, H.escape(n['data']), H.escape(n['part']), '' if n['signed'] else '<input type="checkbox" id="dss" name="dss" value="1">', '<input type="checkbox" id="iseie">')
def on_census(day):
    if day == D: return [p for p in P if True]
    return [p for p in P]  # everyone was on the census the two days before too
def attended_on(day, cid):
    if day == D: return [p for p in P if p[0] == cid][0][5]
    return cid != 27  # Gil wasn't here the two days before
def multipart(body):
    out = {}
    for m in re.finditer(r'name="([^"]+)"\r?\n\r?\n(.*?)\r?\n--', body or '', re.S): out[m.group(1)] = m.group(2)
    return out

def handle(route, req):
    u = urllib.parse.urlparse(req.url); path = u.path
    prm = dict(urllib.parse.parse_qsl(req.post_data or '')) if req.method == 'POST' and 'multipart' not in (req.headers.get('content-type') or '') else {}
    S['calls'].append((req.method, path))
    J = lambda o: route.fulfill(status=200, content_type='application/json', body=json.dumps(o))
    Hh = lambda h: route.fulfill(status=200, content_type='text/html', body=h)
    day = prm.get('datechosen', '')
    if path == '/attendance/enrolleddatatable':
        return J({'data': [{'census_id': c, 'name': n, 'programname': 'PHP', 'program': "<select><option value='219' selected>PHP</option></select>"} for cid, c, n, *_ in P if not attended_on(day, cid)]})
    if path == '/attendance/attendeddatatable':
        return J({'data': [{'name': n, 'programname': 'PHP', 'totalhours': '0.00', 'unenrollbutton': "<button value='%d'>-</button>" % c} for cid, c, n, *_ in P if attended_on(day, cid)]})
    if path == '/groupsession/listsupervisor':
        return J({'groupsessions': [{'id': SID, 'location_id': 21, 'groupname': 'PHP (Cross Hope by Restaura)', 'datedoc': D + ' 00:00:00', 'timestart': '09:00:00', 'timestop': '15:00:00', 'providername': 'Connie Taute'}]} if prm.get('datestart') == D else {'groupsessions': []})
    if path == '/groupsession/%d/edit' % SID: return Hh(roster_html())
    if path == '/dbadmission/findDischarges': return J({'data': []})
    if path == '/home/census': return J({'data': [{'client_id': p[0], 'inquiry_id': 100 + p[0], 'lnamefname': p[2].replace(', ', '|'), 'location': 'Cross Hope By Restaura'} for p in P]})
    if path == '/admission/getadmissionsdatatable': return J({'data': [{'dateadmission': '2026-11-01', 'status': 'Admitted'}]})
    if path == '/groupsession/enrollclient': S['roster'].add(int(prm['client_id'])); return J({'ok': 1})
    if path == '/groupsession/markattendii':
        cid = int(prm['client_id']); S['marks'][cid] = int(prm['attendancetype_id'])
        if not S['noteOf'].get(cid): nid = S['next']; S['next'] += 1; S['notes'][nid] = {'cid': cid, 'data': '', 'part': '', 'signed': False}; S['noteOf'][cid] = nid
        return J({'ok': 1})
    m = re.match(r'^/groupnote/(\d+)/edit$', path)
    if m: return Hh(note_html(int(m.group(1))))
    m = re.match(r'^/groupnote/(\d+)$', path)
    if m and req.method == 'POST':
        f = multipart(req.post_data); n = S['notes'][int(m.group(1))]
        if 'dss' in f: n['signed'] = True
        n['data'] = f.get('data', n['data']); n['part'] = f.get('participation', n['part']); n.setdefault('posts', 0); n['posts'] += 1
        return route.fulfill(status=200, content_type='text/html', body=page_html())
    if req.method == 'POST': return J({'data': []})
    return Hh(page_html())

WRITES = ('/groupsession/markattendii', '/groupsession/enrollclient')
def writes(start): return [(m, p) for m, p in S['calls'][start:] if p in WRITES or (m == 'POST' and re.match(r'^/groupnote/\d+$', p))]
def status_of(pg, who):
    return pg.evaluate("w => { const tr = [...document.querySelectorAll('#chot-mc tr')].find(t => t.querySelector('b') && t.querySelector('b').innerText === w); if (!tr) return null; const td = tr.children[1]; return td.querySelector('span').innerText + ' :: ' + td.innerText.replace(td.querySelector('span').innerText, '').replace(/\\s+/g, ' ').trim(); }", who)

def run():
    R, bad = {}, []
    with sync_playwright() as pw:
        ch = os.environ.get('CHROME', '/usr/bin/google-chrome')
        b = pw.chromium.launch(**({'executable_path': ch} if os.path.exists(ch) else {}), args=['--no-sandbox'])
        ctx = b.new_context(viewport={'width': 1300, 'height': 900}, timezone_id='America/Chicago')
        ctx.route('https://chtc.lightningstep.com/**', handle)
        pg = ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        dialogs = []
        pg.on('dialog', lambda d: (dialogs.append(d.message), d.accept()))
        pg.goto('https://chtc.lightningstep.com/home'); pg.add_script_tag(content=SCRIPT); pg.wait_for_timeout(1500)
        pg.click('#chot-mc-btn'); pg.wait_for_selector('#chot-mc-day', timeout=15000); pg.wait_for_timeout(500)
        R['day'] = pg.get_attribute('#chot-mc-day', 'data-day')
        R['banner'] = pg.inner_text('#chot-mc-body').split('\n')[1]
        for w in ['Pat P.', 'Bea S.', 'Cal M.', 'Dee T.', 'Eve E.', 'Fay F.', 'Gil P.', 'Hal D.']: R[w] = status_of(pg, w)
        R['reason_boxes'] = pg.eval_on_selector_all('#chot-mc select[data-reason]', 'es => es.map(e => e.dataset.reason)')
        # 0.6.3: the away reasons are on the list
        R['cal_options'] = pg.eval_on_selector_all('#chot-mc select[data-reason="cal|mockperson"] option', 'es => es.map(e => e.textContent)')
        # Cal: pick the reason on his unsigned absence note
        n0 = len(S['calls'])
        pg.select_option('#chot-mc select[data-reason="cal|mockperson"]', 'Hospital'); pg.wait_for_timeout(2500)
        R['cal_note'] = S['notes'][7003]['data']; R['cal_part'] = S['notes'][7003]['part']; R['cal_writes'] = writes(n0)
        R['cal_after'] = status_of(pg, 'Cal M.')
        # Eve (on the group list, nobody marked): reason Work, Absent excused
        n1 = len(S['calls'])
        pg.select_option('#chot-mc select[data-reason="eve|example"]', 'Work'); pg.wait_for_timeout(200)
        pg.click('#chot-mc button[data-mark="2"][data-key="eve|example"]'); pg.wait_for_timeout(3500)
        R['eve_mark'] = S['marks'][25]; R['eve_note'] = S['notes'].get(S['noteOf'].get(25), {}).get('data'); R['eve_writes'] = writes(n1)
        # Fay (not on the group list): an unexcused reason with Absent excused is refused, then Absent unexcused
        n2 = len(S['calls']); dl = len(dialogs)
        pg.select_option('#chot-mc select[data-reason="fay|fixture"]', 'No call, no show'); pg.wait_for_timeout(200)
        pg.click('#chot-mc button[data-mark="2"][data-key="fay|fixture"]'); pg.wait_for_timeout(800)
        R['fay_refused'] = (writes(n2), dialogs[dl:])
        pg.click('#chot-mc button[data-mark="3"][data-key="fay|fixture"]'); pg.wait_for_timeout(3500)
        R['fay_mark'] = S['marks'][26]; R['fay_note'] = S['notes'].get(S['noteOf'].get(26), {}).get('data'); R['fay_writes'] = writes(n2)
        R['msg'] = pg.inner_text('#chot-mc-msg') if pg.query_selector('#chot-mc-msg') else ''
        R['copy_btn'] = bool(pg.query_selector('#chot-mc-copy'))
        # Practice mode: Gil, Absent excused, nothing sent
        pg.evaluate("() => localStorage.setItem('chot-practice', '1')"); pg.reload(); pg.add_script_tag(content=SCRIPT); pg.wait_for_timeout(1500)
        pg.click('#chot-mc-btn'); pg.wait_for_selector('#chot-mc-day', timeout=15000); pg.wait_for_timeout(500)
        n3 = len(S['calls'])
        pg.click('#chot-mc button[data-mark="2"][data-key="gil|probe"]'); pg.wait_for_timeout(2500)
        R['practice_writes'] = writes(n3); R['practice_msg'] = pg.inner_text('#chot-mc-msg') if pg.query_selector('#chot-mc-msg') else ''
        R['gil_mark'] = S['marks'][27]
        R['errs'] = errs
        b.close()
    print('R:', json.dumps(R, indent=1, default=str))
    if R['errs']: bad.append('page errors %s' % R['errs'])
    if R['day'] != D: bad.append('opened on %s, want the last weekday %s' % (R['day'], D))
    exp = {'Pat P.': 'Done', 'Bea S.': 'Christy', 'Cal M.': 'You', 'Dee T.': 'Connie', 'Eve E.': 'You', 'Fay F.': 'You', 'Gil P.': 'You', 'Hal D.': 'Christy'}
    for w, tag in exp.items():
        if not R[w] or not R[w].startswith(tag + ' :: '): bad.append('%s status %r, want %s' % (w, R[w], tag))
    if 'Not here 3 program days in a row' not in (R['Gil P.'] or ''): bad.append('Gil not flagged for 3 days away')
    if 'already signed' not in (R['Dee T.'] or ''): bad.append('Dee signed note not said')
    if 'dee|testcase' in R['reason_boxes']: bad.append('a reason box on a signed note')
    for w in ['Psychiatric or detox stay', 'Jail or lockup', 'Out of town (family visit)']:
        if w not in R['cal_options']: bad.append('away reason %r missing from the list: %s' % (w, R['cal_options']))
    if R['cal_note'] != ABS + ' (excused). Reason: Hospital.' or R['cal_part'] != 'N/A': bad.append('Cal note %r %r' % (R['cal_note'], R['cal_part']))
    if R['cal_writes'] != [('POST', '/groupnote/7003')]: bad.append('Cal writes %s' % R['cal_writes'])
    if R['eve_mark'] != 2 or R['eve_note'] != ABS + ' (excused). Reason: Work.': bad.append('Eve %s %r' % (R['eve_mark'], R['eve_note']))
    if [p for _, p in R['eve_writes']] != ['/groupsession/markattendii', '/groupnote/7101']: bad.append('Eve writes %s' % R['eve_writes'])
    if R['fay_refused'][0] or not any('not-excused' in d for d in R['fay_refused'][1]): bad.append('Fay excused click with an unexcused reason not refused: %s' % (R['fay_refused'],))
    if R['fay_mark'] != 3 or R['fay_note'] != ABS + ' (unexcused). Reason: No call, no show.': bad.append('Fay %s %r' % (R['fay_mark'], R['fay_note']))
    if [p for _, p in R['fay_writes']] != ['/groupsession/enrollclient', '/groupsession/markattendii', '/groupnote/7102']: bad.append('Fay writes %s' % R['fay_writes'])
    if not R['copy_btn']: bad.append('no Copy the list for Teams button')
    if R['practice_writes'] or R['gil_mark'] != 0 or 'Practice mode' not in R['practice_msg']: bad.append('practice mode sent %s (msg %r)' % (R['practice_writes'], R['practice_msg']))
    print('VERIFY:', 'PASS' if not bad else 'FAIL ' + '; '.join(bad))
    return 1 if bad else 0

if __name__ == '__main__': sys.exit(run())
