# Static, approximate call-graph audit (name-based, not a runtime proof): which routes can reach a paid AI provider call, and whether they sit behind creditGate.
# Run from the backend folder:  python3 scripts/audit/enforcement_graph.py   (writes ../direct.json - delete it; it is only a by-product)
import os,re,json
files={}
for d,_,fs in os.walk('src'):
    for f in fs:
        if f.endswith('.js'): files[os.path.join(d,f)]=open(os.path.join(d,f)).read()
def resolve(frm,spec):
    if not spec.startswith('.'): return None
    b=os.path.normpath(os.path.join(os.path.dirname(frm),spec))
    for c in (b,b+'.js',os.path.join(b,'index.js')):
        if c in files: return c
defre=re.compile(r"^(?:const|let|var)\s+(\w+)\s*=(?!\s*require)|^(?:async\s+)?function\s+(\w+)",re.M)
funcs={}  # (file,name)->body
for f,s in files.items():
    ms=list(defre.finditer(s))
    for i,m in enumerate(ms):
        name=m.group(1) or m.group(2)
        end=ms[i+1].start() if i+1<len(ms) else len(s)
        funcs[(f,name)]=s[m.start():end]
# import maps
nsmap={};dmap={}
for f,s in files.items():
    ns={};ds={}
    for m in re.finditer(r"const\s+(\w+)\s*=\s*require\('([^']+)'\)",s):
        r=resolve(f,m.group(2))
        if r: ns[m.group(1)]=r
    for m in re.finditer(r"const\s+\{([^}]*)\}\s*=\s*require\('([^']+)'\)",s):
        r=resolve(f,m.group(2))
        if r:
            for part in m.group(1).split(','):
                part=part.strip()
                if not part: continue
                a=part.split(':')
                orig=a[0].strip(); local=(a[1].strip() if len(a)>1 else orig)
                ds[local]=(r,orig)
    nsmap[f]=ns;dmap[f]=ds
# lazy requires inline: require('x').fn(
AI={('src/services/ai/index.js',n) for (f,n) in funcs if f=='src/services/ai/index.js'}
AI|={k for k in funcs if k[0] in ('src/services/image/index.js','src/services/videoClip.js') or k[0].startswith('src/services/tts/')}
# only provider-calling functions: any function in those files whose body contains guardProviderCall
direct={k for k,b in funcs.items() if 'guardProviderCall(' in b and k[0] not in ('src/utils/aiLog.util.js',)}
callees={}
for (f,n),b in funcs.items():
    cs=set()
    for ns,tf in nsmap[f].items():
        for m in re.finditer(r"\b"+re.escape(ns)+r"\.(\w+)\s*\(",b):
            if (tf,m.group(1)) in funcs: cs.add((tf,m.group(1)))
    for local,(tf,orig) in dmap[f].items():
        if re.search(r"\b"+re.escape(local)+r"\s*\(",b) and (tf,orig) in funcs: cs.add((tf,orig))
    for (g,gn) in funcs:
        if g==f and gn!=n and re.search(r"(?<![\w.])"+re.escape(gn)+r"\s*\(",b): cs.add((g,gn))
    callees[(f,n)]=cs
memo={}
def reach(k,stack=()):
    if k in memo: return memo[k]
    if k in stack: return False
    r = k in direct or any(reach(c,stack+(k,)) for c in callees.get(k,()))
    memo[k]=r; return r
for k in funcs: reach(k)
json.dump({'direct':sorted(map(list,direct))},open('/dev/null','w'))
# routes
rows=[]
for f,s in files.items():
    if not f.startswith('src/routes/') or f.endswith('index.js'): continue
    for m in re.finditer(r"router\.(get|post|put|patch|delete)\(\s*'([^']*)'([^;]*?)\);",s,re.S):
        meth,path,rest=m.groups()
        gate=re.search(r"creditGate\('(\w+)'",rest)
        last=rest.strip().split(',')[-1].strip().rstrip(')')
        parts=last.split('.')
        cf=None;fn=None
        if len(parts)==2 and parts[0] in nsmap[f]: cf=nsmap[f][parts[0]];fn=parts[1]
        elif len(parts)==1 and parts[0] in dmap[f]: cf,fn=dmap[f][parts[0]]
        hit = bool(cf and (cf,fn) in funcs and reach((cf,fn)))
        rows.append((meth.upper(),path,f.split('/')[-1],gate.group(1) if gate else None,last,hit))
ungated=[r for r in rows if r[5] and not r[3]]
print('routes',len(rows),'reaching provider',sum(1 for r in rows if r[5]),'gated',sum(1 for r in rows if r[5] and r[3]),'ungated',len(ungated))
for r in ungated: print(*r[:5],sep=' | ')
# gated routes that DON'T reach a provider
print('--- gated but no provider found')
for r in rows:
    if r[3] and not r[5]: print(*r[:5],sep=' | ')
# entry points that are not routes: functions reaching provider called from schedulers/workers/etc
print('--- non-route callers')
roots=set()
for (f,n),cs in callees.items():
    if f.startswith('src/controllers/') or f.startswith('src/routes/'): continue
    pass
print('=== scheduler/worker/script entry points that reach a provider')
ents=[f for f in files if f.endswith('.scheduler.js') or f in ('src/worker.js','src/schedulers.js') or f.startswith('scripts/')]
for f in sorted(ents):
    hits=set()
    for (g,n),b in funcs.items():
        if g!=f: continue
        stack=[(g,n)];seen=set()
        while stack:
            k=stack.pop()
            if k in seen: continue
            seen.add(k)
            if k in direct: hits.add(k)
            stack.extend(callees.get(k,()))
    if hits: print(f, '->', sorted({h[0].split('/')[-1]+':'+h[1] for h in hits}))
