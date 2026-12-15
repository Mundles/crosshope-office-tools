"""Practice test for the double-click guard (0.5.2), made-up people, no real data, no network.
After a click on one of the Office Tools buttons, the rest of that double-click goes nowhere, wherever it lands.
Uses the fake LightningStep from mock_attendance.py.
Usage: python3 tests/mock_dblclick.py [path/to/office-manager.user.js]   (needs Python Playwright and Chrome)"""
import os, sys
sys.argv = sys.argv[:2]
import mock_attendance as M
from playwright.sync_api import sync_playwright

COUNT = """(() => { window.__pc = 0; window.__pd = 0;
  document.addEventListener('click', () => { window.__pc++; }); document.addEventListener('dblclick', () => { window.__pd++; }); })()"""

def run():
    R, bad = {}, []
    with sync_playwright() as pw:
        ch = os.environ.get('CHROME', '/usr/bin/google-chrome')
        b = pw.chromium.launch(**({'executable_path': ch} if os.path.exists(ch) else {}), args=['--no-sandbox'])
        ctx = b.new_context(viewport={'width': 1200, 'height': 500}, timezone_id='America/Chicago')
        ctx.route('https://chtc.lightningstep.com/**', M.handle)
        pg = ctx.new_page(); pg.on('dialog', lambda d: d.accept())
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto('https://chtc.lightningstep.com/home'); pg.add_script_tag(content=M.SCRIPT); pg.wait_for_timeout(1500)
        pg.evaluate(COUNT)
        # 1. Hide on the button bar, double-clicked: the bar hides once.
        pg.dblclick('#chot-bar-toggle'); pg.wait_for_timeout(700)
        R['hidden_once'] = pg.evaluate("localStorage.getItem('chot-bar-hidden')")
        if R['hidden_once'] != '1': bad.append('a double-click on Hide did not leave the bar hidden: %r' % R['hidden_once'])
        pg.wait_for_timeout(300); pg.click('#chot-bar-toggle'); pg.wait_for_timeout(700)  # single click brings it back
        R['shown_again'] = pg.evaluate("localStorage.getItem('chot-bar-hidden')")
        if R['shown_again'] is not None: bad.append('a single click on the arrow did not bring the bar back: %r' % R['shown_again'])
        # 2. Attendance: a double-click on Check in checks in only that person, once.
        pg.click('#chot-att-btn'); pg.wait_for_timeout(2000)
        n = len(M.S['calls'])
        pg.dblclick('#chot-att button[data-in="605"]'); pg.wait_for_timeout(2500)
        R['att_writes'] = M.writes(n)
        if R['att_writes'] != [('POST', '/attendance/markattended')]: bad.append('a double-click on Check in made %s' % (R['att_writes'],))
        pg.wait_for_timeout(900); pg.click('#chot-att-x'); pg.wait_for_timeout(700)
        # 3. Help's x, double-clicked: Help closes and the rest of the double-click never reaches the page under it.
        pg.click('#chot-help-btn'); pg.wait_for_timeout(900)
        pg.evaluate('window.__pc = 0; window.__pd = 0')
        pg.dblclick('#chot-help-x'); pg.wait_for_timeout(700)
        R['help_closed'] = pg.evaluate("!document.getElementById('chot-help')")
        R['help_reached'] = pg.evaluate('[window.__pc, window.__pd]')
        if not R['help_closed']: bad.append('a double-click on Help\'s x did not close Help')
        if R['help_reached'] != [1, 0]: bad.append('the rest of the double-click reached the page: clicks, dblclicks = %s (want [1, 0])' % R['help_reached'])
        # 3b. The x on Today's list and on ROI, double-clicked: same, nothing reaches the page.
        for btn, x, box in (('#chot-today-btn', '#chot-today-x', 'chot-today'), ('#chot-roi-btn', '#chot-roi-x', 'chot-roi')):
            pg.wait_for_timeout(900); pg.click(btn); pg.wait_for_timeout(3500)
            pg.evaluate('window.__pc = 0; window.__pd = 0')
            pg.dblclick(x); pg.wait_for_timeout(700)
            R[box] = pg.evaluate("[!document.getElementById('%s'), window.__pc, window.__pd]" % box)
            if R[box] != [True, 1, 0]: bad.append("a double-click on %s's x: closed, clicks, dblclicks = %s (want [True, 1, 0])" % (box, R[box]))
        # 4. The keyboard still works (Enter on Help), and LightningStep's own double-clicks go through.
        pg.wait_for_timeout(900)
        pg.focus('#chot-help-btn'); pg.keyboard.press('Enter'); pg.wait_for_timeout(700)
        R['enter_opens'] = pg.evaluate("!!document.getElementById('chot-help')")
        if not R['enter_opens']: bad.append('Enter on Help did not open it')
        pg.click('#chot-help-x'); pg.wait_for_timeout(900)
        pg.evaluate('window.__pc = 0; window.__pd = 0')
        pg.mouse.dblclick(400, 60); pg.wait_for_timeout(400)
        R['page_dbl'] = pg.evaluate('[window.__pc, window.__pd]')
        if R['page_dbl'] != [2, 1]: bad.append("LightningStep's own double-click was changed: %s (want [2, 1])" % R['page_dbl'])
        # 5. Discharge a patient: a double-click on a patient row (a plain row, not a button) never reaches the page.
        #    The chart read is held so the box stays on "Loading" while we count.
        held = []
        pg.route('**/client/**', lambda route, req: held.append(route)); pg.route('**/inquiry/**', lambda route, req: held.append(route))
        pg.wait_for_timeout(900); pg.click('#chot-dc-btn'); pg.wait_for_timeout(2000)
        pg.fill('#chot-dc-q', 'Practice'); pg.wait_for_timeout(600)
        pg.evaluate("document.querySelector('#chot-dc-pr > div').setAttribute('data-row', '1')")
        pg.evaluate('window.__pc = 0; window.__pd = 0')
        pg.dblclick('#chot-dc-pr [data-row="1"]'); pg.wait_for_timeout(600)
        R['dc_row'] = pg.evaluate('[window.__pc, window.__pd]')
        if R['dc_row'] != [1, 0]: bad.append('the rest of a double-click on a Discharge patient row reached the page: %s (want [1, 0])' % R['dc_row'])
        for r in held:
            try: r.abort()
            except Exception: pass
        if errs: bad.append('page errors %s' % errs)
        b.close()
    print('RESULTS:', R)
    print('VERIFY:', 'PASS' if not bad else 'FAIL ' + '; '.join(bad))
    return not bad

if __name__ == '__main__':
    sys.exit(0 if run() else 1)
