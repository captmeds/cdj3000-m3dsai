"""Pinned local D1 CLI access. Fail visibly instead of treating CLI errors as no rows."""
import json, re, subprocess
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
def sql(query):
    result=subprocess.run(['npx','-y','wrangler@4.86.0','d1','execute','cdj3000-users','--local','--json','--command',query],cwd=ROOT,capture_output=True,text=True)
    if result.returncode:
        raise RuntimeError('Local D1 command failed: '+(result.stderr or result.stdout)[-2000:])
    decoder=json.JSONDecoder()
    # Some CI proxy/telemetry notices precede Wrangler's JSON payload on stdout.
    for match in re.finditer(r'\[',result.stdout):
        try:
            data,_=decoder.raw_decode(result.stdout[match.start():])
            if isinstance(data,list) and data and isinstance(data[0],dict) and 'results' in data[0]:
                if not data[0].get('success',True):raise RuntimeError('Local D1 query did not succeed')
                return data[0]['results']
        except json.JSONDecodeError:pass
    raise RuntimeError('Local D1 returned no JSON result: '+result.stdout[-2000:])
