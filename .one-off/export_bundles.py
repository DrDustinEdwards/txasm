import json, subprocess, sys, os, collections

def q(sql):
    out = subprocess.run(["npx","wrangler","d1","execute","txasm","--remote","--json","--command",sql],capture_output=True,text=True)
    if out.returncode: sys.exit(out.stderr[-2000:])
    return json.loads(out.stdout)[0]["results"]

editions = q("SELECT id,slug,name,season,year,status,meeting_starts_at,meeting_ends_at,venue_name,city FROM edition ORDER BY year,season")
os.makedirs("export", exist_ok=True)
import datetime
def d(ms):
    return None if ms is None else datetime.datetime.fromtimestamp(ms/1000, datetime.timezone.utc).strftime("%Y-%m-%d")
for e in editions:
    eid = e["id"]
    cats = {c["id"]: c["name"] for c in q(f"SELECT id,name,sort_order FROM abstract_category WHERE edition_id='{eid}' ORDER BY sort_order")}
    topics = list(cats.values())
    abstracts = q(f"SELECT id,code,level,format,category_id,title,body_text FROM abstract WHERE edition_id='{eid}' ORDER BY rowid")
    auth = collections.defaultdict(list)
    for a in q(f"SELECT x.id,x.abstract_id,x.first_name,x.last_name,x.ordinal FROM author x JOIN abstract b ON b.id=x.abstract_id WHERE b.edition_id='{eid}' ORDER BY x.abstract_id,x.ordinal"):
        auth[a["abstract_id"]].append(a)
    aff = collections.defaultdict(list)
    for f in q(f"SELECT f.id,f.abstract_id,f.ordinal,f.institution FROM affiliation f JOIN abstract b ON b.id=f.abstract_id WHERE b.edition_id='{eid}' ORDER BY f.abstract_id,f.ordinal"):
        aff[f["abstract_id"]].append(f)
    links = collections.defaultdict(set)
    for l in q(f"SELECT l.author_id,l.affiliation_id FROM author_affiliation l JOIN author x ON x.id=l.author_id JOIN abstract b ON b.id=x.abstract_id WHERE b.edition_id='{eid}'"):
        links[l["author_id"]].add(l["affiliation_id"])
    out = {"meeting": {"slug": e["slug"], "name": e["name"], "season": e["season"], "year": e["year"], "status": e["status"],
                       "meetingStartsAt": d(e["meeting_starts_at"]), "meetingEndsAt": d(e["meeting_ends_at"]),
                       "venueName": e["venue_name"], "city": e["city"]}, "topics": topics, "abstracts": [], "withdrawn": [], "parseFlags": []}
    for a in abstracts:
        affs = aff[a["id"]]
        ord_by_id = {f["id"]: f["ordinal"] for f in affs}
        authors = []
        for x in auth[a["id"]]:
            refs = sorted(ord_by_id[i] for i in links[x["id"]] if i in ord_by_id)
            authors.append({"name": (x["first_name"] + " " + x["last_name"]).strip(), "affil_refs": [str(r) for r in refs]})
        out["abstracts"].append({"code": a["code"], "level": a["level"], "format": a["format"], "topic": cats.get(a["category_id"]),
                                 "title_html": a["title"], "authors": authors,
                                 "affiliations": [{"num": str(f["ordinal"]), "text": f["institution"]} for f in affs],
                                 "body_html": a["body_text"]})
    json.dump(out, open(f"export/{e['slug']}.json", "w"), ensure_ascii=False, indent=2)
    print(e["slug"], len(out["abstracts"]))
