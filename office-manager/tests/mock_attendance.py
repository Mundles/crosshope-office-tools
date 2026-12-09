"""Practice test for the Attendance button (made-up people, no real data, no network).
Runs the built office-manager.user.js against a fake LightningStep and checks that Check in and Undo decide from what
LightningStep says at the moment of the click, not from the list as it was when the box opened (0.4.2).
Usage: python3 tests/mock_attendance.py [path/to/office-manager.user.js]   (needs Python Playwright and Chrome)"""
import json, os, re, sys, urllib.parse
from datetime import datetime
from zoneinfo import ZoneInfo
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = open(sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', '..', 'office-manager.user.js')).read()
TODAY = datetime.now(ZoneInfo('America/Chicago')).strftime('%Y-%m-%d')
SID = 9101
# Made-up people on today's IOP census. census id, client id, name.
P = [(601, 11, 'Practice, Pat'), (602, 12, 'Sample, Bea'), (603, 13, 'Mockperson, Cal'), (604, 14, 'Testcase, Dee'), (605, 15, 'Example, Eve')]
S = {'attended': {603, 604}, 'charged': set(), 'marks': {c: 0 for _, c, _ in P}, 'calls': []}

def page_html():
    return '<!doctype html><html><head><meta name="csrf-token" content="t0k"><title>Home</title></head><body><div id="header-middle"></div><h1>Home</h1></body></html>'

def roster_html():
    rows = ''.join('<script>var at = "%d"; var cid = "%d";</script><a href="/client/index/%d?section=notes">%s</a>' % (S['marks'][c], c, c, n) for _, c, n in P)
    return '<html><body>' + rows + '</body></html>'

def handle(route, req):
    u = urllib.parse.urlparse(req.url); path = u.path
    S['calls'].append((req.method, path))
    J = lambda o: route.fulfill(status=200, content_type='application/json', body=json.dumps(o))
    H = lambda h: route.fulfill(status=200, content_type='text/html', body=h)
    prm = dict(urllib.parse.parse_qsl(req.post_data or '')) if req.method == 'POST' else {}
    if path == '/attendance/enrolleddatatable':
        return J({'data': [{'census_id': cen, 'name': n, 'programname': 'IOP. 1', 'program': "<select><option value='20' selected>IOP</option></select>"} for cen, c, n in P if cen not in S['attended']]})
    if path == '/attendance/attendeddatatable':
        return J({'data': [{'name': n, 'programname': 'IOP. 1', 'totalhours': '3.00', 'unenrollbutton': ("<button value='%d' disabled>Charged</button>" if cen in S['charged'] else "<button value='%d'>-</button>") % cen} for cen, c, n in P if cen in S['attended']]})
    if path == '/groupsession/listsupervisor':
        return J({'groupsessions': [{'id': SID, 'location_id': 21, 'groupname': 'IOP (Cross Hope by Restaura)', 'datedoc': TODAY + ' 00:00:00', 'timestart': '10:30:00', 'timestop': '13:30:00', 'providername': 'Connie Taute'}]})
    if path == '/groupsession/%d/edit' % SID: return H(roster_html())
    if path == '/home/census':
        return J({'data': [{'client_id': c, 'inquiry_id': 100 + c, 'lnamefname': n, 'location': 'Cross Hope'} for _, c, n in P]})
    if path == '/attendance/markattended':
        S['attended'].add(int(prm.get('census_id', 0))); return J({'ok': 1})
    m = re.match(r'^/attendance/unmarkattended/(\d+)$', path)
    if m and req.method == 'DELETE':
        S['attended'].discard(int(m.group(1))); return J({'ok': 1})
    if path == '/groupsession/enrollclient': return J({})
    if req.method == 'POST': return J({'data': []})
    return H(page_html())

def writes(start):
    return [(m, p) for m, p in S['calls'][start:] if p in ('/attendance/markattended',) or p.startswith('/attendance/unmarkattended')]

def click_row(pg, attr, cen):
    pg.click('#chot-att button[%s="%d"]' % (attr, cen)); pg.wait_for_timeout(1500)

def run():
    R, bad = {}, []
    with sync_playwright() as pw:
        ch = os.environ.get('CHROME', '/usr/bin/google-chrome')
        b = pw.chromium.launch(**({'executable_path': ch} if os.path.exists(ch) else {}), args=['--no-sandbox'])
        ctx = b.new_context(viewport={'width': 1200, 'height': 500}, timezone_id='America/Chicago')
        ctx.route('https://chtc.lightningstep.com/**', handle)
        pg = ctx.new_page(); pg.on('dialog', lambda d: d.accept())
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto('https://chtc.lightningstep.com/home'); pg.add_script_tag(content=SCRIPT); pg.wait_for_timeout(1500)
        pg.click('#chot-att-btn'); pg.wait_for_timeout(2000)
        msg = lambda: pg.inner_text('#chot-att-msg') if pg.query_selector('#chot-att-msg') else ''
        # 1. Connie marks Pat absent after the box opened; Check in must not mark Pat attended.
        S['marks'][11] = 2; n = len(S['calls']); click_row(pg, 'data-in', 601)
        R['pat'] = (writes(n), msg());
        if writes(n): bad.append('Check in marked Pat attended after Connie marked them absent: %s' % writes(n))
        if 'absent' not in R['pat'][1].lower(): bad.append('no "absent" message for Pat: %r' % R['pat'][1])
        # 2. Someone else checks Bea in meanwhile: no second check-in.
        pg.click('#chot-att-again'); pg.wait_for_timeout(1500)
        S['attended'].add(602); n = len(S['calls']); click_row(pg, 'data-in', 602)
        R['bea'] = (writes(n), msg())
        if writes(n): bad.append('Bea checked in twice: %s' % writes(n))
        # 3. Malky bills Cal's day meanwhile: Undo must not delete a billed row.
        pg.click('#chot-att-again'); pg.wait_for_timeout(1500)
        S['charged'].add(603); n = len(S['calls']); click_row(pg, 'data-undo', 603)
        R['cal'] = (writes(n), msg())
        if writes(n): bad.append('Undo deleted a billed row for Cal: %s' % writes(n))
        if 'billed' not in R['cal'][1].lower(): bad.append('no "billed" message for Cal: %r' % R['cal'][1])
        # 4. Connie marks Dee Present meanwhile: Undo must not take the row her note uses.
        pg.click('#chot-att-again'); pg.wait_for_timeout(1500)
        S['marks'][14] = 1; n = len(S['calls']); click_row(pg, 'data-undo', 604)
        R['dee'] = (writes(n), msg())
        if writes(n): bad.append('Undo took Dee\'s row after Connie marked Present: %s' % writes(n))
        # 5. Normal Check in and Undo still work, and the message is on screen.
        pg.click('#chot-att-again'); pg.wait_for_timeout(1500)
        n = len(S['calls']); click_row(pg, 'data-in', 605)
        R['eve_in'] = (writes(n), msg())
        if writes(n) != [('POST', '/attendance/markattended')] or 605 not in S['attended']: bad.append('normal Check in for Eve: %s' % (writes(n),))
        if 'checked in' not in R['eve_in'][1].lower(): bad.append('no confirmation for Eve: %r' % R['eve_in'][1])
        box = pg.eval_on_selector('#chot-att', 'b=>b.getBoundingClientRect().top')
        top = pg.eval_on_selector('#chot-att-msg', 'e=>e.getBoundingClientRect().top')
        R['msg_visible'] = (box, top)
        if top < box - 2 or top > 500: bad.append('message out of view: box top %s, message top %s' % (box, top))
        n = len(S['calls']); click_row(pg, 'data-undo', 605)
        R['eve_undo'] = (writes(n), msg())
        if writes(n) != [('DELETE', '/attendance/unmarkattended/605')] or 605 in S['attended']: bad.append('normal Undo for Eve: %s' % (writes(n),))
        if errs: bad.append('page errors %s' % errs)
        b.close()
    print('RESULTS:', R)
    print('VERIFY:', 'PASS' if not bad else 'FAIL ' + '; '.join(bad))
    return not bad

if __name__ == '__main__':
    sys.exit(0 if run() else 1)
