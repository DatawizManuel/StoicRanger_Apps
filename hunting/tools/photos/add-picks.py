# Adds picked photos to picks.json from lines "key|File:<Commons name>|<artist>|<licence>" (stdin or files).
# Usage: python3 tools/photos/add-picks.py picks.txt [...]
import json, os, sys, fileinput
here = os.path.dirname(os.path.abspath(__file__))
p = os.path.join(here, 'picks.json')
picks = json.load(open(p, encoding='utf-8'))
n = 0
for line in fileinput.input(sys.argv[1:], encoding='utf-8'):
    parts = line.strip().split('|')
    if len(parts) != 4 or not parts[1].startswith('File:') or '/' not in parts[0]: continue
    picks[parts[0]] = parts[1:]; n += 1
json.dump(picks, open(p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(n, 'added,', len(picks), 'picks')
