"""Build deterministic stage data from Natural England's National Trails GeoJSON.
Usage: python scripts/pennine/generate.py SOURCE.geojson
"""
import heapq, json, math, pathlib, sys
P=pathlib.Path(__file__).resolve().parents[2]
data=json.load(open(sys.argv[1]))
paths=[[tuple(round(v,6) for v in p) for p in line] for line in data['features'][0]['geometry']['coordinates']]
def km(a,b):
    lat1,lat2=map(math.radians,(a[1],b[1]))
    dlat=lat2-lat1; dlon=math.radians(b[0]-a[0])
    return 6371*2*math.asin(min(1,math.sqrt(math.sin(dlat/2)**2+math.cos(lat1)*math.cos(lat2)*math.sin(dlon/2)**2)))
def distance(line): return sum(km(a,b) for a,b in zip(line,line[1:]))
graph={}
for line in paths:
    for a,b in zip(line,line[1:]):
        if a==b: continue
        graph.setdefault(a,{})[b]=km(a,b)
        graph.setdefault(b,{})[a]=km(a,b)
def shortest(a,b):
    queue=[(0,a)]; costs={a:0}; prev={}
    while queue:
        d,x=heapq.heappop(queue)
        if x==b:
            result=[b]
            while result[-1]!=a: result.append(prev[result[-1]])
            return result[::-1]
        if d>costs[x]: continue
        for y,w in graph[x].items():
            if d+w<costs.get(y,float('inf')):
                costs[y]=d+w; prev[y]=x; heapq.heappush(queue,(d+w,y))
    raise ValueError('Disconnected route')
route=shortest(paths[0][0],paths[4][-1])
# Approximate planning boundaries, snapped to connected official trail vertices.
anchors=[
('Edale',route[0]),('Crowden',(-1.8933722,53.489731)),('Standedge',(-1.970,53.583)),
('Calder Valley',(-2.043,53.735)),('Ickornshaw',(-2.0538938,53.8822541)),('Malham',(-2.1529001,54.0612719)),
('Horton in Ribblesdale',(-2.2928539,54.1455978)),('Hawes',(-2.1965261,54.3041258)),
('Tan Hill',(-2.1602853,54.4556708)),('Middleton-in-Teesdale',(-2.0829263,54.6239482)),
('Dufton',(-2.482,54.6202)),('Alston',(-2.4424386,54.8248047)),('Greenhead',(-2.4879528,54.9934999)),
('Bellingham',(-2.2549272,55.1443709)),('Byrness',(-2.3728152,55.3173643)),
('Windy Gyle',(-2.2300881,55.4306187)),('Kirk Yetholm',route[-1])]
idx=[]
for name,p in anchors:
    i=min(range(len(route)),key=lambda i:km(route[i],p))
    idx.append(i)
    print(name,i,route[i],round(km(route[i],p),2))
assert all(a<b for a,b in zip(idx,idx[1:])), idx
def encode(line):
    out=[]; last=[0,0]
    for point in line:
        for j,v in enumerate(point):
            n=round(v*1e6); d=n-last[j]; last[j]=n
            x=~(d<<1) if d<0 else d<<1
            while x>=32: out.append(chr((x&31|32)+63)); x>>=5
            out.append(chr(x+63))
    return ''.join(out)
guide=[26,18,18,26,27,23,23,27,27,34,32,26,35,24,22,21]
stages=[]
for n,(a,b) in enumerate(zip(idx,idx[1:]),1):
    line=route[a:b+1]
    stages.append(dict(id=n,name=anchors[n-1][0]+' to '+anchors[n][0],guideKm=guide[n-1],mappedKm=round(distance(line),2),encoded=encode(line)))
    print(n, stages[-1]['name'],stages[-1]['mappedKm'])
bow=paths[2][1309:1574]
assert bow[0] in route and bow[-1] in route and min(km(p,(-2.00975,54.51781)) for p in bow)<0.5
result={'source':'Natural England National Trails England; OGL v3.0','stages':stages,'bowes':{'id':'bowes','name':'Bowes Loop','mappedKm':round(distance(bow),2),'encoded':encode(bow)}}
print('Main km',round(distance(route),2),'Bowes km',round(distance(bow),2))
(P/'components/pennine/route-data.json').write_text(json.dumps(result,separators=(',',':'))+'\n')
