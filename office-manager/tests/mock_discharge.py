"""Practice test for "Discharge a patient" and the kept typing (drafts) in Office Tools 0.5.0.
Made-up people, no real data, no network: the built office-manager.user.js runs against a fake LightningStep.
Checks: the picker, the chart's patient first, typing kept after the box closes, the stops (notes or attendance after
the date), practice mode saves nothing, a late discharge goes through Save, Approve change, the approval box and
CONFIRM with the right fields, every step after it is checked (date and type, the update job, census, calendar),
a same-day discharge, leaving the page asks first, and the drafts in Verify insurance and Emergency contact.
Usage: python3 tests/mock_discharge.py [path/to/office-manager.user.js]   (needs Python Playwright and Chrome)"""
import json, os, re, sys, urllib.parse
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = open(sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', '..', 'office-manager.user.js')).read()
NOW = datetime.now(ZoneInfo('America/Chicago'))
TODAY = NOW.strftime('%Y-%m-%d')
YDAY = (NOW - timedelta(days=1)).strftime('%Y-%m-%d')
TMRW = (NOW + timedelta(days=1)).strftime('%Y-%m-%d')
MDY = lambda iso: '%s/%s/%s' % (iso[5:7], iso[8:10], iso[:4])
TYPES = {'1': 'Successful', '2': 'Other Than Successful', '3': 'Against Staff Advice', '4': 'At Staff Request', '5': 'Transfer to Different Level of Care', '6': 'Pending Review'}
# Made-up people on today's census: client id -> (last, first, program)
PEOPLE = {21: ('practice', 'pat', 'IOP. 1'), 22: ('sample', 'bea', 'PHP.'), 23: ('example', 'eve', 'IOP. 1'), 24: ('trial', 'tom', 'IOP. 1'), 99: ('other', 'otto', 'IOP. 1')}
S = {
    'census': {21: {'isdc': 0}, 22: {'isdc': 0}, 23: {'isdc': 0}, 24: {'isdc': 0}},
    'adm': {21: {'status': 'Admitted'}, 22: {'status': 'Admitted'}, 23: {'status': 'Admitted'}, 24: {'status': 'Admitted'}},
    'fail_save': set(), 'no_job': set(), 'leak': False, 'job_later': {},
    'activity': {5021: ['Finished job for admission changes'], 5022: []},  # an older job on Pat's admission
    'att': {},   # date -> ['Last, First']
    'docs': {},  # client id -> [{datedoc iso, notename}]
    'appts': {121: [{'type': 'group', 'status': 'scheduled', 'start_date': TMRW, 'start_time': '10:30:00'}],
              122: [{'type': 'group', 'status': 'scheduled', 'start_date': TMRW, 'start_time': '09:00:00'},
                    {'type': 'appointment', 'status': 'scheduled', 'start_date': TMRW, 'start_time': '14:00:00'}]},
    'posts': [], 'calls': [],
}

def home_html():
    return '<!doctype html><html><head><meta name="csrf-token" content="t0k"><title>Home</title></head><body><div id="header-middle"></div><h1>Home</h1></body></html>'

def chart_html(cid):
    last, first, prog = PEOPLE[cid]
    return ('<!doctype html><html><head><meta name="csrf-token" content="t0k"><title>Chart</title></head><body><div id="header-middle"></div>'
            '<h1>%s %s</h1><a href="/inquiry/show/%d">inquiry</a><a href="/contact/create/%d">New contact</a>'
            '<table id="tblpayors"><thead><tr><th>Type</th><th>Payor</th><th>Priority</th><th>Verified</th><th>Active</th></tr></thead>'
            '<tbody><tr><td>Insurance</td><td><a href="/payor/%d/edit">Practice Health Plan</a></td><td>Primary</td><td>Yes / No</td><td>Yes</td></tr></tbody></table>'
            '</body></html>') % (first.title(), last.title(), 100 + cid, 100 + cid, 7000 + cid)

def edit_html(adm):
    opts_t = ''.join('<option value="%s">%s</option>' % kv for kv in TYPES.items())
    opts_c = ''.join('<option value="%s">%s</option>' % (c, c) for c in ['01', '02', '05', '07', '30', '43', '62', '63', '65', '70'])
    return '''<!doctype html><html><head><meta name="csrf-token" content="t0k"></head><body>
<form id="admissionform" method="post" action="/admission/%(adm)d">
<input type="hidden" name="_method" value="PATCH"><input type="hidden" name="_token" value="t0k">
<label><input type="radio" name="status" value="Admitted" checked> Admitted</label>
<label><input type="radio" name="status" value="Discharged" id="statusdischarged"> Discharged</label>
<input type="date" name="datedischarge" value="%(today)s"><input type="time" name="timedischarge" value="09:00">
<select name="dctype_id"><option value="">Pick</option>%(t)s</select>
<select name="dcstatuscode"><option value="">Pick</option>%(c)s</select>
<textarea name="dcreason"></textarea>
<input type="checkbox" id="isfollowup" name="isfollowup" value="1" checked style="width:0;height:0;margin:0;padding:0;border:0"><label for="isfollowup">Initiate Discharge Follow-Up</label>
<input type="hidden" name="approved" value="0"><input type="hidden" name="approvalreason" value="">
<button type="button" id="btnsubmit">Save</button>
</form>
<div id="review" style="display:none">Please review prior to approving. Census Days. <button type="button" id="apbtn">Approve change</button></div>
<div id="approveModal" style="display:none"><input type="checkbox" id="approvalYes" style="width:0;height:0;margin:0;padding:0;border:0"><label for="approvalYes">I want the system to update the affected items</label>
<textarea id="approvalReason"></textarea><button type="button" id="approvalButton">Confirm</button></div>
<div id="swal" class="swal2-popup" style="display:none"><input type="text" id="finalConfirm" class="modalInputs"><input type="text" class="swal2-input" style="display:none"><button type="button" class="swal2-confirm">Save</button></div>
<script>
window.jQuery = function (x) {
  var els = typeof x === 'string' ? [].slice.call(document.querySelectorAll(x)) : [x];
  var o = { val: function (v) { if (v === undefined) return els[0] && els[0].value; els.forEach(function (e) { e.value = v; }); return o; },
            trigger: function (ev) { els.forEach(function (e) { e.dispatchEvent(new Event(ev, { bubbles: true })); }); return o; } };
  return o;
};
jQuery.active = 0;
var F = document.getElementById('admissionform'), q = function (s) { return document.querySelector(s); };
q('#btnsubmit').onclick = function () {
  if (!q('#statusdischarged').checked) return;
  if (q('[name=datedischarge]').value < '%(today)s') { q('#review').style.display = 'block'; return; }
  F.submit();
};
q('#apbtn').onclick = function () { q('#review').style.display = 'none'; q('#approveModal').style.display = 'block'; };
q('#approvalButton').onclick = function () {
  if (!q('#approvalYes').checked || q('#approvalReason').value.length < 10) return;
  q('#approveModal').style.display = 'none'; q('#swal').style.display = 'block';
};
q('.swal2-confirm').onclick = function () {
  if (q('#finalConfirm').value !== 'CONFIRM') return; // as live (9 Dec 2026): the hidden .swal2-input is not the box
  q('[name=approved]').value = '1'; q('[name=approvalreason]').value = q('#approvalReason').value; F.submit();
};
</script></body></html>''' % {'adm': adm, 'today': TODAY, 't': opts_t, 'c': opts_c}

def census_rows():
    out = []
    for cid, c in S['census'].items():
        last, first, prog = PEOPLE[cid]
        out.append({'client_id': cid, 'inquiry_id': 100 + cid, 'id': 900 + cid, 'lnamefname': '%s|%s' % (last, first), 'location': 'Cross Hope By Restaura',
                    'pgmname': prog, 'payor': 'Practice Health Plan', 'isdc': c['isdc'], 'mrn': 'MR-%d' % cid,
                    'name': '<a href="/client/index/%d">%s %s</a>' % (cid, first.title(), last.title()), 'datepgmadmission': '2026-11-01'})
    return out

def handle(route, req):
    u = urllib.parse.urlparse(req.url); path = u.path; qs = dict(urllib.parse.parse_qsl(u.query))
    prm = dict(urllib.parse.parse_qsl(req.post_data or '')) if req.method == 'POST' else {}
    S['calls'].append((req.method, path))
    J = lambda o: route.fulfill(status=200, content_type='application/json', body=json.dumps(o))
    H = lambda h: route.fulfill(status=200, content_type='text/html', body=h)
    if path == '/home/census': return J({'data': census_rows()})
    if path == '/admission/getadmissionsdatatable':
        cid = int(prm.get('client_id', 0)); a = S['adm'].get(cid, {})
        row = {'id': 5000 + cid, 'status': '<span class="badge">%s</span>' % a.get('status', ''), 'subprogram': PEOPLE[cid][2],
               'datetimeadmission': '2026-11-01 09:00:00', 'datedischargetransfer': ('%s %s' % (a['date'], a['time'])) if a.get('date') else None,
               'dctype': ('Discharge ' + TYPES[a['type']]) if a.get('type') in TYPES else 'Not Applicable'}  # as live: "Discharge Other Than Successful"
        return J({'data': [row]})
    if path == '/attendance/attendeddatatable':
        return J({'data': [{'name': n, 'programname': 'IOP. 1', 'unenrollbutton': "<button value='1'>-</button>"} for n in S['att'].get(prm.get('datechosen'), [])]})
    if path in ('/dbstaffdoc/getnotes', '/dbstaffdoc/getassessments'):
        cid = int(prm.get('client_id', 0)); a, b = prm.get('datestart', ''), prm.get('dateend', '')
        # With 'leak' on, the list ignores client_id (the script must filter by itself).
        rows = [(c2, d) for c2, ds in S['docs'].items() if S['leak'] or c2 == cid for d in ds if a <= d['datedoc'] <= b and (d.get('kind', 'note') == 'note') == (path.endswith('getnotes'))]
        key = 'notename' if path.endswith('getnotes') else 'assessname'
        return J({'data': [{'client_id': str(c2), key: d['name'], 'datedoc': MDY(d['datedoc']) if key == 'notename' else d['datedoc'], 'dss': 'No', 'staffname': 'Taute, Connie'} for c2, d in rows]})
    m = re.match(r'^/activity/datatable/admissions/(\d+)$', path)
    if m and S['job_later'].get(int(m.group(1))):
        S['job_later'][int(m.group(1))] -= 1
        if not S['job_later'][int(m.group(1))]: S['activity'][int(m.group(1))].append('Finished job for admission changes for admission id %s' % m.group(1))
    if m: return J({'draw': 0, 'recordsTotal': 1, 'data': [{'id': i, 'description': x} for i, x in enumerate(S['activity'].get(int(m.group(1)), []))]})
    m = re.match(r'^/api/v1/inquiries/(\d+)/appointments$', path)
    if m:
        rows = S['appts'].get(int(m.group(1)), [])
        return J({'data': rows if qs.get('page', '1') == '1' else [], 'meta': {'total': len(rows)}})
    m = re.match(r'^/admission/(\d+)/edit$', path)
    if m: return H(edit_html(int(m.group(1))))
    m = re.match(r'^/admission/(\d+)$', path)
    if m and req.method == 'POST':
        adm = int(m.group(1)); cid = adm - 5000; S['posts'].append((adm, prm))
        if prm.get('status') == 'Discharged' and cid not in S['fail_save']:
            S['adm'][cid] = {'status': 'Discharged', 'date': prm.get('datedischarge'), 'time': prm.get('timedischarge'), 'type': prm.get('dctype_id'), 'code': prm.get('dcstatuscode')}
            if prm.get('approved') == '1' and cid not in S['no_job']:
                # As live: the job's rows show up a few reads later, not with the save.
                S['activity'].setdefault(adm, []).extend(['Is Auto Charge updated from: <b>1</b> to: <b>0</b>', 'Starting job for admission changes'])
                S['job_later'][adm] = 3
            if prm.get('datedischarge', '') < TODAY: S['census'].pop(cid, None)
            elif cid in S['census']: S['census'][cid]['isdc'] = 1
            S['appts'][100 + cid] = [x for x in S['appts'].get(100 + cid, []) if x['type'] != 'group']  # the discharge takes them off group events
        return H('<html><body>Success: Discharged!</body></html>')
    m = re.match(r'^/client/index/(\d+)$', path)
    if m and int(m.group(1)) in PEOPLE: return H(chart_html(int(m.group(1))))
    if req.method == 'POST': return J({'data': []})
    return H(home_html())

def run():
    R, bad = {}, []
    with sync_playwright() as pw:
        ch = os.environ.get('CHROME', '/usr/bin/google-chrome')
        b = pw.chromium.launch(**({'executable_path': ch} if os.path.exists(ch) else {}), args=['--no-sandbox'])
        ctx = b.new_context(viewport={'width': 1300, 'height': 900}, timezone_id='America/Chicago')
        ctx.route('https://chtc.lightningstep.com/**', handle)
        pg = ctx.new_page(); dialogs = []
        pg.on('dialog', lambda d: (dialogs.append(d.message), d.accept()))
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        load = lambda url: (pg.goto(url), pg.add_script_tag(content=SCRIPT), pg.wait_for_timeout(1200))
        log = lambda: pg.inner_text('#chot-dc-log') if pg.query_selector('#chot-dc-log') else ''
        posts = lambda: len(S['posts'])
        def pick(name):
            pg.click('#chot-dc-btn'); pg.wait_for_selector('#chot-dc-q'); pg.wait_for_timeout(600)
            pg.fill('#chot-dc-q', name); pg.wait_for_timeout(300)
            pg.click('#chot-dc-pr div'); pg.wait_for_selector('#chot-dc-go', timeout=10000); pg.wait_for_timeout(500)
        def go_wait(words, t=60000):
            pg.click('#chot-dc-go')
            pg.wait_for_function('w => { var l = document.getElementById("chot-dc-log"); return l && w.some(function (x) { return l.innerText.indexOf(x) > -1; }); }', arg=words, timeout=t)
            pg.wait_for_timeout(300); return log()

        load('https://chtc.lightningstep.com/home')
        # 1. Picker: the button is in the main row; typing a name finds the patient; the form opens for them.
        if not pg.query_selector('#chot-dc-btn'): bad.append('no Discharge a patient button on the home page')
        pick('pat')
        R['form_title'] = pg.inner_text('#chot-dc b')
        if 'Pat P.' not in R['form_title']: bad.append('picker opened the wrong form: %r' % R['form_title'])
        # 2. Typing is kept: pick a reason, a date, a time and a line, close the box, open it again.
        pg.check('input[name=chot-dc-why][value=left]'); pg.fill('#chot-dc-d', YDAY); pg.fill('#chot-dc-t', '20:00')
        pg.fill('#chot-dc-r', 'TEST left after group, told staff she was going home')
        pg.wait_for_timeout(300)
        pg.click('#chot-dc-x'); pg.wait_for_timeout(300)
        pick('practice')
        kept = pg.evaluate('() => ({ why: (document.querySelector("input[name=chot-dc-why]:checked") || {}).value, d: document.getElementById("chot-dc-d").value, t: document.getElementById("chot-dc-t").value, r: document.getElementById("chot-dc-r").value, note: !!document.querySelector("#chot-dc .chot-draft-note") })')
        R['kept'] = kept
        if kept != {'why': 'left', 'd': YDAY, 't': '20:00', 'r': 'TEST left after group, told staff she was going home', 'note': True}: bad.append('typing not kept after closing the box: %s' % kept)
        # 3. Leaving the page asks first while a box with kept typing is open.
        R['beforeunload'] = pg.evaluate('() => { var e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; }')
        if not R['beforeunload']: bad.append('leaving the page with kept typing did not ask first')
        # 4. A note dated after the discharge date stops it, before anything is saved.
        S['docs'][21] = [{'datedoc': TODAY, 'name': 'IOP (Cross Hope by Restaura)'}, {'datedoc': TODAY, 'name': 'Discharge Summary'}]
        S['docs'][99] = [{'datedoc': TODAY, 'name': 'Somebody else\'s note'}]; S['leak'] = True
        n = posts(); txt = go_wait(['Stopped', 'Done', 'discharged'])
        R['docs_stop'] = txt
        if posts() != n or 'has 1 note' not in txt or 'Stopped' not in txt: bad.append('a note after the date did not stop it (or the count is wrong): %r' % txt)
        if 'Somebody else' in txt or 'Discharge Summary' in txt: bad.append('another patient\'s note or a discharge summary was listed: %r' % txt)
        S['docs'][21] = [{'datedoc': TODAY, 'name': 'Discharge Summary'}]
        # 5. Attendance after the date stops it too.
        S['att'][TODAY] = ['Practice, Pat']
        n = posts(); txt = go_wait(['Stopped', 'Done'])
        R['att_stop'] = txt
        if posts() != n or 'attendance' not in txt.lower(): bad.append('attendance after the date did not stop it: %r' % txt)
        S['att'][TODAY] = []
        # 6. Practice mode: everything is checked, nothing is saved, and the kept typing isn't marked as saving.
        pg.evaluate('() => localStorage.setItem("chot-practice", "1")')
        n = posts(); c0 = len(S['calls']); txt = go_wait(['Practice run finished', 'Stopped'])
        reads = ('/home/census', '/admission/getadmissionsdatatable', '/attendance/attendeddatatable', '/dbstaffdoc/getnotes', '/dbstaffdoc/getassessments')
        R['practice_writes'] = [c for c in S['calls'][c0:] if c[0] != 'GET' and c[1] not in reads]
        if R['practice_writes']: bad.append('practice mode sent writes: %s' % R['practice_writes'])
        R['practice'] = txt
        if posts() != n or 'Practice run finished' not in txt: bad.append('practice mode: %r, posts %d' % (txt, posts() - n))
        saving = pg.evaluate('() => (JSON.parse(sessionStorage.getItem("chot-draft|dc|21") || "{}").x || {}).saving')
        if saving: bad.append('practice run left the draft marked as saving')
        pg.evaluate('() => localStorage.removeItem("chot-practice")')
        # 7. The real late discharge: Save, Approve change, the approval box, CONFIRM, then every step checked.
        dialogs.clear()
        txt = go_wait(['fully discharged', 'need a look', 'didn\'t confirm', 'Stopped'], 200000)
        R['late'] = txt
        p = S['posts'][-1][1] if S['posts'] else {}
        R['late_post'] = {k: p.get(k) for k in ('status', 'datedischarge', 'timedischarge', 'dctype_id', 'dcstatuscode', 'approved', 'isfollowup')}
        want = {'status': 'Discharged', 'datedischarge': YDAY, 'timedischarge': '20:00', 'dctype_id': '3', 'dcstatuscode': '07', 'approved': '1', 'isfollowup': None}
        if R['late_post'] != want: bad.append('late discharge posted %s, wanted %s' % (R['late_post'], want))
        if 'TEST left after group' not in p.get('dcreason', ''): bad.append('reason not in the discharge reason')
        if 'fully discharged' not in txt: bad.append('late discharge did not end fully discharged: %r' % txt)
        for w in ('Approve change', 'finished its update job', 'Auto-charge was turned off', 'off the census after', 'nothing left on it', 'Against Staff Advice'):
            if w not in txt: bad.append('late discharge result is missing %r' % w)
        if not any('Discharge Pat Practice' in d for d in dialogs): bad.append('no "are you sure" question before the save: %s' % dialogs)
        if pg.evaluate('() => sessionStorage.getItem("chot-draft|dc|21")'): bad.append('the kept typing was not cleared after the discharge')
        # 8. Same-day discharge from Bea's chart: her chart's patient comes first; no review step; one appointment is
        # left on the calendar, so the result says so (amber), and the census marks today discharged.
        load('https://chtc.lightningstep.com/client/index/22')
        pg.click('#chot-dc-btn'); pg.wait_for_selector('#chot-dc-pr div'); pg.wait_for_timeout(400)
        R['chart_first'] = pg.inner_text('#chot-dc-pr')
        if 'Bea Sample' not in R['chart_first']: bad.append('the chart\'s patient was not offered first: %r' % R['chart_first'])
        pg.click('#chot-dc-pr div'); pg.wait_for_selector('#chot-dc-go'); pg.wait_for_timeout(400)
        pg.check('input[name=chot-dc-why][value=done]'); pg.fill('#chot-dc-t', NOW.strftime('%H:%M')); pg.fill('#chot-dc-r', 'TEST completed the program')
        n = posts(); txt = go_wait(['fully discharged', 'need a look', 'didn\'t confirm', 'Stopped'], 200000)
        R['same_day'] = txt
        p = S['posts'][-1][1] if posts() > n else {}
        if p.get('approved') != '0' or p.get('dctype_id') != '1' or p.get('dcstatuscode') != '01' or p.get('datedischarge') != TODAY: bad.append('same-day post: %s' % {k: p.get(k) for k in ('approved', 'dctype_id', 'dcstatuscode', 'datedischarge')})
        for w in ('need a look', 'no review step was needed', 'marked discharged', '1 appointment still on the calendar', 'Tell Mendy'):
            if w not in txt: bad.append('same-day result is missing %r' % w)
        # 8b. Tom: a date before the admission stops; closing the box during the checks is refused; a box that goes
        # away during the checks saves nothing and leaves nothing stuck; a failed save keeps the typing and warns
        # when the box opens again; a double click saves once; a missing update job shows amber.
        load('https://chtc.lightningstep.com/home')
        pick('tom')
        pg.check('input[name=chot-dc-why][value=staff]'); pg.fill('#chot-dc-t', '20:00'); pg.fill('#chot-dc-r', 'TEST staff discharged him')
        pg.fill('#chot-dc-d', '2026-10-31'); pg.click('#chot-dc-go'); pg.wait_for_timeout(400)
        R['before_adm'] = log()
        if 'before the admission' not in R['before_adm']: bad.append('a date before the admission did not stop: %r' % R['before_adm'])
        pg.fill('#chot-dc-d', YDAY)
        S['att'][TODAY] = ['Trial, Tom']; dialogs.clear()
        pg.evaluate('() => { document.getElementById("chot-dc-go").onclick(); document.getElementById("chot-dc-x").click(); }')
        pg.wait_for_function('() => /Stopped/.test(document.getElementById("chot-dc-log").innerText)', timeout=30000)
        R['x_refused'] = [d for d in dialogs]
        if not any('Still working' in d for d in dialogs) or not pg.query_selector('#chot-dc'): bad.append('closing the box during the checks was not refused: %s' % dialogs)
        S['att'][TODAY] = []; dialogs.clear(); n = posts()
        pg.evaluate('() => { document.getElementById("chot-dc-go").onclick(); document.getElementById("chot-dc").remove(); }')
        pg.wait_for_timeout(4000)
        R['box_gone'] = (posts() - n, dialogs[:])
        if posts() != n or any('Discharge Tom' in d for d in dialogs): bad.append('a run whose box was removed still asked or saved: %s' % (R['box_gone'],))
        pick('tom')
        if 'Still working' in ' '.join(dialogs): bad.append('the tool stayed stuck after the box went away')
        S['fail_save'].add(24); n = posts()
        txt = go_wait(['fully discharged', 'need a look', 'didn\'t confirm', 'Stopped'], 200000)
        R['fail_save'] = txt
        if 'didn\'t confirm' not in txt or posts() != n + 1: bad.append('a save that did not take: %r' % txt)
        pg.click('#chot-dc-x'); pick('tom')
        R['fail_note'] = pg.inner_text('#chot-dc .chot-draft-note') if pg.query_selector('#chot-dc .chot-draft-note') else ''
        if 'was being saved' not in R['fail_note']: bad.append('no "was being saved" warning after a failed save: %r' % R['fail_note'])
        if pg.evaluate('() => document.getElementById("chot-dc-r").value') != 'TEST staff discharged him': bad.append('typing lost after a failed save')
        S['fail_save'].discard(24); S['no_job'].add(24); n = posts(); dialogs.clear()
        pg.evaluate('() => { var g = document.getElementById("chot-dc-go"); g.onclick(); g.onclick(); }')
        pg.wait_for_function('() => /fully discharged|need a look|didn.t confirm|Stopped/.test(document.getElementById("chot-dc-log").innerText)', timeout=200000)
        txt = log(); R['double'] = (posts() - n, len([d for d in dialogs if 'Discharge Tom' in d]), txt)
        if posts() != n + 1 or R['double'][1] != 1: bad.append('a double click: %d saves, %d questions' % (posts() - n, R['double'][1]))
        if 'need a look' not in txt or 'update job for the change doesn\'t show yet' not in txt: bad.append('a missing update job did not show amber: %r' % txt)
        load('https://chtc.lightningstep.com/client/index/22')
        # 9. Emergency contact keeps typing per chart.
        pg.click('#chot-ecn-btn'); pg.wait_for_selector('#chot-ecn-first', timeout=10000)
        pg.fill('#chot-ecn-first', 'Testy'); pg.fill('#chot-ecn-phone', '5015550100'); pg.wait_for_timeout(200)
        pg.click('#chot-ecn-x'); pg.click('#chot-ecn-btn'); pg.wait_for_selector('#chot-ecn-first', timeout=10000); pg.wait_for_timeout(300)
        R['ecn'] = pg.evaluate('() => [document.getElementById("chot-ecn-first").value, document.getElementById("chot-ecn-phone").value, !!document.querySelector("#chot-ecn .chot-draft-note")]')
        if R['ecn'] != ['Testy', '5015550100', True]: bad.append('Emergency contact typing not kept: %s' % R['ecn'])
        pg.click('#chot-ecn .chot-draft-note button'); pg.wait_for_timeout(500)
        R['ecn_clear'] = pg.evaluate('() => [document.getElementById("chot-ecn-first").value, !!sessionStorage.getItem("chot-draft|ecn|22")]')
        if R['ecn_clear'] != ['', False]: bad.append('"Clear it and start over" did not clear Emergency contact: %s' % R['ecn_clear'])
        pg.click('#chot-ecn-x')
        # 10. Verify insurance keeps typing per chart.
        pg.click('#chot-ver-btn'); pg.wait_for_selector('#chot-ver-rep', timeout=10000)
        pg.fill('#chot-ver-rep', 'TEST Rep'); pg.fill('#chot-ver-ref', 'REF123'); pg.fill('#chot-ver-res', 'Active. TEST.'); pg.wait_for_timeout(200)
        pg.click('#chot-ver-x'); pg.click('#chot-ver-btn'); pg.wait_for_selector('#chot-ver-rep', timeout=10000); pg.wait_for_timeout(300)
        R['ver'] = pg.evaluate('() => [document.getElementById("chot-ver-rep").value, document.getElementById("chot-ver-ref").value, document.getElementById("chot-ver-res").value, !!document.querySelector("#chot-ver .chot-draft-note")]')
        if R['ver'] != ['TEST Rep', 'REF123', 'Active. TEST.', True]: bad.append('Verify insurance typing not kept: %s' % R['ver'])
        # Another chart's box doesn't get Bea's typing.
        pg.click('#chot-ver-x')
        load('https://chtc.lightningstep.com/client/index/21')
        pg.click('#chot-ver-btn'); pg.wait_for_selector('#chot-ver-rep', timeout=10000); pg.wait_for_timeout(300)
        R['ver_other'] = pg.evaluate('() => document.getElementById("chot-ver-rep").value')
        if R['ver_other'] != '': bad.append('Bea\'s Verify insurance typing showed on Pat\'s chart')
        pg.click('#chot-ver-x')
        # 11. Insurance keeps the VOB paste per chart.
        load('https://chtc.lightningstep.com/client/index/23')
        pg.click('#chot-ins-btn'); pg.wait_for_selector('#chot-ins-v', timeout=10000)
        pg.fill('#chot-ins-v', 'TEST VOB text for Eve'); pg.wait_for_timeout(200)
        pg.click('#chot-ins-x'); pg.click('#chot-ins-btn'); pg.wait_for_selector('#chot-ins-v', timeout=10000); pg.wait_for_timeout(300)
        R['ins'] = pg.evaluate('() => [document.getElementById("chot-ins-v").value, !!document.querySelector("#chot-ins .chot-draft-note")]')
        if R['ins'] != ['TEST VOB text for Eve', True]: bad.append('Insurance VOB paste not kept: %s' % R['ins'])
        pg.click('#chot-ins-x')
        # 12. New patient: the paste comes back with "Pick up where I left off", even after a page reload.
        pg.click('#chot-np-btn'); pg.wait_for_selector('#chot-np-pick-php', timeout=10000); pg.click('#chot-np-pick-php')
        pg.wait_for_selector('#chot-np-v', timeout=10000); pg.fill('#chot-np-v', 'TEST VOB for a new person'); pg.wait_for_timeout(200)
        load('https://chtc.lightningstep.com/home')
        pg.click('#chot-np-btn'); pg.wait_for_selector('#chot-np-resume-go', timeout=10000); pg.click('#chot-np-resume-go')
        pg.wait_for_selector('#chot-np-v', timeout=10000); pg.wait_for_timeout(300)
        R['np'] = pg.evaluate('() => document.getElementById("chot-np-v").value')
        if R['np'] != 'TEST VOB for a new person': bad.append('New patient paste not kept after a reload: %r' % R['np'])
        pg.click('#chot-np-x'); pg.click('#chot-np-btn'); pg.wait_for_selector('#chot-np-resume-new', timeout=10000); pg.click('#chot-np-resume-new'); pg.wait_for_timeout(300)
        R['np_clear'] = pg.evaluate('() => [!!document.getElementById("chot-np-resume"), !!sessionStorage.getItem("chot-draft|np")]')
        if R['np_clear'] != [False, False]: bad.append('"Start over" did not clear New patient: %s' % R['np_clear'])
        R['guard_reads'] = sorted(set(p for m, p in S['calls'] if p.startswith('/dbstaffdoc/')))
        if errs: bad.append('page errors %s' % errs)
        b.close()
    print('RESULTS:', json.dumps(R, indent=1))
    print('VERIFY:', 'PASS' if not bad else 'FAIL ' + '; '.join(bad))
    return not bad

if __name__ == '__main__':
    sys.exit(0 if run() else 1)
