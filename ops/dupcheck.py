import csv,re,sys,datetime as D
P=sys.argv[1] if len(sys.argv)>1 else 'site/data/incidents.csv'
r=list(csv.DictReader(open(P)))
STOP=set('the a an of and in on at to for by with via hit hits attack attacked cyberattack breach breached data hack hacked ransomware systems system services service after incident disrupted down stolen leak leaked new group users customers company firm city council hospital state national government ministry its from as is'.split())
def toks(x): return {w for w in re.findall(r'[a-z0-9]+',(x['target']+' '+x['incident']).lower()) if len(w)>2 and w not in STOP}
def day(x):
  try: return D.date.fromisoformat(x['day'])
  except: return None
T=[(x,toks(x),day(x)) for x in r]
for i in range(len(T)):
  for j in range(i+1,len(T)):
    a,ta,da=T[i];b,tb,db=T[j]
    if not da or not db or abs((da-db).days)>120: continue
    tt=a['target'].lower().split('(')[0].strip(); ub=b['target'].lower().split('(')[0].strip()
    inter=ta&tb; jac=len(inter)/max(1,len(ta|tb))
    if (tt and tt==ub) or jac>=0.4 or (len(inter)>=2 and a['country']==b['country']):
      print(f"{a['day']} {a['incident'][:55]!r} | {b['day']} {b['incident'][:55]!r} | {sorted(inter)[:5]}")
