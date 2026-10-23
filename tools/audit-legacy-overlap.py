#!/usr/bin/env python3
"""Conservative lexical overlap inventory; findings require provenance review.
Never prints legacy source. Does not establish copyright status or independence.
"""
import argparse, hashlib, json, pathlib, re, subprocess
p=argparse.ArgumentParser();p.add_argument('--reference',default='e4e02fdd');p.add_argument('--output',required=True);a=p.parse_args()
root=pathlib.Path(__file__).resolve().parents[1]
def git(*args):return subprocess.check_output(['git',*args],cwd=root)
def tokens(s):
    pattern = r'''(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|/\*[\s\S]*?\*/|//[^\n]*|[$\w]+|[^\s]'''
    return [m.group() for m in re.finditer(pattern,s) if not m.group().startswith(('//','/*'))]
paths=git('ls-tree','-r','--name-only',a.reference,'src').decode().splitlines()
rows=[]
for legacy_path in paths:
    path='public/'+legacy_path
    f=root/path
    if not f.exists():rows.append({'path':path,'status':'removed'});continue
    old=git('show',f'{a.reference}:{legacy_path}');new=f.read_bytes();ot=tokens(old.decode());nt=tokens(new.decode());width=60
    old_windows={tuple(ot[i:i+width]) for i in range(max(0,len(ot)-width+1))}
    hits=sum(tuple(nt[i:i+width]) in old_windows for i in range(max(0,len(nt)-width+1)))
    rows.append({'path':path,'identicalBytes':old==new,'legacyTokens':len(ot),'currentTokens':len(nt),'matching60TokenWindows':hits,'sha256':hashlib.sha256(new).hexdigest()})
out={'reference':a.reference,'head':git('rev-parse','HEAD').decode().strip(),'method':'60-token lexical windows, comment-stripped heuristic; includes common syntax, API names and literals. Review evidence; zero hits alone does not prove independence.','files':rows}
pathlib.Path(a.output).write_text(json.dumps(out,indent=2)+'\n')
print(json.dumps({'files':len(rows),'unchanged':[r['path'] for r in rows if r.get('identicalBytes')],'overlap':[{'path':r['path'],'windows':r['matching60TokenWindows']} for r in rows if r.get('matching60TokenWindows',0)]},indent=2))
