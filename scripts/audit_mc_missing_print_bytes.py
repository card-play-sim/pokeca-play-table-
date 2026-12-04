#!/usr/bin/env python3
"""MC exact-print audit only. Never register or qualify an unreviewed print."""
import concurrent.futures, hashlib, importlib.util, io, json, re, threading, time
from pathlib import Path
from urllib.parse import urlsplit, urljoin
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from PIL import Image

ROOT=Path(__file__).resolve().parents[1]
REPORT=ROOT/'reports/official-effect-continuation'
SOURCE=REPORT/'mc-missing-print-candidates.json'
PRIOR=REPORT/'mc-official-page-confirmations-20261204.json'
OUTPUT=REPORT/'mc-exact-print-byte-audit.json'
BASE='https://www.pokemon-card.com'
spec=importlib.util.spec_from_file_location('collector',ROOT/'tools/collect-official-image-references.py')
C=importlib.util.module_from_spec(spec);spec.loader.exec_module(C)
lock=threading.Lock()
stop=threading.Event()
next_request=0.0

def sha(raw): return hashlib.sha256(raw).hexdigest()

def fetch(url,mime):
    global next_request
    with lock:
        if stop.is_set(): raise RuntimeError('RATE_LIMIT_OR_ACCESS_HOLD')
        time.sleep(max(0,next_request-time.monotonic()))
        next_request=time.monotonic()+0.5
    try:
        with urlopen(Request(url,headers={'User-Agent':'PokecaPrintAudit/1.0','Accept':mime}),timeout=25) as r:
            if r.geturl()!=url or r.headers.get_content_type()!=mime: raise ValueError('OFFICIAL_RESPONSE_MISMATCH')
            raw=r.read(8_000_001)
            if not raw or len(raw)>8_000_000: raise ValueError('OFFICIAL_RESPONSE_SIZE')
            return raw
    except HTTPError as e:
        if e.code in (403,429,503): stop.set()
        raise

def verify(ident,expected):
    url=BASE+'/card-search/details.php/card/'+ident
    result={'officialCardId':ident,'officialPageUrl':url,'battleEligible':False}
    try:
        raw=fetch(url,'text/html')
        body=raw.decode('utf-8')
        identity=C.DetailIdentity();identity.feed(body)
        if len(identity.urls)!=1 or not re.fullmatch(re.escape(url)+r'(?:/regu/(?:XY|all))?/?',identity.urls[0] or ''):
            raise ValueError('OFFICIAL_DETAIL_ID_MISMATCH')
        fields=C.DETAIL.Detail();fields.feed(body)
        if len(fields.names)!=1 or len(fields.images)!=1 or len(fields.numbers)!=1 or len(fields.sets)!=1:
            raise ValueError('AMBIGUOUS_DETAIL')
        name=fields.names[0].strip()
        parsed=C.DETAIL.parse(body,ident,name)
        if parsed['status']!='CANDIDATE': raise ValueError(parsed['reason'])
        if parsed['set']!='MC' or not re.fullmatch(r'\d+/742',parsed['cardNumber']):
            return {**result,'state':'OTHER_PACK_OR_NUMBER','observed':parsed,'htmlSha256':sha(raw)}
        if expected and (expected['name']!=name or expected['cardNumber']!=parsed['cardNumber']):
            return {**result,'state':'PRIOR_IDENTITY_MISMATCH','observed':parsed,'prior':expected,'htmlSha256':sha(raw)}
        result.update(name=name,cardNumber=parsed['cardNumber'],imageSourceUrl=parsed['imageSourceUrl'],htmlSha256=sha(raw))
        if not re.fullmatch(BASE+r'/assets/images/card_images/large/MC/0*'+ident+r'_[A-Za-z0-9_]+\.jpg',parsed['imageSourceUrl']):
            raise ValueError('MC_JPEG_PATH_MISMATCH')
        image=fetch(parsed['imageSourceUrl'],'image/jpeg')
        with Image.open(io.BytesIO(image)) as im:
            im.load()
            if im.format!='JPEG' or im.width<300 or im.height<400: raise ValueError('JPEG_FORMAT_OR_SIZE')
            result.update(imageWidth=im.width,imageHeight=im.height)
        result.update(imageSha256=sha(image),state='IMAGE_HASH_VERIFIED_MARK_AND_EFFECT_REVIEW_PENDING')
        # Retain exact original HTML for the existing effect parser, not in live catalog.
        evidence=ROOT/'work/mc-exact-print-audit'/('html-'+ident+'.json')
        C.save_json(evidence,{'url':url,'html':body,'htmlSha256':sha(raw)})
        return result
    except Exception as e:
        return {**result,'state':'HOLD','reason':str(e)[:500]}

def main():
    ids=json.loads(SOURCE.read_text())['candidateIds']
    assert len(ids)==len(set(ids))==119 and all(re.fullmatch(r'\d{5}',i) for i in ids)
    previous=json.loads(PRIOR.read_text())
    expected={r['officialCardId']:r for r in previous['records']}
    # No previous textual confirmation is a substitute for live official bytes.
    (ROOT/'work/mc-exact-print-audit').mkdir(parents=True,exist_ok=True)
    rows=[]
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        futures={pool.submit(verify,i,expected.get(i)):i for i in ids}
        for future in concurrent.futures.as_completed(futures):
            rows.append(future.result())
            C.save_json(OUTPUT,{'schemaVersion':1,'scope':'MC_119_CANDIDATES_ONLY','complete':False,'results':sorted(rows,key=lambda r:r['officialCardId'])})
    counts={}
    for row in rows:counts[row['state']]=counts.get(row['state'],0)+1
    C.save_json(OUTPUT,{'schemaVersion':1,'scope':'MC_119_CANDIDATES_ONLY','complete':len(rows)==len(ids),'counts':counts,'results':sorted(rows,key=lambda r:r['officialCardId'])})
    print(json.dumps(counts,ensure_ascii=False),flush=True)
    if counts.get('IMAGE_HASH_VERIFIED_MARK_AND_EFFECT_REVIEW_PENDING',0)!=len(ids):raise SystemExit(2)

if __name__=='__main__': main()
