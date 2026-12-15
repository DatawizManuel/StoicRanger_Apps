"""Turns Synapse's generated homeserver.yaml into the SR_Comms one (used by setup.sh and tools/test-server.sh):
Postgres instead of SQLite, no default listener (federation), no trusted key servers, then the SR_Comms settings.
Usage: python3 make-config.py <homeserver.yaml> <postgres password> [extra yaml file]"""
import sys, re, os
p, pgpw = sys.argv[1], sys.argv[2]
s = open(p).read()
if 'SR_Comms settings' in s:
    sys.exit('already converted: ' + p)
s = re.sub(r'listeners:\n(  .*\n|    .*\n|      .*\n)+', '', s)
s = re.sub(r'database:\n(  .*\n)+', '', s)
s = re.sub(r'trusted_key_servers:\n(  .*\n)+', '', s)
s = s.rstrip('\n') + '\n'   # the generated file has no newline at its end
s += f"""database:
  name: psycopg2
  args:
    user: synapse
    password: "{pgpw}"
    dbname: synapse
    host: postgres
    cp_min: 5
    cp_max: 10
"""
here = os.path.dirname(os.path.abspath(__file__))
s += open(os.path.join(here, 'homeserver.sr-comms.yaml')).read()
if len(sys.argv) > 3:
    s = s.rstrip('\n') + '\n' + open(sys.argv[3]).read()
open(p, 'w').write(s)
