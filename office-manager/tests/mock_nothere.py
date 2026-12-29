"""Practice test for Attendance's Not here (0.8.0). Made-up people, no real data, no network.
Runs the built office-manager.user.js against a fake LightningStep and checks:
  - Not here shows only for someone checked in AND marked Present in group, with a note, not billed;
  - it decides from LightningStep at the moment of the click (signed, billed or changed since the box opened: nothing sent);
  - the normal run sends the note's Entered in Error first, reads the note back, then takes the day off the census;
  - if LightningStep doesn't retire the note, the day is left alone;
  - Cancel on the confirm sends nothing; practice mode sends nothing.
Usage: python3 tests/mock_nothere.py [path/to/office-manager.user.js]   (needs Python Playwright and Chrome)"""
import json, os, re, sys, urllib.parse
from datetime import datetime
from zoneinfo import ZoneInfo
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = open(sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', '..', 'office-manager.user.js')).read()
TODAY = datetime.now(ZoneInfo('America/Chicago')).strftime('%Y-%m-%d')
SID = 9201
# census id, client id, name, note id. Everyone is checked in and marked Present in group.
P = [(701, 21, 'Practice, Fay', 8021), (702, 22, 'Sample, Gus', 8022), (703, 23, 'Mockperson, Hal', 8023),
     (704, 24, 'Testcase, Ivy', 8024), (705, 25, 'Example, Jon', 8025), (706, 26, 'Dummy, Kim', 8026),
     (707, 27, 'Twin, Lee', 8027), (708, 28, 'Twin, Lee', 8028)]  # two people with one name: never act on either
NOTE = {n: c for _, c, _, n in P}
S = {'attended': {p[0] for p in P}, 'charged': set(), 'marks': {c: 1 for _, c, _, _ in P}, 'signed': set(), 'eie': set(),
     'refuse_eie': set(), 'calls': [], 'eie_body': None}

def page_html():
    return '<!doctype html><html><head><meta name="csrf-token" content="t0k"><title>Home</title></head><body><div id="header-middle"></div><h1>Home</h1></body></html>'

def roster_html():
    out = ''
    for _, c, n, note in P:
        live = S['marks'][c] and note not in S['eie']
        out += '<tr id="mainrow%d"><script>var at = "%d"; var cid = "%d";</script><a href="/client/index/%d?section=notes">%s</a>' % (c, S['marks'][c] if live else 0, c, c, n)
        # No inquiry id on the session page or the census here: Not here must take it from the note page (live, 28 Dec 2026).
        if live: out += '<input type="hidden" id="note_id%d" name="note_id" value="%d">' % (c, note)
        out += '</tr>'
    return '<html><body>' + out + '</body></html>'

def note_html(note):
    c = NOTE[note]
    dss = '' if note in S['signed'] else '<input type="checkbox" id="dss">'
    iseie = '' if note in S['eie'] else '<input type="checkbox" id="iseie">'
    return ('<html><body><form id="frmgroup"><input name="groupsession_id" value="%d"><input name="client_id" value="%d">'
            '<input name="inquiry_id" value="%d"><textarea name="data">Group note</textarea>%s%s</form></body></html>') % (SID, c, 100 + c, dss, iseie)

def handle(route, req):
    u = urllib.parse.urlparse(req.url); path = u.path
    S['calls'].append((req.method, path))
    J = lambda o: route.fulfill(status=200, content_type='application/json', body=json.dumps(o))
    H = lambda h: route.fulfill(status=200, content_type='text/html', body=h)
    prm = dict(urllib.parse.parse_qsl(req.post_data or '')) if req.method == 'POST' else {}
    if path == '/attendance/enrolleddatatable':
        return J({'data': [{'census_id': cen, 'name': n, 'programname': 'PHP.', 'program': "<select><option value='219' selected>PHP</option></select>"} for cen, c, n, _ in P if cen not in S['attended']]})
    if path == '/attendance/attendeddatatable':
        return J({'data': [{'name': n, 'programname': 'PHP.', 'totalhours': '0.00', 'unenrollbutton': ("<button value='%d' disabled>Charged</button>" if cen in S['charged'] else "<button value='%d'>-</button>") % cen} for cen, c, n, _ in P if cen in S['attended']]})
    if path == '/groupsession/listsupervisor':
        return J({'groupsessions': [{'id': SID, 'location_id': 21, 'groupname': 'PHP (Cross Hope by Restaura)', 'datedoc': TODAY + ' 00:00:00', 'timestart': '09:00:00', 'timestop': '15:00:00', 'providername': 'Connie Taute'}]})
    if path == '/groupsession/%d/edit' % SID: return H(roster_html())
    m = re.match(r'^/groupnote/(\d+)/edit$', path)
    if m: return H(note_html(int(m.group(1))))
    if path == '/home/census':
        return J({'data': [{'client_id': c, 'lnamefname': n, 'location': 'Cross Hope'} for _, c, n, _ in P]})
    if path == '/eielog/markeie':
        S['eie_body'] = prm
        note = int(prm.get('doc_id', 0))
        if note not in S['refuse_eie']: S['eie'].add(note)
        return H('<html>ok</html>')
    m = re.match(r'^/attendance/unmarkattended/(\d+)$', path)
    if m and req.method == 'DELETE':
        S['attended'].discard(int(m.group(1))); return J({'ok': 1})
    if req.method == 'POST': return J({'data': []})
    return H(page_html())

def writes(start):
    return [(m, p) for m, p in S['calls'][start:] if p == '/eielog/markeie' or p.startswith('/attendance/unmarkattended') or p == '/attendance/markattended']

def run():
    R, bad = {}, []
    with sync_playwright() as pw:
        ch = os.environ.get('CHROME', '/usr/bin/google-chrome')
        b = pw.chromium.launch(**({'executable_path': ch} if os.path.exists(ch) else {}), args=['--no-sandbox'])
        ctx = b.new_context(viewport={'width': 1200, 'height': 700}, timezone_id='America/Chicago')
        ctx.route('https://chtc.lightningstep.com/**', handle)
        pg = ctx.new_page()
        answer = {'v': True}
        def dlg(d):
            R.setdefault('dialogs', []).append(d.message[:60])
            d.accept() if answer['v'] else d.dismiss()
        pg.on('dialog', dlg)
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto('https://chtc.lightningstep.com/home'); pg.add_script_tag(content=SCRIPT); pg.wait_for_timeout(1500)
        msg = lambda: pg.inner_text('#chot-att-msg') if pg.query_selector('#chot-att-msg') else ''
        btn = lambda cen: pg.query_selector('#chot-att button[data-nothere="%d"]' % cen)
        again = lambda: (pg.click('#chot-att-again'), pg.wait_for_timeout(1500))
        def click(cen):
            pg.click('#chot-att button[data-nothere="%d"]' % cen); pg.wait_for_timeout(1800)

        S['charged'].add(703)  # Hal: billed before the box opened
        pg.click('#chot-att-btn'); pg.wait_for_timeout(2000)
        # 0. Which rows show the button, and its label for today.
        shown = {cen: bool(btn(cen)) for cen, _, _, _ in P}
        R['shown'] = shown
        if shown[703]: bad.append('Not here shown on a billed day (Hal)')
        if not all(shown[c] for c in (701, 702, 704, 705, 706)): bad.append('Not here missing: %s' % shown)
        if btn(701) and btn(701).inner_text() != 'Not here today': bad.append('label today: %r' % btn(701).inner_text())
        if pg.query_selector('#chot-att button[data-undo="701"]'): bad.append('Undo shown next to a group Present (Fay)')

        # 1. Fay: the normal run. Entered in Error first, then the day off. Note read back in between.
        n = len(S['calls']); click(701)
        R['fay'] = (writes(n), msg())
        order = [p for _, p in S['calls'][n:] if p in ('/eielog/markeie', '/groupnote/8021/edit') or p.startswith('/attendance/unmarkattended')]
        R['fay_order'] = order
        if writes(n) != [('POST', '/eielog/markeie'), ('DELETE', '/attendance/unmarkattended/701')]: bad.append('Fay writes: %s' % writes(n))
        if order[:3] != ['/groupnote/8021/edit', '/eielog/markeie', '/groupnote/8021/edit']: bad.append('Fay: note not read before and after the Entered in Error: %s' % order)
        eb = S['eie_body'] or {}
        want = {'inquiry_id': '121', 'client_id': '21', 'modelname': 'groupnote', 'docname': 'Group Note', 'doc_id': '8021', 'tablename': 'groupnotes'}
        if any(eb.get(k) != v for k, v in want.items()): bad.append('markeie body: %s' % eb)
        if 'Not here' not in eb.get('eiereason', '') or 'Office Tools' not in eb.get('eiereason', ''): bad.append('eie reason: %r' % eb.get('eiereason'))
        if 701 in S['attended']: bad.append('Fay still attended')
        if 'done' not in R['fay'][1].lower(): bad.append('no Done message for Fay: %r' % R['fay'][1])
        if btn(701): bad.append('Fay still has Not here after the run')

        # 2. Gus: Connie signs the note after the box opened. Nothing sent.
        S['signed'].add(8022); n = len(S['calls']); click(702)
        R['gus'] = (writes(n), msg())
        if writes(n): bad.append('Gus (signed) writes: %s' % writes(n))
        if 'signed' not in R['gus'][1].lower(): bad.append('no "signed" message for Gus: %r' % R['gus'][1])

        # 3. Ivy: billed after the box opened. Nothing sent.
        again(); S['charged'].add(704); n = len(S['calls']); click(704)
        R['ivy'] = (writes(n), msg())
        if writes(n): bad.append('Ivy (billed) writes: %s' % writes(n))
        if 'billed' not in R['ivy'][1].lower(): bad.append('no "billed" message for Ivy: %r' % R['ivy'][1])

        # 4. Jon: LightningStep doesn't retire the note. The day must be left alone.
        again(); S['refuse_eie'].add(8025); n = len(S['calls']); click(705)
        R['jon'] = (writes(n), msg())
        if writes(n) != [('POST', '/eielog/markeie')]: bad.append('Jon writes (refused eie): %s' % writes(n))
        if 705 not in S['attended']: bad.append('Jon\'s day was taken off after a refused Entered in Error')
        if 'nothing else was changed' not in R['jon'][1].lower(): bad.append('Jon message: %r' % R['jon'][1])

        # 5. Kim: Cancel on the confirm sends nothing.
        again(); answer['v'] = False; n = len(S['calls']); click(706)
        R['kim_cancel'] = (writes(n), msg())
        if writes(n): bad.append('Kim (cancel) writes: %s' % writes(n))
        answer['v'] = True

        # 6. Kim, practice mode: nothing sent.
        pg.evaluate("localStorage.setItem('chot-practice','1')")
        again(); n = len(S['calls']); click(706)
        R['kim_practice'] = (writes(n), msg())
        if writes(n): bad.append('Kim (practice) writes: %s' % writes(n))
        if 'practice' not in R['kim_practice'][1].lower(): bad.append('Kim practice message: %r' % R['kim_practice'][1])
        pg.evaluate("localStorage.removeItem('chot-practice')")

        # 8. Lee: two people share the name. Nothing sent.
        again()
        if btn(707):
            n = len(S['calls']); click(707)
            R['lee'] = (writes(n), msg())
            if writes(n): bad.append('Lee (two people, one name) writes: %s' % writes(n))
            if 'two people' not in R['lee'][1].lower(): bad.append('Lee message: %r' % R['lee'][1])
        else: R['lee'] = 'no button'; bad.append('Lee: Not here button missing')
        # 7. Kim's day changed by someone else after the box opened (Connie marked Absent: no longer attended, mark 2).
        again(); S['attended'].discard(706); S['marks'][26] = 2; n = len(S['calls']); click(706)
        R['kim_changed'] = (writes(n), msg())
        if writes(n): bad.append('Kim (changed) writes: %s' % writes(n))
        if 'anymore' not in R['kim_changed'][1].lower(): bad.append('Kim changed message: %r' % R['kim_changed'][1])

        if errs: bad.append('page errors %s' % errs)
        b.close()
    print('RESULTS:', R)
    print('VERIFY:', 'PASS' if not bad else 'FAIL ' + '; '.join(bad))
    return not bad

if __name__ == '__main__':
    sys.exit(0 if run() else 1)
