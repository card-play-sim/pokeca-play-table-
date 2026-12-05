#!/usr/bin/env python3
"""Stage the audited M2a mirror batch through existing print and effect gates."""
import argparse
from collections import Counter
from hashlib import sha256
from importlib import import_module
import json
from pathlib import Path
import re
from urllib.parse import urljoin

from audit_official_import_print_images import ROOT, SEED, OUTPUT, audit, m2a_mirror_mask

collector = import_module('collect-effect-extensions')
AUDIT = ROOT / 'reports/official-effect-continuation/blocked-print-official-audit.json'
INTAKE = ROOT / 'data/effect-extensions/intake.json'
TEMPLATE_IDS = {'H': '49784', 'I': '49718'}


def read(path):
    return json.loads(path.read_bytes())


def verified_bytes(folder, ident, suffix, expected):
    raw = (folder / f'{ident}.{suffix}').read_bytes()
    if sha256(raw).hexdigest() != expected:
        raise ValueError(f'Official {suffix} digest differs from saved audit')
    return raw


def prepare(folder, row, templates):
    ident = row['id']
    html = verified_bytes(folder, ident, 'html', row['htmlSha256'])
    jpeg = verified_bytes(folder, ident, 'jpg', row['imageSha256'])
    pattern = m2a_mirror_mask(jpeg)
    matches = [(mark, proof, raw) for mark, (proof, raw, pattern_template) in templates.items()
               if sum(a != b for a, b in zip(pattern, pattern_template, strict=True)) <= 1]
    if len(matches) != 1:
        raise ValueError('M2a mirror regulation mark requires visual review')
    mark, template, template_bytes = matches[0]
    body = html.decode('utf-8')
    html_stage = re.search(r'<span class="type">\s*(たね|[12](?:&nbsp;|\s)*進化)\s*</span>', body)
    number = re.search(r'<img[^>]+alt="M2a"[^>]*>(?:&nbsp;|\s)*([0-9]{3})(?:&nbsp;|\s)*/(?:&nbsp;|\s)*193\b', body)
    if not html_stage or not number or row['category'] != 'pokemon':
        raise ValueError('Unrecognized M2a mirror stage or collector number')
    page, image = row['officialPageUrl'], row['imageSourceUrl']
    seed = {'officialCardId': ident, 'name': row['name'], 'category': 'pokemon',
            'set': 'M2a', 'cardNumber': number[1] + '/193', 'regulationMark': mark,
            'officialPageUrl': page, 'imageSourceUrl': image, 'pokemonStage': html_stage[1].replace('&nbsp;', '').replace(' ', ''),
            'markTemplate': template}
    proof = audit(seed, fetch={page: html, image: jpeg, template['url']: template_bytes}.__getitem__)
    path = ROOT / f'data/effect-extensions/evidence/{ident}.json'
    if not path.exists():
        collector.save(path, {'url': page, 'htmlSha256': row['htmlSha256'], 'html': body})
    result = collector.collect(ident, saved=True)
    if result['status'] != 'FETCHED':
        raise ValueError(result['reason'])
    effect = result['record']
    if (effect['name'], effect['imageSourceUrl'], effect['source']['sha256']) != (seed['name'], image, row['htmlSha256']):
        raise ValueError('Parsed facts do not match the official print audit')
    return seed, proof, effect


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cached_details_and_images', type=Path)
    parser.add_argument('official_pack_search', type=Path)
    parser.add_argument('report', type=Path)
    args = parser.parse_args()
    folder = args.cached_details_and_images
    saved = read(AUDIT)['m2a']['rows']
    pack = read(args.official_pack_search)
    mirrors = {ident for ident, row in pack.items()
               if 'ミラー仕様コード：はい' in row['source']['searchCondition']}
    if mirrors != {r['id'] for r in saved} or len(mirrors) != len(saved):
        raise ValueError('Official M2a mirror search and saved exact-print audit differ')
    seeds, proofs, intake = map(read, (SEED, OUTPUT, INTAKE))
    reviewed = {r['officialCardId']: r for r in proofs['records']}
    templates = {}
    for mark, ident in TEMPLATE_IDS.items():
        row = reviewed[ident]
        proof = row['markEvidence']
        if proof['reviewedMark'] != mark or proof['method'] != 'full-official-JPEG-manual-mark-review':
            raise ValueError('Missing reviewed M2a regulation template')
        raw = verified_bytes(folder, ident, 'jpg', proof['imageSha256'])
        template = {'officialCardId': ident, 'url': row['imageSourceUrl'], 'sha256': proof['imageSha256']}
        templates[mark] = (template, raw, m2a_mirror_mask(raw))
    already_intake = {r['officialCardId'] for r in intake['records']}
    staged, blocked = [], {}
    for row in saved:
        ident = row['id']
        if ident in reviewed and ident in already_intake:
            continue
        try:
            card = pack[ident]['card']
            if (card['cardNameAltText'] != row['name'] or
                urljoin('https://www.pokemon-card.com', card['cardThumbFile']) != row['imageSourceUrl']):
                raise ValueError('Pack search identity differs from saved exact-print audit')
            seed, proof, effect = prepare(folder, row, templates)
        except (OSError, ValueError) as error:
            blocked[ident] = str(error)
            continue
        if ident not in reviewed:
            seeds['records'].append(seed)
            proofs['records'].append(proof)
        if ident not in already_intake:
            intake['records'].append(effect)
        staged.append(ident)
    for path, data in ((SEED, seeds), (OUTPUT, proofs), (INTAKE, intake)):
        collector.save(path, data)
    collector.save(args.report, {'packPrints': len(pack), 'mirrorPrints': len(mirrors), 'stagedIds': staged,
                                 'blocked': blocked, 'stagedMarks': Counter(r['regulationMark'] for r in proofs['records']
                                                                          if r['officialCardId'] in staged)})
    print(f'Pack IDs: {len(pack)}; mirrors: {len(mirrors)}; newly staged: {len(staged)}; blocked: {len(blocked)}')


if __name__ == '__main__':
    main()
