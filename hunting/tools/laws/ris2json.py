# Parses an RIS "Gesamte Rechtsvorschrift" HTML page into structured JSON for the app's Gesetze tile.
import re, html, json, sys
from html.parser import HTMLParser

BLOCK = {'p', 'div', 'li', 'td', 'h1', 'h2', 'h3', 'h4', 'h5', 'tr', 'table', 'ol', 'ul'}
VOID = {'br', 'img', 'hr', 'input', 'meta', 'link', 'col'}

class P(HTMLParser):
    def __init__(s):
        super().__init__(convert_charrefs=True)
        s.stack = []; s.skip = 0; s.lines = []; s.buf = []; s.cls = ''
    def flush(s):
        t = re.sub(r'\s+', ' ', ''.join(s.buf)).strip()
        if t: s.lines.append((s.cls, t))
        s.buf = []; s.cls = ''
    def handle_starttag(s, tag, a):
        a = dict(a); c = a.get('class') or ''
        if tag in VOID:
            if tag == 'br': s.buf.append(' ')
            return
        hid = ('sr-only' in c.split()) or ('onlyScreenreader' in c.split())
        s.stack.append((tag, hid))
        if hid: s.skip += 1
        if tag in BLOCK:
            if tag == 'td' and s.buf: s.buf.append(' ')
            elif tag != 'td': s.flush()
            if c and not s.cls: s.cls = c
            elif c and tag in ('p', 'div') and not ''.join(s.buf).strip(): s.cls = c
    def handle_endtag(s, tag):
        if tag in VOID: return
        while s.stack:
            t, hid = s.stack.pop()
            if hid: s.skip -= 1
            if t == tag: break
        if tag in BLOCK and tag not in ('td', 'span'):
            s.flush()
        elif tag == 'td': s.buf.append('  ')
    def handle_data(s, d):
        if s.skip == 0: s.buf.append(d)

def parse(path):
    src = open(path, encoding='utf-8').read()
    blocks = src.split('<div class="documentContent">')[1:]
    out = []
    for b in blocks:
        i = b.find('>Text<')
        if i < 0: continue
        # only the Text part of the block: up to the next document data section
        body = b[i:]
        j = body.find('class="documentDataTitle')
        if j > 0: body = body[:j]
        p = P(); p.feed(body); p.flush()
        out.append(p.lines)
    return out

if __name__ == '__main__':
    for cls, t in [x for blk in parse(sys.argv[1])[:int(sys.argv[2]) if len(sys.argv) > 2 else 3] for x in blk + [('---', '')]]:
        print(cls[:28].ljust(28), '|', t[:140])

SEC = re.compile(r'^((\d+|[IVX]+)\.\s*(Abschnitt|Hauptstück|Teil|Unterabschnitt)|Anlage\b|Abschnitt\s+\d+|Artikel\s+[IVX]+)', re.I)
PAR = re.compile(r'^(§§?\s*\d+[a-z]?\.?)(\s*\*\))?\s*(.*)$')

def structure(path):
    secs = [{'h': '', 'lv': 1}]; pars = []; cur = None; pend_title = None; mark = None
    for blk in parse(path):
        lines = [x for x in blk if x[1] not in ('>Text', 'Text')]
        if lines and lines[0][1].startswith('Inhaltsverzeichnis'): continue
        for cls, t in lines:
            k = cls.split()[0] if cls else ''
            if k.startswith('UeberschrG') or k == 'UeberschrArt' or k == 'Anlagenbez':
                if SEC.match(t) or k == 'Anlagenbez' or (k.startswith('UeberschrG') and not PAR.match(t)):
                    secs.append({'h': re.sub(r'\s*\*\)\s*', ' ', t).strip(), 'lv': 2 if 'Unterabschnitt' in t else 1}); cur = None; continue
                m = PAR.match(t)
                if m:
                    cur = {'p': m.group(1).rstrip('.'), 't': m.group(3).strip(), 's': len(secs) - 1, 'x': []}; pars.append(cur); continue
                if cur: cur['x'].append('h|' + t)
                continue
            if k in ('UeberschrPara', 'ErlText') and PAR.match(t) and len(t) < 160:
                m = PAR.match(t)
                cur = {'p': m.group(1).rstrip('.'), 't': m.group(3).strip(), 's': len(secs) - 1, 'x': []}; pars.append(cur); pend_title = None; continue
            if k == 'UeberschrPara':
                pend_title = t; continue
            if k == 'GldSymbol':
                m = PAR.match(t)
                cur = {'p': (m.group(1) if m else t).rstrip('.'), 't': pend_title or '', 's': len(secs) - 1, 'x': []}; pars.append(cur); pend_title = None
                rest = m.group(3).strip() if m else ''
                if rest: cur['x'].append('a|' + rest)
                continue
            if cur is None: continue
            if pend_title: cur['x'].append('h|' + pend_title); pend_title = None
            lv = '2' if 'E2' in k else ('1' if k.startswith('Aufzaehlung') else '')
            if k.startswith('Aufzaehlung') and len(t) <= 6 and re.match(r'^[\w\d]{1,3}[\.\)]$', t):
                mark = t; continue
            if k == 'SatznachNovao' and t.startswith('*)'): cur['x'].append('n|' + t); continue
            if k.startswith('TabText'):
                if re.match(r'^\d{1,2}\.\d{2}\.\s*[–-]', t) and cur['x'] and cur['x'][-1][:2] in ('t|', 'l1'):
                    cur['x'][-1] += ' · ' + t
                else: cur['x'].append('t|' + t)
                continue
            pre = ('l' + lv) if lv else 'a'
            if mark: t = mark + ' ' + t; mark = None
            cur['x'].append(pre + '|' + t)
    return {'secs': secs, 'pars': pars}
